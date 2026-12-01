import "server-only";

import { after, NextResponse, type NextRequest } from "next/server";

import { SOURCES_PAR_DEFAUT } from "@/config/connecteurs";
import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import { abonnementDe } from "@/lib/agenda/abonnement";
import { AGENDAS } from "@/lib/agenda/fournisseurs-agenda";
import { cesserLaLecture, demanderLaLecture } from "@/lib/agenda/rendezvous-depot";
import { vosRendezVous } from "@/lib/agenda/rendezvous-lecture";
import { lecturePermise, rendezVousOuvertsA } from "@/lib/agenda/rendezvous-ouverture";
import { activerMiroir, sourcesDesMiroirs } from "@/lib/agenda/miroir-depot";
import { passeDuMiroir } from "@/lib/agenda/miroir-service";
import { compteDe, enregistrerCompte } from "@/lib/comptes-relies/depot";
import { RefusDeJeton } from "@/lib/comptes-relies/erreurs";
import { consommerLiaison, retirerTemoin } from "@/lib/comptes-relies/etats";
import { RACCORDS_DE_COMPTE, type FournisseurDeCompte, type UsageDeLiaison } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { pageDeRetour } from "@/lib/comptes-relies/page-de-retour";
import { JETONS } from "@/lib/comptes-relies/registre";
import { lireEtDeposerLeCarnet } from "@/lib/contacts/import";
import { contactsOuverts } from "@/lib/contacts/ouverture";
import { withTenant } from "@/lib/db/tenant";
import { fermerLesDossiers } from "@/lib/dossiers/depot";
import { dossiersOuvertsA, lecturePermise as lectureDesDossiersPermise } from "@/lib/dossiers/ouverture";
import { relierBoiteMicrosoft } from "@/lib/mail/boite-microsoft";
import { lectureDeLaBoitePermise, receptionOuverteA } from "@/lib/mail/reception-ouverture";
import { BUDGET_A_L_ECRAN } from "@/lib/mail/releve";
import { mettreEnService, moyensReels, passeDeReleve } from "@/lib/mail/releve-service";
import { fichiersAccordes, rangementOuvertA } from "@/lib/rangement/ouverture";
import { clientGraph } from "@/lib/microsoft365/graph";
import { usageOuvert } from "@/lib/microsoft365/ouvertures";
import { TENANT_COMPTES_PERSONNELS } from "@/lib/oauth/microsoft";
import { urlPublique } from "@/lib/site-url";
import { tenantUrl } from "@/lib/tenancy/site-name";

/**
 * Le retour d'un fournisseur, quand il ne s'agit pas d'une connexion : une
 * personne qui vient de relier son compte.
 *
 * ── Pourquoi ce retour partage l'adresse de la connexion ────────────────────
 *
 * Le fournisseur ne revient qu'à une adresse déclarée dans sa console, et une
 * seule l'est : celle de la connexion par compte professionnel. La réutiliser
 * évite d'y toucher. Le retour de la connexion aiguille donc ICI tout état qui
 * porte le préfixe d'une liaison — avant d'avoir lu quoi que ce soit d'autre.
 *
 * ── Ce retour arrive sans session ───────────────────────────────────────────
 *
 * Il tombe sur le domaine racine, où le cookie de session du client (posé sur
 * son sous-domaine) n'existe pas. C'est l'ÉTAT qui dit de quelle personne il
 * s'agit, et le témoin du navigateur qui prouve que c'est bien elle qui revient.
 */

/**
 * Où l'on ramène la personne, avec ce qui s'est passé : sur l'écran d'où elle
 * est partie — les connecteurs pour son agenda, les réglages de la messagerie
 * pour sa boîte. L'écran lit ce paramètre.
 *
 * `personnel` : la boîte est une boîte outlook.com — l'écran le dit avec ses
 * phrases à elle (pas d'administrateur, pas d'Exchange Online). Une indication
 * d'affichage, rien de plus : ce qui a été relié, l'écran le relit en base.
 */
const ecran = (site: string, fournisseur: FournisseurDeCompte, issue: string, usage: UsageDeLiaison = "agenda", personnel = false) =>
  // « reception » revient au même endroit que « courrier » : c'est le même bloc
  // qui dit ce qu'il en est de la boîte, et de ce qu'elle reçoit.
  usage === "courrier" || usage === "reception"
    ? tenantUrl(site, `/settings/messagerie?${fournisseur}=${issue}${personnel ? "&compte=personnel" : ""}#boite-${fournisseur}`)
    : usage === "contacts"
      ? tenantUrl(site, `/ia/connecteurs/contacts?${fournisseur}=${issue}`)
      : usage === "fichiers"
        ? // `pour=documents` : l'écran ouvre le panneau du rangement, et c'est LUI qui dit ce qui s'est passé — pas celui de l'agenda.
          tenantUrl(site, `/ia/connecteurs?${fournisseur}=${issue}&pour=documents`)
        : usage === "rendezvous"
          ? // De même : c'est le panneau « Vos rendez-vous » qui dit ce qui a été lu.
            tenantUrl(site, `/ia/connecteurs?${fournisseur}=${issue}&pour=rendezvous`)
          : usage === "dossiers"
            ? // Et celui de la lecture des dossiers, où il reste à cocher ce qui s'ouvre.
              tenantUrl(site, `/ia/connecteurs?${fournisseur}=${issue}&pour=dossiers`)
            : tenantUrl(site, `/ia/connecteurs?${fournisseur}=${issue}#compte-${fournisseur}`);

const COURRIER = CAPACITES.find((c) => c.id === "courrier")!;

/** L'usage demandé est-il ouvert à cet espace, chez ce fournisseur ? Relu AU RETOUR : il a pu être refermé entre-temps. */
async function usageOuvertA(usage: UsageDeLiaison, fournisseur: FournisseurDeCompte, tenantId: string): Promise<boolean> {
  if (usage === "fichiers") return rangementOuvertA(fournisseur, tenantId);
  // L'envoi d'e-mails n'existe que chez Microsoft.
  if (usage === "courrier") return fournisseur === "microsoft" && usageOuvert("courrier", tenantId);
  // La réception aussi — et elle a son propre réglage, qui suppose celui de l'envoi.
  if (usage === "reception") return fournisseur === "microsoft" && receptionOuverteA(tenantId);
  if (usage === "contacts") return contactsOuverts(fournisseur, tenantId);
  if (usage === "rendezvous") return rendezVousOuvertsA(fournisseur, tenantId);
  if (usage === "dossiers") return dossiersOuvertsA(fournisseur, tenantId);
  return AGENDAS[fournisseur].ouvert(tenantId);
}

/**
 * La personne est-elle toujours là — et, pour le rangement, toujours Dirigeant ?
 *
 * ⚠️  Relu AU RETOUR, dans la base : la liaison a pu durer trente minutes, et
 *     c'est chez cette personne que les factures de l'entreprise iraient.
 */
async function personneActive(tenantId: string, userId: string, usage: UsageDeLiaison): Promise<boolean> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.query<{ role: string }>("SELECT role FROM users WHERE id = $1 AND deactivated_at IS NULL", [userId]),
  );
  return rows.length > 0 && (usage !== "fichiers" || rows[0].role === "manager");
}

export async function retourDeLiaison(request: NextRequest, fournisseur: FournisseurDeCompte, etat: string): Promise<NextResponse> {
  const q = request.nextUrl.searchParams;
  const raccord = RACCORDS_DE_COMPTE[fournisseur];
  const issue = await consommerLiaison(fournisseur, etat, request.cookies.get(raccord.temoin)?.value ?? null);

  const finir = (reponse: NextResponse) => {
    // Le témoin ne sert qu'une fois, quelle que soit l'issue.
    reponse.headers.append("Set-Cookie", retirerTemoin(fournisseur));
    return reponse;
  };
  const panneau = (usage: UsageDeLiaison): UsageDeLiaison => usage;

  if (!issue.ok) {
    if (issue.refus === "temoin") {
      // Le bon état, le mauvais navigateur : la personne a commencé ailleurs,
      // ou quelqu'un lui a fait ouvrir un lien qui n'était pas le sien.
      console.warn(`[comptes-relies] retour ${fournisseur} refusé : témoin absent ou différent`);
      return finir(NextResponse.redirect(ecran(issue.site, fournisseur, "navigateur", panneau(issue.usage), issue.personnel)));
    }
    return finir(
      pageDeRetour(
        "Ce lien de liaison n'est plus valable",
        ["Il a expiré (trente minutes), ou il a déjà servi. Retournez dans NØDE OS, sur l'écran d'où vous êtes parti, et recommencez."],
        410,
      ),
    );
  }

  const { tenantId, userId, site, verificateur, usage, personnel } = issue.liaison;
  const vers = (motif: string) => finir(NextResponse.redirect(ecran(site, fournisseur, motif, panneau(usage), personnel)));
  const liaison = LIAISONS[fournisseur];

  // ── Un compte PERSONNEL Microsoft ne sert QU'À la messagerie ───────────────
  //
  // Aucune route n'ouvre chez lui une liaison d'un autre usage (le type
  // l'interdit, `etats.ts`).
  if (personnel && usage !== "courrier" && usage !== "reception") return vers("refuse");

  if (!(await usageOuvertA(usage, fournisseur, tenantId))) return vers("ferme");

  if (q.get("error")) return vers(liaison.motif(q, personnel));

  const code = q.get("code");
  // ⚠️  L'application de la porte d'où la personne est partie : le code ne
  //     s'échange qu'auprès de celle qui l'a émis.
  const identifiants = await JETONS[fournisseur].identifiants(personnel ? { annuaire: TENANT_COMPTES_PERSONNELS } : undefined);
  if (!code || !identifiants) return vers("indisponible");

  try {
    if (!(await personneActive(tenantId, userId, usage))) return vers("refuse");

    const maintenant = new Date();
    const { jetons, identite } = await liaison.echanger({
      clientId: identifiants.clientId,
      clientSecret: identifiants.clientSecret,
      code,
      // ⚠️  La même adresse, au caractère près, que celle du départ : le
      //     fournisseur compare les deux et refuse le code au moindre écart.
      retour: `${urlPublique()}${raccord.cheminRetour}`,
      verificateur,
      // Un carnet de contacts se lit une fois : l'accès n'a pas à pouvoir se renouveler.
      ponctuel: usage === "contacts",
      usage,
      personnel,
    });

    // ── Un carnet de contacts : lu maintenant, et RIEN n'est gardé de l'accès ──
    //
    // ⚠️  AVANT `enregistrerCompte`, et c'est voulu : ce jeton ne sait que lire
    //     des contacts, pendant une heure. L'enregistrer remplacerait la liaison
    //     de l'agenda de la personne par un accès qui ne peut plus écrire dans
    //     son agenda — et garderait ce qu'on a promis de ne pas garder.
    if (usage === "contacts") {
      return vers(
        await lireEtDeposerLeCarnet({ tenantId, userId, fournisseur, jeton: jetons.acces, portees: jetons.portees, compte: identite.compte }),
      );
    }
    // ── Un compte personnel ne prend JAMAIS la place d'un compte professionnel ─
    //
    // Une personne n'a qu'une liaison Microsoft. Celle d'un compte professionnel
    // peut porter son agenda, ses rendez-vous, ses dossiers : la remplacer par
    // une boîte outlook.com les arrêterait tous, sans qu'elle l'ait demandé.
    // Relu ICI, au retour : la route de départ l'a déjà refusé, mais trente
    // minutes ont pu passer.
    if (personnel) {
      const deja = await compteDe(tenantId, userId, "microsoft");
      if (deja && !deja.personnel) return vers("deja_pro");
    }
    await enregistrerCompte({ tenantId, userId, fournisseur, identite, jetons, maintenant });

    // ── Ce que la personne vient de RETIRER ─────────────────────────────────
    //
    // Chaque nouvelle liaison redemande ce qui était déjà accordé, et l'écran
    // du fournisseur laisse décocher. Si la lecture des rendez-vous n'est plus
    // dans ce qu'il vient d'accorder, c'est que la personne l'a décochée : sa
    // demande tombe avec — plutôt qu'un accueil qui lui réclamerait, chaque
    // matin, une autorisation qu'elle a choisi de reprendre.
    if (usage !== "rendezvous" && !lecturePermise(fournisseur, jetons.portees)) {
      await cesserLaLecture(tenantId, userId, fournisseur).catch((err) =>
        console.error(`[comptes-relies] demande de lecture ${fournisseur} non retirée`, err instanceof Error ? err.name : "erreur"),
      );
    }

    // De même pour ses dossiers : si le compte ne porte plus de quoi les lire,
    // c'est qu'elle a décoché cette ligne-là. Ils sont refermés — une liste de
    // dossiers « ouverts » que plus rien ne peut lire ferait mentir l'écran, et
    // se rouvrirait toute seule le jour où l'autorisation reviendrait.
    if (usage !== "dossiers" && !lectureDesDossiersPermise(fournisseur, jetons.portees)) {
      await fermerLesDossiers(tenantId, userId, fournisseur).catch((err) =>
        console.error(`[comptes-relies] dossiers ${fournisseur} non refermés`, err instanceof Error ? err.name : "erreur"),
      );
    }

    // ── La boîte d'envoi : le compte est relié, il reste à la mettre en place ──
    if (usage === "courrier" || usage === "reception") {
      // Microsoft accorde tout ou rien ; on le vérifie quand même, parce qu'une
      // boîte « reliée » qui ne peut pas envoyer est pire que pas de boîte.
      if (!capaciteAccordee(jetons.portees, COURRIER)) return vers("accord_requis");
      const boite = await relierBoiteMicrosoft({ tenantId, userId, graph: clientGraph(jetons.acces), personnel });
      // L'agenda n'est PAS mis en service ici : la personne a demandé sa boîte.
      if (boite.issue !== "reliee") return vers(boite.issue);
      if (usage === "courrier") return vers("relie");

      // ── Et la réception : demandée, mise en service, prouvée tout de suite ──
      //
      // La boîte est en place pour l'envoi quoi qu'il arrive ensuite : ce qui
      // suit ne peut que dire, au pire, « la réception n'a pas démarré ».
      if (!lectureDeLaBoitePermise(jetons.portees)) return vers("lecture_refusee");
      const mise = await mettreEnService(tenantId, userId, undefined, { jeton: jetons.acces, portees: jetons.portees });
      // Une issue, un mot, écrit en toutes lettres : c'est ce qui permet de
      // vérifier que chacun a sa phrase à l'écran.
      if (mise.issue === "ferme") return vers("reception_fermee");
      if (mise.issue === "accord_requis") return vers("lecture_refusee");
      if (mise.issue !== "en_service") return vers("reception_a_reprendre");
      // La première relève a lieu MAINTENANT, avant de la ramener : elle revient
      // sur un écran qui dit ce qui a été copié — et non sur un « En service »
      // que rien ne prouve. Bornée ; le reste des cent derniers messages suit.
      let minuterie: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        passeDeReleve(tenantId, mise.boiteId, { ...moyensReels(), budget: BUDGET_A_L_ECRAN, tours: 1, rattrapage: "jamais" }),
        new Promise<void>((resoudre) => {
          minuterie = setTimeout(resoudre, 10_000);
        }),
      ])
        .catch((err) => console.error("[comptes-relies] première relève interrompue", err instanceof Error ? err.name : "erreur"))
        .finally(() => clearTimeout(minuterie));
      after(() =>
        passeDeReleve(tenantId, mise.boiteId).catch((err) =>
          console.error("[comptes-relies] suite de la première relève interrompue", err instanceof Error ? err.name : "erreur"),
        ),
      );
      return vers("recoit");
    }

    // ── Le rangement des documents : le compte est relié, il reste à le régler ─
    //
    // ⚠️  Rien ne démarre ici, et c'est voulu. Relier son agenda le met en
    //     service d'office — la personne a lu ce qui s'y écrirait. Pour le
    //     rangement, il lui reste à choisir CE QUI part chez elle et depuis
    //     quand : déposer d'office toutes les factures de l'année parce qu'elle
    //     a relié son compte, ce serait décider à sa place.
    if (usage === "fichiers") {
      return vers(fichiersAccordes(fournisseur, jetons.portees) ? "relie" : "accord_requis");
    }

    // ── La lecture des rendez-vous : demandée, et prouvée tout de suite ─────
    //
    // ⚠️  Le miroir d'agenda n'est PAS mis en service ici : la personne a
    //     demandé à VOIR ses rendez-vous, pas à recevoir ses échéances dans son
    //     agenda. Ce sont deux gestes, et le second s'écrit chez elle.
    if (usage === "rendezvous") {
      if (!lecturePermise(fournisseur, jetons.portees)) return vers("accord_requis");
      if (!(await demanderLaLecture(tenantId, userId, fournisseur))) return vers("indisponible");
      // La première lecture a lieu MAINTENANT, avant de la ramener : elle revient
      // sur un écran qui dit ce qui a été lu — ou pourquoi rien ne l'a été —
      // et non sur un « Relié » que rien ne prouve. Bornée : huit secondes.
      await vosRendezVous({ tenantId, userId }, maintenant).catch((err) =>
        console.error(`[comptes-relies] première lecture ${fournisseur} interrompue`, err instanceof Error ? err.name : "erreur"),
      );
      return vers("relie");
    }

    // ── La lecture des dossiers : le compte est relié, RIEN n'est encore ouvert ─
    //
    // ⚠️  Ni dossier ouvert d'office, ni agenda mis en service : la personne
    //     vient de donner de quoi lire tout son stockage, et ce qui sera lu,
    //     c'est elle qui le coche, dossier par dossier, sur l'écran où elle
    //     revient. Tant qu'elle n'a rien coché, son assistant ne voit rien.
    if (usage === "dossiers") {
      return vers(lectureDesDossiersPermise(fournisseur, jetons.portees) ? "relie" : "accord_requis");
    }

    // ── Relier, c'est demander ses échéances dans son agenda ────────────────
    //
    // La personne vient de lire, sur notre écran puis sur celui du fournisseur,
    // ce qui allait être écrit dans son agenda. Lui faire cliquer un second
    // bouton pour que cela commence serait un écran « Relié » où rien ne se
    // passe. Le miroir démarre donc ici, avec ce qu'elle a déjà choisi
    // d'afficher — sur un autre miroir, ou sur son abonnement d'agenda.
    const dejaChoisies =
      (await sourcesDesMiroirs(tenantId, userId).catch(() => null)) ??
      (await abonnementDe(tenantId, userId).catch(() => null))?.sources ??
      null;
    await activerMiroir(tenantId, userId, fournisseur, dejaChoisies?.length ? dejaChoisies : SOURCES_PAR_DEFAUT);
    after(() =>
      passeDuMiroir(tenantId, userId, fournisseur).catch((err) =>
        console.error(`[comptes-relies] première passe ${fournisseur} interrompue`, err),
      ),
    );

    return vers("relie");
  } catch (err) {
    if (err instanceof RefusDeJeton) {
      if (err.code === "agenda_refuse") return vers("agenda_refuse");
      if (err.code === "fichiers_refuses") return vers("fichiers_refuses");
      if (err.code === "rendezvous_refuses") return vers("rendezvous_refuses");
      if (err.code === "dossiers_refuses") return vers("dossiers_refuses");
      if (err.nature === "accord") return vers("accord_requis");
      if (err.code === "compte_personnel") return vers("compte_personnel");
      if (err.code === "compte_professionnel") return vers("compte_professionnel");
      if (err.nature === "passager") return vers("indisponible");
      // Le détail reste dans le journal : il cite des identifiants d'application.
      console.error(`[comptes-relies] échange ${fournisseur} refusé (${err.code} ${err.numeros.join(",")})`);
      return vers(err.nature === "application" ? "indisponible" : "refuse");
    }
    console.error(`[comptes-relies] liaison ${fournisseur} non enregistrée`, err);
    return vers("indisponible");
  }
}
