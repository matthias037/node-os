import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import {
  boitesAdministrables,
  collaborateurs,
  comptesOrphelins,
  declarerBoite,
  type DeclarationBoite,
  type PorteeBoite,
} from "@/lib/mail/depot";
import {
  CompteMailError,
  confierLeRattachement,
  creerCompteFrappe,
  definirBoiteParDefaut,
  etatComptesFrappe,
  santeEnvoi,
} from "@/lib/mail/comptes";
import { compteDe } from "@/lib/comptes-relies/depot";
import { etatDeLiaison, type EtatDeLiaison } from "@/lib/mail/boite-microsoft";
import { chezMicrosoft365, hebergeurDuDomaine, indiceDHebergeur } from "@/lib/mail/hebergeur";
import { offreMicrosoft } from "@/lib/mail/offre-microsoft";
import { SANS_RECEPTION, etatDeMaReception } from "@/lib/mail/reception-etat";
import { relevesArretees } from "@/lib/mail/releve-depot";
import {
  estMicrosoft,
  MESSAGERIE_NON_PRISE_EN_CHARGE,
  MICROSOFT365_A_RELIER,
  MICROSOFT365_PAS_ENCORE,
  OUTLOOK_A_RELIER,
} from "@/config/messagerie";

/**
 * Déclaration des boîtes mail de l'entreprise.
 *
 * ── Pourquoi `requireSession` et non `requireManager` ───────────────────────
 *
 * Un salarié administre SA boîte personnelle : quand son hébergeur lui impose
 * de renouveler son mot de passe d'application, il doit pouvoir le ressaisir
 * sans ouvrir un ticket. La distinction Dirigeant / salarié n'est pas ici mais
 * dans `peutAdministrer`, collé à chaque requête SQL — c'est-à-dire à l'endroit
 * où elle ne peut pas être oubliée par une route future.
 *
 * En création, la règle est plus stricte, et elle est appliquée plus bas :
 * seul un Dirigeant crée une boîte PARTAGÉE ou une boîte AU NOM D'UN AUTRE.
 */

export const dynamic = "force-dynamic";

const PORTEES = new Set<PorteeBoite>(["personnelle", "partagee"]);

/** Vérification d'adresse volontairement minimale. */
function adresseValide(v: unknown): v is string {
  return typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) && v.length <= 255;
}

function texte(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const acces = { userId, isManager };

  const [boites, gens] = await Promise.all([
    boitesAdministrables(tenantId, acces),
    isManager ? collaborateurs(tenantId) : Promise.resolve([]),
  ]);

  // ── L'état affiché vient de Frappe, pas de notre colonne ──────────────────
  //
  // ⚠️  Notre `etat` est un souvenir de la dernière fois que l'écran a écrit.
  //     Une boîte dont le mot de passe a expiré passe en `awaiting_password`
  //     chez Frappe et le reste, pendant que notre ligne continuerait
  //     d'afficher « active ». Un tableau de bord qui dit « tout va bien »
  //     pendant qu'aucun message n'entre est pire que pas de tableau de bord.
  //
  // On n'échoue PAS si Frappe est injoignable : l'écran doit rester consultable
  // pour corriger une configuration, y compris quand le site est en panne.
  let etats: Awaited<ReturnType<typeof etatComptesFrappe>> = new Map();
  let frappeInjoignable = false;
  try {
    etats = await etatComptesFrappe(tenantId);
  } catch {
    frappeInjoignable = true;
  }

  // ── La panne qui rend tout le reste inutile ───────────────────────────────
  //
  // Des boîtes parfaitement configurées ne relèvent rien si l'ordonnanceur du
  // site est arrêté — et c'était le cas sur les quatre sites de la machine de
  // recette. Le signaler ICI, où le client configure, est le seul endroit où
  // quelqu'un a une raison de regarder.
  const sante = boites.length > 0 ? await santeEnvoi(tenantId) : { ordonnanceur: null };

  // ⚠️  Un compte ÉTEINT dans les deux sens n'est pas un débris qui relève :
  //     c'est le point d'ancrage d'une boîte Microsoft 365 (`boite-microsoft`),
  //     ou ce qu'il en reste. Le présenter comme un orphelin « qui continue de
  //     relever » serait faux, et inviterait à supprimer ce qui tient un historique.
  const enService = [...etats].filter(([, e]) => e.enable_incoming === 1 || e.enable_outgoing === 1).map(([nom]) => nom);
  const orphelins = isManager && !frappeInjoignable
    ? await comptesOrphelins(tenantId, enService)
    : [];

  // ── Les boîtes Microsoft 365 : leur état vient de la LIAISON, pas de Frappe ──
  //
  // Chez Frappe elles n'ont qu'un point d'ancrage, qui ne peut ni expirer ni
  // échouer. Ce qui peut cesser de valoir, c'est le compte que le titulaire a
  // relié — et c'est cela que l'écran doit dire.
  const liaisons = new Map<string, EtatDeLiaison>();
  const microsoft365 = boites.filter((b) => b.transport === "microsoft");
  await Promise.all(
    microsoft365.map(async (b) => liaisons.set(b.id, await etatDeLiaison(tenantId, b.proprietaire).catch(() => "absente" as const))),
  );
  // Celles dont la réception s'est arrêtée d'elle-même : la liste doit le dire,
  // sans quoi une boîte qui ne reçoit plus passerait pour une boîte d'envoi.
  // Le motif, et rien de la relève elle-même — sa preuve ne regarde que son titulaire.
  const arretees = await relevesArretees(tenantId, microsoft365.map((b) => b.id)).catch(() => new Map<string, string>());
  // La sorte de MON compte Microsoft relié : le bloc ne propose que le bouton
  // qui le relie de nouveau — un compte outlook.com ne remplace pas un compte
  // Microsoft 365. Rien d'autre du compte ne sort d'ici.
  const monCompte = await compteDe(tenantId, userId, "microsoft").catch(() => null);

  return NextResponse.json({
    boites: boites.map((b) => {
      const e = b.compteFrappe ? etats.get(b.compteFrappe) : undefined;
      return {
        ...b,
        // `null` = « on ne sait pas », distinct de « en défaut ». L'écran dit
        // l'un ou l'autre plutôt que de trancher à la place de l'utilisateur.
        motDePasseExpire: frappeInjoignable ? null : e?.awaiting_password === 1,
        introuvableChezFrappe: frappeInjoignable ? null : !e,
        echecsReleve: e?.no_failed ?? 0,
        parDefaut: e?.default_outgoing === 1,
        // `null` pour toute boîte qui n'est pas Microsoft 365.
        liaison: liaisons.get(b.id) ?? null,
        /** Pourquoi la réception de cette boîte Microsoft 365 s'est arrêtée — `null` si elle ne l'est pas. */
        receptionArretee: arretees.get(b.id) ?? null,
      };
    }),
    collaborateurs: gens,
    orphelins,
    microsoft: await offreMicrosoft(tenantId),
    monCompteMicrosoft: monCompte ? (monCompte.personnel ? "personnel" : "professionnel") : null,
    // La réception de MA boîte Microsoft 365 : jamais celle d'un autre.
    reception: await etatDeMaReception(tenantId, userId).catch(() => SANS_RECEPTION),
    frappeInjoignable,
    // `null` = on n'a pas pu savoir. À distinguer de `false`, qui veut dire
    // « arrêté » — l'écran ne doit pas alarmer sur une simple indisponibilité.
    ordonnanceur: sante.ordonnanceur,
  });
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager, email } = guard.session;

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const adresse = texte(corps.adresse, 255).toLowerCase();
  if (!adresseValide(adresse)) {
    return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
  }

  // Dit AVANT la tentative. Sans ça l'utilisateur saisit son mot de passe,
  // Microsoft le refuse, et il conclut que notre produit est cassé. Et quand
  // la boîte outlook.com se relie autrement, l'écran dit comment.
  if (estMicrosoft(adresse)) {
    const offre = await offreMicrosoft(tenantId);
    return NextResponse.json({ error: offre.ouvert && offre.outlook ? OUTLOOK_A_RELIER : MESSAGERIE_NON_PRISE_EN_CHARGE }, { status: 400 });
  }
  // Une entreprise sous Microsoft 365 écrit depuis SON domaine, que la liste
  // ci-dessus ne peut pas connaître. On le lit dans les serveurs saisis, et dans
  // l'enregistrement MX du domaine — et on le dit avant que Microsoft ne refuse
  // un mot de passe qu'il n'accepte plus de personne.
  if (await chezMicrosoft365(adresse, [texte(corps.imap, 200), texte(corps.smtp, 200)])) {
    const ouvert = (await offreMicrosoft(tenantId)).ouvert;
    return NextResponse.json(
      { error: ouvert ? MICROSOFT365_A_RELIER : MICROSOFT365_PAS_ENCORE, microsoft365: true },
      { status: 400 },
    );
  }

  const portee = (corps.portee as PorteeBoite) ?? "personnelle";
  if (!PORTEES.has(portee)) {
    return NextResponse.json({ error: "Portée inconnue." }, { status: 400 });
  }

  const motDePasse = typeof corps.motDePasse === "string" ? corps.motDePasse : "";
  if (!motDePasse) {
    return NextResponse.json(
      { error: "Le mot de passe de la boîte est nécessaire pour la raccorder." },
      { status: 400 },
    );
  }

  // ── Qui peut déclarer quoi ────────────────────────────────────────────────
  //
  // ⚠️  Un salarié ne déclare QUE sa propre boîte personnelle. Sans cette
  //     garde, il pourrait déclarer `compta@` en boîte partagée et s'y nommer
  //     — c'est-à-dire s'ouvrir la comptabilité de l'entreprise depuis un
  //     formulaire, sans jamais toucher à ses droits.
  const proprietaireDemande =
    typeof corps.proprietaire === "string" && corps.proprietaire ? corps.proprietaire : null;
  if (!isManager) {
    if (portee !== "personnelle") {
      return NextResponse.json(
        { error: "Seule la direction déclare une boîte partagée." },
        { status: 403 },
      );
    }
    if (proprietaireDemande && proprietaireDemande !== userId) {
      return NextResponse.json(
        { error: "Vous ne pouvez déclarer qu'une boîte à votre nom." },
        { status: 403 },
      );
    }
  }

  const declaration: DeclarationBoite = {
    adresse,
    libelle: texte(corps.libelle, 120) || adresse,
    portee,
    proprietaire: portee === "personnelle" ? (proprietaireDemande ?? userId) : null,
    entrant: corps.entrant !== false,
    sortant: corps.sortant !== false,
    // ⚠️  FORCÉ À FAUX, ce n'est plus un réglage. La création automatique de
    //     prospects a produit quarante-sept fiches parasites en deux minutes
    //     chez le premier client. Le geste est désormais proposé à la lecture
    //     du message. La colonne reste en base — un `DROP` est irréversible et
    //     elle ne coûte rien à faux — mais rien ne l'y remet à vrai.
    creerProspect: false,
    // ⚠️  Réservés au Dirigeant, tous les deux, et pour des raisons différentes.
    //     L'adressage direct est EXCLUSIF au site : un salarié qui le poserait
    //     sur sa boîte le retirerait à `contact@` sans le savoir. Le suivi
    //     d'ouverture dépose un traceur chez des tiers — c'est un traitement
    //     dont l'entreprise est responsable, pas une préférence personnelle.
    // Et le premier suppose la réception : Frappe le refuse à une boîte qui ne relève rien.
    adressageDirect: isManager && corps.adressageDirect === true && corps.entrant !== false,
    suiviOuverture: isManager && corps.suiviOuverture === true,
    membres: lireMembres(corps.membres),
  };

  const compte = {
    adresse,
    libelle: declaration.libelle,
    imap: texte(corps.imap, 200),
    imapPort: Number(corps.imapPort) || 993,
    smtp: texte(corps.smtp, 200),
    smtpPort: Number(corps.smtpPort) || 465,
    smtpSsl: corps.smtpSsl !== false,
    entrant: declaration.entrant,
    sortant: declaration.sortant,
    adressageDirect: declaration.adressageDirect,
    suiviOuverture: declaration.suiviOuverture,
    identifiant: texte(corps.identifiant, 200) || null,
    motDePasse,
  };

  if (compte.entrant && !compte.imap) {
    return NextResponse.json({ error: "Serveur de réception (IMAP) manquant." }, { status: 400 });
  }
  if (compte.sortant && !compte.smtp) {
    return NextResponse.json({ error: "Serveur d'envoi (SMTP) manquant." }, { status: 400 });
  }

  // Frappe d'abord : c'est lui qui teste réellement la connexion. Écrire chez
  // nous en premier laisserait une ligne promettant une boîte qui ne relève rien.
  //
  // ⚠️  Créé SANS le rattachement des réponses, qui lui est confié ensuite :
  //     Frappe n'en tolère qu'un par site, et refusait la boîte entière tant
  //     qu'une autre le portait (`confierLeRattachement`). Dans cet ordre, un
  //     mot de passe refusé — l'échec le plus courant — ne touche à rien.
  let nomFrappe: string;
  try {
    nomFrappe = await creerCompteFrappe(tenantId, { ...compte, adressageDirect: false });
  } catch (err) {
    if (err instanceof CompteMailError) {
      // Les serveurs saisis ne sont pas ceux de l'hébergeur du domaine : on le dit,
      // avec les bons — voir `hebergeurDuDomaine`.
      const indice = indiceDHebergeur(await hebergeurDuDomaine(adresse), compte);
      return NextResponse.json({ error: indice ? `${err.message} ${indice}` : err.message }, { status: 422 });
    }
    throw err;
  }

  // Le rattachement, s'il est demandé : retiré de la boîte qui le portait, puis
  // posé sur celle-ci. S'il n'a pas pu être déplacé, la boîte est raccordée
  // quand même, et l'écran le dit — notre base suit ce que Frappe a fait.
  let avertissement: string | null = null;
  let rattachement = false;
  if (declaration.adressageDirect) {
    try {
      await confierLeRattachement(tenantId, nomFrappe);
      rattachement = true;
    } catch (err) {
      if (!(err instanceof CompteMailError)) console.error("[messagerie] rattachement non déplacé", err instanceof Error ? err.name : "erreur");
      avertissement = `Boîte raccordée. Les réponses aux devis et aux factures n'ont pas pu lui être confiées : ${
        err instanceof CompteMailError ? err.message : "votre serveur n'a pas répondu."
      } Réessayez depuis « Corriger ».`;
    }
  }

  const id = await declarerBoite(tenantId, { userId, isManager }, { ...declaration, adressageDirect: rattachement }, nomFrappe);

  // ── Le repli d'envoi du site ──────────────────────────────────────────────
  //
  // La toute première boîte sortante devient le défaut. Sans défaut, tout ce
  // qui part sans expéditeur explicite — les notifications de Frappe, un
  // document envoyé par quelqu'un qui n'a pas de boîte — reste bloqué dans la
  // file, sans erreur visible.
  //
  // On n'échoue pas si ça rate : la boîte est créée et fonctionne, le défaut
  // est un confort. Le signaler ici ferait échouer une opération réussie.
  if (compte.sortant) {
    try {
      const etats = await etatComptesFrappe(tenantId);
      const dejaUnDefaut = [...etats.values()].some(
        (e) => e.default_outgoing === 1 && e.name !== nomFrappe,
      );
      if (!dejaUnDefaut) await definirBoiteParDefaut(tenantId, nomFrappe);
    } catch {
      /* sans conséquence sur la boîte qui vient d'être raccordée */
    }
  }

  return NextResponse.json({ id, adresse, declaréePar: email, ...(avertissement ? { avertissement } : {}) });
}

/** Les membres postés, réduits à ce qui est exploitable. */
function lireMembres(v: unknown): { userId: string; peutEnvoyer: boolean }[] {
  if (!Array.isArray(v)) return [];
  const vus = new Set<string>();
  const sortie: { userId: string; peutEnvoyer: boolean }[] = [];
  for (const brut of v.slice(0, 100)) {
    if (!brut || typeof brut !== "object") continue;
    const m = brut as Record<string, unknown>;
    const id = typeof m.userId === "string" ? m.userId : "";
    if (!id || vus.has(id)) continue;
    vus.add(id);
    sortie.push({ userId: id, peutEnvoyer: m.peutEnvoyer === true });
  }
  return sortie;
}
