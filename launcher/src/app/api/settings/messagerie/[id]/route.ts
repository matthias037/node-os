import { NextResponse, type NextRequest } from "next/server";
import { hebergeurDuDomaine, indiceDHebergeur } from "@/lib/mail/hebergeur";
import { requireSession } from "@/lib/auth/session";
import {
  boiteAdministrable,
  majBoite,
  marquerEnDefaut,
  retirerBoite,
  type DeclarationBoite,
  type PorteeBoite,
} from "@/lib/mail/depot";
import {
  CompteMailError,
  confierLeRattachement,
  definirBoiteParDefaut,
  majCompteFrappe,
  supprimerCompteFrappe,
} from "@/lib/mail/comptes";

/**
 * Correction et retrait d'une boîte déjà déclarée.
 *
 * Le droit d'agir n'est pas vérifié ici mais dans le SQL, par
 * `peutAdministrer` : un Dirigeant administre tout, un salarié sa seule boîte
 * personnelle. Une route qui refait le contrôle en TypeScript finirait par
 * diverger de celui de la base — et c'est le plus permissif des deux qui
 * gagnerait.
 */

export const dynamic = "force-dynamic";

const PORTEES = new Set<PorteeBoite>(["personnelle", "partagee"]);

function texte(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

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

export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const acces = { userId, isManager };
  const { id } = await ctx.params;

  const existante = await boiteAdministrable(tenantId, acces, id);
  if (!existante) {
    return NextResponse.json({ error: "Boîte introuvable." }, { status: 404 });
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  // ── Une boîte Microsoft 365 n'a ni serveur, ni mot de passe à corriger ────
  //
  // Ce qui se règle ici : son libellé, et le suivi d'ouverture (au Dirigeant).
  // Tout le reste est tenu par la liaison du compte — elle reste personnelle,
  // à son titulaire, et son point d'ancrage chez Frappe n'est pas touché : y
  // pousser des réglages IMAP/SMTP le rallumerait.
  //
  // ⚠️  La réception ne se règle PAS ici, et ce formulaire ne doit pas la
  //     défaire : elle est mise en service et arrêtée par son titulaire
  //     (`…/microsoft/reception`), avec l'état de sa relève. Corriger un libellé
  //     garde donc la valeur en place — la forcer à « non », comme avant que la
  //     réception existe, arrêterait la relève en laissant sa ligne derrière.
  if (existante.transport === "microsoft") {
    const fait = await majBoite(tenantId, acces, id, {
      adresse: existante.adresse,
      libelle: texte(corps.libelle, 120) || existante.libelle,
      portee: "personnelle",
      proprietaire: existante.proprietaire,
      entrant: existante.entrant,
      sortant: corps.sortant !== false,
      creerProspect: false,
      adressageDirect: false,
      suiviOuverture: isManager ? corps.suiviOuverture === true : existante.suiviOuverture,
      membres: [],
    });
    if (!fait) return NextResponse.json({ error: "Boîte introuvable." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  // ⚠️  L'ADRESSE ne se modifie pas. Changer `contact@` en `direction@` sur une
  //     ligne existante conserverait les messages déjà reçus sur la première
  //     boîte en les attribuant à la seconde — et, pour une boîte partagée,
  //     ouvrirait à ses membres une correspondance qu'ils n'ont jamais eu le
  //     droit de lire. On corrige un mot de passe, un serveur, des membres ;
  //     une autre adresse est une autre boîte.
  const portee = PORTEES.has(corps.portee as PorteeBoite)
    ? (corps.portee as PorteeBoite)
    : existante.portee;

  // Un salarié ne transforme pas sa boîte personnelle en boîte partagée : ce
  // serait s'accorder le droit d'y nommer qui il veut.
  if (!isManager && portee !== "personnelle") {
    return NextResponse.json(
      { error: "Seule la direction gère les boîtes partagées." },
      { status: 403 },
    );
  }

  // ── L'élargissement rétroactif est refusé, même au Dirigeant ──────────────
  //
  // ⚠️  Basculer une boîte PERSONNELLE en PARTAGÉE d'un menu déroulant ouvrirait
  //     d'un coup, aux membres qu'on y nomme, toute la correspondance déjà reçue
  //     — des mois d'échanges que personne n'avait le droit de lire au moment
  //     où ils sont arrivés. C'est la même faute que renommer l'adresse.
  //
  //     Le rétrécissement inverse (partagée → personnelle) reste ouvert : il ne
  //     donne accès à rien de nouveau, il en retire.
  //
  //     Reste que ce refus n'est pas infranchissable : supprimer puis
  //     re-déclarer produirait le même effet. C'est voulu — l'acte devient
  //     alors explicite et confirmé, au lieu de passer pour un réglage anodin.
  if (existante.portee === "personnelle" && portee === "partagee") {
    return NextResponse.json(
      {
        error:
          "Une boîte personnelle ne devient pas partagée : ses membres liraient la correspondance déjà reçue. Supprimez-la et déclarez-la de nouveau si c'est bien l'intention.",
      },
      { status: 409 },
    );
  }

  const proprietaireDemande =
    typeof corps.proprietaire === "string" && corps.proprietaire ? corps.proprietaire : null;

  const declaration: DeclarationBoite = {
    adresse: existante.adresse,
    libelle: texte(corps.libelle, 120) || existante.libelle,
    portee,
    proprietaire:
      portee === "personnelle"
        ? isManager
          ? (proprietaireDemande ?? existante.proprietaire ?? userId)
          : // Un salarié ne réattribue pas sa boîte à quelqu'un d'autre.
            (existante.proprietaire ?? userId)
        : null,
    entrant: corps.entrant !== false,
    sortant: corps.sortant !== false,
    // ⚠️  FORCÉ À FAUX, ce n'est plus un réglage. La création automatique de
    //     prospects a produit quarante-sept fiches parasites en deux minutes
    //     chez le premier client. Le geste est désormais proposé à la lecture
    //     du message. La colonne reste en base — un `DROP` est irréversible et
    //     elle ne coûte rien à faux — mais rien ne l'y remet à vrai.
    creerProspect: false,
    // Un salarié ne touche ni à l'un ni à l'autre : le premier est exclusif au
    // site, le second dépose un traceur chez des tiers. Sa valeur actuelle est
    // conservée plutôt que remise à zéro — sinon un salarié qui ressaisit son
    // mot de passe désactiverait en silence un réglage de son Dirigeant.
    // Et le premier suppose la réception : Frappe le refuse à une boîte qui ne relève rien.
    adressageDirect: (isManager ? corps.adressageDirect === true : existante.adressageDirect) && corps.entrant !== false,
    suiviOuverture: isManager ? corps.suiviOuverture === true : existante.suiviOuverture,
    membres: isManager ? lireMembres(corps.membres) : [],
  };

  const motDePasse = typeof corps.motDePasse === "string" ? corps.motDePasse : "";

  const compte = {
    adresse: existante.adresse,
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
    // Vide = « ne touche pas au mot de passe enregistré ». C'est le cas normal :
    // l'écran ne peut pas le relire pour le réafficher, et l'envoyer vide
    // l'effacerait — la boîte tomberait en attente de mot de passe alors que
    // l'utilisateur ne faisait qu'ajouter un membre.
    motDePasse: motDePasse || null,
  };

  if (compte.entrant && !compte.imap) {
    return NextResponse.json({ error: "Serveur de réception (IMAP) manquant." }, { status: 400 });
  }
  if (compte.sortant && !compte.smtp) {
    return NextResponse.json({ error: "Serveur d'envoi (SMTP) manquant." }, { status: 400 });
  }

  // ⚠️  Le rattachement des réponses qu'une AUTRE boîte porte se DÉPLACE : la
  //     mise à jour part sans lui, puis il est confié à celle-ci, retiré de
  //     l'autre (`confierLeRattachement`). Frappe refusait sinon toute la mise à
  //     jour. La boîte qui le porte déjà le garde, comme avant.
  const aDeplacer = declaration.adressageDirect && !existante.adressageDirect;

  if (existante.compteFrappe) {
    try {
      await majCompteFrappe(tenantId, existante.compteFrappe, aDeplacer ? { ...compte, adressageDirect: false } : compte);
    } catch (err) {
      if (err instanceof CompteMailError) {
        // On CONSIGNE l'échec avant de répondre. Sans cela, l'écran afficherait
        // l'erreur une fois et la boîte réapparaîtrait « active » au prochain
        // chargement, alors qu'elle ne relève plus rien.
        await marquerEnDefaut(tenantId, id, err.message);
        // Les serveurs ressaisis ne sont pas ceux de l'hébergeur du domaine : on le
        // dit, avec les bons. L'indice va à l'écran, pas dans l'état consigné.
        const indice = indiceDHebergeur(await hebergeurDuDomaine(existante.adresse), compte);
        return NextResponse.json({ error: indice ? `${err.message} ${indice}` : err.message }, { status: 422 });
      }
      throw err;
    }
  }

  let avertissement: string | null = null;
  let rattachement = declaration.adressageDirect;
  if (aDeplacer) {
    rattachement = false;
    if (existante.compteFrappe) {
      try {
        await confierLeRattachement(tenantId, existante.compteFrappe);
        rattachement = true;
      } catch (err) {
        if (!(err instanceof CompteMailError)) console.error("[messagerie] rattachement non déplacé", err instanceof Error ? err.name : "erreur");
        avertissement = `Boîte mise à jour. Les réponses aux devis et aux factures n'ont pas pu lui être confiées : ${
          err instanceof CompteMailError ? err.message : "votre serveur n'a pas répondu."
        } L'autre boîte les garde.`;
      }
    }
  }

  const fait = await majBoite(tenantId, acces, id, { ...declaration, adressageDirect: rattachement });
  if (!fait) return NextResponse.json({ error: "Boîte introuvable." }, { status: 404 });

  // Choix explicite du Dirigeant, jamais déduit : `default_outgoing` est unique
  // sur le site, et le poser en retire un autre.
  if (corps.parDefaut === true && isManager && existante.compteFrappe && declaration.sortant) {
    try {
      await definirBoiteParDefaut(tenantId, existante.compteFrappe);
    } catch {
      /* confort : la boîte reste utilisable sans être le défaut du site */
    }
  }

  return NextResponse.json({ ok: true, ...(avertissement ? { avertissement } : {}) });
}

export async function DELETE(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager } = guard.session;
  const { id } = await ctx.params;

  // ── Notre ligne d'abord, Frappe ensuite ───────────────────────────────────
  //
  // L'ordre inverse de la création, et pour la même raison : on veut que
  // l'échec possible laisse l'état le moins nuisible.
  //
  // Si Frappe refuse après notre suppression, il reste un compte orphelin qui
  // relève — visible du Dirigeant grâce à `comptesOrphelins`, et supprimable.
  // Si on supprimait chez Frappe d'abord et que notre `DELETE` échouait, il
  // resterait une boîte affichée comme active qui ne relève plus rien, et
  // AUCUN écran ne le dirait.
  // Lu AVANT de retirer : une fois la ligne partie, plus rien ne dit par où la boîte envoyait.
  const avant = await boiteAdministrable(tenantId, { userId, isManager }, id);
  const compteFrappe = await retirerBoite(tenantId, { userId, isManager }, id);
  if (compteFrappe === false) {
    return NextResponse.json({ error: "Boîte introuvable." }, { status: 404 });
  }

  // ── Une boîte Microsoft 365 : son point d'ancrage ne relève rien ──────────
  //
  // Frappe refuse de le supprimer dès qu'un message envoyé s'y rattache — et
  // c'est bien : ces messages restent sur les fiches des devis. Éteint dans les
  // deux sens, il ne fait rien ; annoncer qu'« il continuera de relever » serait
  // faux. La liaison du compte Microsoft, elle, n'est pas retirée ici : elle
  // peut servir à l'agenda de la personne (écran « Connecteurs »).
  if (avant?.transport === "microsoft") {
    if (compteFrappe) await supprimerCompteFrappe(tenantId, compteFrappe).catch(() => undefined);
    return NextResponse.json({ ok: true });
  }

  if (compteFrappe) {
    try {
      await supprimerCompteFrappe(tenantId, compteFrappe);
    } catch (err) {
      if (err instanceof CompteMailError) {
        return NextResponse.json(
          {
            error: `La boîte a été retirée de NØDE Mail, mais son compte n'a pas pu être supprimé du serveur : ${err.message} Il continuera de relever tant qu'il existe.`,
          },
          { status: 207 },
        );
      }
      throw err;
    }
  }

  return NextResponse.json({ ok: true });
}
