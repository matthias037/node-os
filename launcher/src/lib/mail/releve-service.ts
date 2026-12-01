import "server-only";

import { MOTIFS_D_ARRET, PASSES_MANQUEES } from "@/config/reception-microsoft";
import { LiaisonInutilisable, jetonValide } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur, RefusDeJeton, type Renouvellement } from "@/lib/comptes-relies/erreurs";
import { FrappeWriteError } from "@/lib/frappe-sync/frappe-writer";
import { adresseDeLaBoite, boiteMicrosoftDe } from "@/lib/mail/boite-microsoft";
import { envoiPermis, lectureDeLaBoitePermise, receptionOuverteA } from "@/lib/mail/reception-ouverture";
import {
  BUDGET,
  FENETRE_DE_RATTRAPAGE_MS,
  RefusDefinitif,
  ReleveInterrompue,
  executerRattrapage,
  executerReleve,
  phraseDuBilan,
  type BilanDeReleve,
  type FrappeDeLaReleve,
  type MoyensDeReleve,
} from "@/lib/mail/releve";
import { activerReleve, arreterDOffice, boiteARelever, contexteDeReleve, noterPasse, prendreLaPasse, relevesAFaire } from "@/lib/mail/releve-depot";
import { frappeDeLaReleve } from "@/lib/mail/releve-frappe";
import { clientGraph, transportPatient, type Graph } from "@/lib/microsoft365/graph";
import {
  TAILLE_DE_PAGE,
  cheminDUnMessage,
  cheminDUnePiece,
  cheminDesMessages,
  cheminDesPieces,
  cheminDuPlusAncienACopier,
  cheminDuSurvol,
  contenuDePiece,
  instantDeDepart,
  lirePieces,
} from "@/lib/microsoft365/reception";
import { TenantTargetError, resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * La relève d'une boîte Microsoft 365, branchée sur la vraie base, le vrai
 * Frappe et Microsoft. La logique est dans `releve.ts`, qui ne connaît aucun
 * des trois.
 */

export type IssueDePasse =
  /** La passe a tourné jusqu'au bout. */
  | { issue: "faite"; bilan: BilanDeReleve }
  /** Rien à faire : pas de relève, relève arrêtée, espace fermé, autre passe en cours. */
  | { issue: "ignoree" }
  /** Son titulaire doit agir (relier de nouveau, redonner l'autorisation) : la relève s'est arrêtée, et l'écran le lui dit. */
  | { issue: "a_la_personne" }
  /** Microsoft, Frappe ou le réseau, momentanément. */
  | { issue: "passagere" }
  /** C'est chez NOUS que cela casse : application refusée, requête mal formée, droit manquant au compte de service. */
  | { issue: "defaut" };

export interface MoyensDePasse {
  graph: (jeton: string) => Graph;
  /** Le même client, patient : pour le contenu d'une pièce jointe. Absent : le client ordinaire. */
  graphPatient?: (jeton: string) => Graph;
  /** Ce que la relève écrit chez Frappe, pour cette entreprise et ce compte de messagerie. */
  frappe: (tenantId: string, compte: string) => Promise<FrappeDeLaReleve>;
  /** Le renouvellement du jeton — remplacé dans les essais, qui ne joignent jamais Microsoft. */
  renouvellement?: Renouvellement;
  maintenant: Date;
  /** Combien de messages un tour copie au plus. */
  budget: number;
  /**
   * Combien de tours une passe enchaîne quand il reste du courrier — une boîte
   * qu'on vient de mettre en service a cent messages à copier, et les faire
   * attendre vingt-cinq minutes par paquets de vingt donnerait une boîte où le
   * courrier du jour manque pendant une demi-heure.
   */
  tours: number;
  /** Au-delà, la passe n'entame plus de tour : la suivante continuera. */
  tempsMaxMs: number;
  /**
   * Le rattrapage — ce qui est entré dans la boîte sans être neuf (voir
   * `lib/mail/releve.ts`) : `du` = une fois par heure, la passe de fond ;
   * `toujours` = au clic sur « Relever maintenant », parce que c'est ce que la
   * personne attend de ce bouton quand elle vient de repêcher un message ;
   * `jamais` = la toute première relève, où tout est encore devant le curseur.
   */
  rattrapage: "du" | "toujours" | "jamais";
  horloge?: () => number;
}

/** Tous les combien le rattrapage tourne, en passe de fond. */
export const RATTRAPAGE_TOUTES_LES_MS = 3_600_000;

/** Les vrais moyens. Exporté pour l'essai contre une vraie base, qui en remplace deux sur trois. */
export const moyensReels = (): MoyensDePasse => ({
  graph: (jeton) => clientGraph(jeton),
  graphPatient: (jeton) => clientGraph(jeton, transportPatient),
  frappe: async (tenantId, compte) => frappeDeLaReleve(await resolveTenantTarget(tenantId), compte),
  maintenant: new Date(),
  budget: BUDGET,
  tours: 6,
  tempsMaxMs: 150_000,
  rattrapage: "du",
});

/**
 * La boîte, telle que la relève la lit chez Microsoft : sa boîte de réception,
 * ses pièces jointes.
 *
 * `patient` : le client qui lit le CONTENU d'une pièce — le même jeton, un
 * délai plus long (`transportPatient`). Par défaut, le client ordinaire.
 */
export const moyensDeReleve = (graph: Graph, frappe: FrappeDeLaReleve, adresse: string, patient: Graph = graph): MoyensDeReleve => ({
  lister: (depuis, max) => graph.lister(cheminDesMessages(depuis, TAILLE_DE_PAGE), { max }),
  survoler: (depuis, max) => graph.lister(cheminDuSurvol(depuis), { max }),
  message: async (id) => {
    try {
      return await graph.appeler("GET", cheminDUnMessage(id));
    } catch (err) {
      // « Il n'est plus là » est une réponse, pas une panne : il a été déplacé ou supprimé entre-temps.
      if (err instanceof ErreurDeFournisseur && err.nature === "absent") return null;
      throw err;
    }
  },
  pieces: async (message) => lirePieces(await graph.appeler("GET", cheminDesPieces(message))),
  contenu: async (message, piece) => {
    try {
      return contenuDePiece(await patient.appeler("GET", cheminDUnePiece(message, piece)));
    } catch (err) {
      // ⚠️  Le contenu n'est pas arrivé — délai dépassé, connexion coupée —
      //     alors que Microsoft venait de répondre pour la liste des pièces.
      //     Le retenter toutes les cinq minutes arrêterait la boîte derrière ce
      //     message, peut-être pour toujours : la pièce est dite « non copiée »,
      //     elle est dans Outlook, et le courrier continue d'arriver.
      if (err instanceof ErreurDeFournisseur && err.nature === "panne" && err.statut === 0) return null;
      throw err;
    }
  },
  frappe,
  adresse,
});

/** Ce que le rattrapage a copié s'ajoute à la passe ; son curseur, lui, ne compte pas — il n'en a pas. */
function avecLeRattrapage(passe: BilanDeReleve, r: BilanDeReleve): BilanDeReleve {
  return { ...cumuler(passe, r), encore: passe.encore || r.encore, curseur: passe.curseur };
}

/** Deux tours d'une même passe, en un seul bilan. */
function cumuler(a: BilanDeReleve, b: BilanDeReleve): BilanDeReleve {
  return {
    copies: a.copies + b.copies,
    dejaLa: a.dejaLa + b.dejaLa,
    ignores: a.ignores + b.ignores,
    illisibles: a.illisibles + b.illisibles,
    pieces: a.pieces + b.pieces,
    piecesNonCopiees: a.piecesNonCopiees + b.piecesNonCopiees,
    aLireDansOutlook: a.aLireDansOutlook + b.aLireDansOutlook,
    encore: b.encore,
    curseur: Math.max(a.curseur, b.curseur),
  };
}

/**
 * Une passe de relève pour UNE boîte.
 *
 * ── Une panne ne perd rien ──────────────────────────────────────────────────
 *
 * La relève ne fait que COPIER : une passe interrompue laisse ce qui était
 * copié, note où elle en était, et la suivante reprend là. Rien ici ne touche à
 * la boîte de la personne chez Microsoft.
 *
 * ── Qui doit agir ───────────────────────────────────────────────────────────
 *
 * ⚠️  Les refus sont rangés par ce qu'ils obligent à faire — c'est sur
 *     `defaut` que l'ordonnanceur nous alerte, et sur `a_la_personne` que
 *     l'écran s'adresse au titulaire. Prendre l'un pour l'autre, c'est soit
 *     nous réveiller pour une autorisation retirée, soit dire à un client de
 *     « relier de nouveau » quand c'est notre réglage qui manque.
 *
 * ⚠️  Quand c'est au titulaire d'agir, la relève s'ARRÊTE d'office, et la boîte
 *     cesse d'être « relevée » pour le reste du produit : une séquence
 *     commerciale qui compte sur elle pour voir une réponse doit le savoir.
 */
export async function passeDeReleve(tenantId: string, boiteId: string, moyens: MoyensDePasse = moyensReels()): Promise<IssueDePasse> {
  const c = await contexteDeReleve(tenantId, boiteId);
  if (!c || c.arretMotif) return { issue: "ignoree" };
  // Fermée par le réglage : rien ne tourne et rien n'est défait — elle repart
  // telle quelle le jour où on la rouvre.
  if (!receptionOuverteA(tenantId)) return { issue: "ignoree" };
  if (!(await prendreLaPasse(tenantId, boiteId))) return { issue: "ignoree" };

  let fait: BilanDeReleve = { copies: 0, dejaLa: 0, ignores: 0, illisibles: 0, pieces: 0, piecesNonCopiees: 0, aLireDansOutlook: 0, encore: false, curseur: c.curseur };
  let rattrape = false;
  const noter = (succes: boolean, detail: string) =>
    noterPasse(tenantId, boiteId, { succes, detail, curseur: fait.curseur, copies: fait.copies + fait.aLireDansOutlook, rattrape });
  const arreter = async (motif: string): Promise<IssueDePasse> => {
    await arreterDOffice(tenantId, boiteId, motif);
    await noter(false, motif);
    return { issue: "a_la_personne" };
  };
  const reporter = async (detail: string): Promise<IssueDePasse> => {
    await noter(false, detail);
    return { issue: "passagere" };
  };
  const enDefaut = async (trace: string): Promise<IssueDePasse> => {
    // Le détail reste dans le journal : statut et code, jamais un texte venu d'ailleurs.
    console.error(`[releve-microsoft] ${c.site} : ${trace}`);
    await noter(false, PASSES_MANQUEES.defaut);
    return { issue: "defaut" };
  };
  const jeton = (forcer = false) =>
    jetonValide(tenantId, c.proprietaire, "microsoft", moyens.maintenant, { renouvellement: moyens.renouvellement, forcer });
  const motifDeLiaison = (err: LiaisonInutilisable) => (err.nature === "accord" ? MOTIFS_D_ARRET.accord : MOTIFS_D_ARRET.liaison);

  try {
    // ⚠️  Vérifié à CHAQUE passe : le courrier de quelqu'un qui n'a plus de
    //     compte ici ne continue pas d'arriver dans NØDE OS.
    if (!c.titulaireActif) return await arreter(MOTIFS_D_ARRET.titulaire);

    const rendu = await jeton();
    if (!lectureDeLaBoitePermise(rendu.portees)) return await arreter(MOTIFS_D_ARRET.accord);

    const m = moyensDeReleve(moyens.graph(rendu.jeton), await moyens.frappe(tenantId, c.compteFrappe), c.adresse, moyens.graphPatient?.(rendu.jeton));
    const horloge = moyens.horloge ?? Date.now;
    const debut = horloge();
    for (let tour = 0; tour < Math.max(1, moyens.tours); tour++) {
      let bilan: BilanDeReleve;
      try {
        bilan = await executerReleve(m, { curseur: fait.curseur, plancher: c.depuis }, moyens.budget);
      } catch (err) {
        // Ce que ce tour a copié avant de s'arrêter compte aussi.
        if (err instanceof ReleveInterrompue) fait = cumuler(fait, err.bilan);
        throw err;
      }
      fait = cumuler(fait, bilan);
      if (!bilan.encore || horloge() - debut >= moyens.tempsMaxMs) break;
    }

    // ── Le rattrapage : une fois la relève À JOUR, et pas avant ─────────────
    //
    // Tant qu'il reste du courrier devant le curseur, c'est lui qui passe : le
    // rattrapage regarde derrière, et peut attendre cinq minutes.
    const du = c.rattrapageLe === null || moyens.maintenant.getTime() - c.rattrapageLe >= RATTRAPAGE_TOUTES_LES_MS;
    if (!fait.encore && moyens.rattrapage !== "jamais" && (moyens.rattrapage === "toujours" || du)) {
      // Jamais plus loin que le départ de la relève : ce qui est plus ancien n'a pas à être copié.
      const depuis = Math.max(c.depuis, moyens.maintenant.getTime() - FENETRE_DE_RATTRAPAGE_MS);
      let repris: BilanDeReleve;
      try {
        repris = await executerRattrapage(m, { depuis, curseur: fait.curseur }, moyens.budget);
      } catch (err) {
        if (err instanceof ReleveInterrompue) fait = avecLeRattrapage(fait, err.bilan);
        throw err;
      }
      fait = avecLeRattrapage(fait, repris);
      // S'il en reste, la date n'est PAS posée : le prochain passage continue.
      rattrape = !repris.encore;
    }
    await noter(true, phraseDuBilan(fait));
    return { issue: "faite", bilan: fait };
  } catch (err) {
    const cause = err instanceof ReleveInterrompue ? err.cause : err;

    if (cause instanceof LiaisonInutilisable) return arreter(motifDeLiaison(cause));

    if (cause instanceof ErreurDeFournisseur) {
      if (cause.nature === "droit") return arreter(MOTIFS_D_ARRET.accord);
      if (cause.nature === "boite") return arreter(MOTIFS_D_ARRET.sansBoite);
      if (cause.nature === "jeton") {
        // Microsoft vient de refuser un jeton que nous tenions pour bon. On en
        // demande un neuf TOUT DE SUITE : si la liaison est rompue, c'est
        // maintenant qu'on l'apprend — et non dans une heure, à l'échéance du
        // jeton, après douze passes qui auront toutes échoué sans rien dire.
        try {
          await jeton(true);
        } catch (refus) {
          if (refus instanceof LiaisonInutilisable) return arreter(motifDeLiaison(refus));
        }
        return reporter(PASSES_MANQUEES.microsoft);
      }
      if (cause.nature === "trop" || cause.nature === "panne") return reporter(PASSES_MANQUEES.microsoft);
      // Requête refusée dans sa forme, conflit ou absence inattendus : notre code.
      return enDefaut(`requête refusée par Microsoft (${cause.statut} ${cause.code})`);
    }

    if (cause instanceof RefusDeJeton) {
      if (cause.nature === "passager") return reporter(PASSES_MANQUEES.microsoft);
      return enDefaut(`l'application NØDE OS est refusée par Microsoft (${cause.code} ${cause.numeros.join(",")})`);
    }

    if (cause instanceof FrappeWriteError) {
      // 401, 403 : ce sont NOS droits sur le site qui manquent — chaque message
      // suivant serait refusé de même.
      if (cause.status === 401 || cause.status === 403) return enDefaut(`Frappe refuse l'écriture au compte de service (${cause.status})`);
      if (cause.retryable) return reporter(PASSES_MANQUEES.frappe);
      return enDefaut(`Frappe refuse une lecture de la relève (${cause.status})`);
    }
    if (cause instanceof TenantTargetError) {
      if (cause.retryable) return reporter(PASSES_MANQUEES.frappe);
      return enDefaut("le site de l'entreprise est introuvable");
    }
    // Frappe a refusé un message, PUIS la fiche qui devait tenir sa place : ce
    // n'est plus le message qui est en cause, c'est le site.
    if (cause instanceof RefusDefinitif) return enDefaut("Frappe refuse jusqu'à la fiche de renvoi : le point d'ancrage de la boîte a peut-être disparu");

    return enDefaut(`passe interrompue (${cause instanceof Error ? cause.name : "erreur"})`);
  }
}

// ── La mise en service ──────────────────────────────────────────────────────

export type IssueDeMiseEnService =
  | { issue: "en_service"; boiteId: string }
  /** La réception n'est pas ouverte à cet espace. */
  | { issue: "ferme" }
  /** Le compte n'a pas de boîte, ou aucune boîte Microsoft 365 n'est en place pour cette personne. */
  | { issue: "sans_boite" }
  /** Le compte relié n'est pas celui de sa boîte : la relever copierait le courrier d'une AUTRE boîte dans celle-ci. */
  | { issue: "autre_boite" }
  /** L'autorisation de lire (ou d'envoyer) n'a pas été donnée. */
  | { issue: "accord_requis" }
  /** Le compte n'est plus relié, ou Microsoft ne reconnaît plus la liaison. */
  | { issue: "liaison" }
  | { issue: "indisponible" };

/**
 * Met la relève en service pour la boîte de CETTE personne.
 *
 * ── La boîte du compte, et aucune autre ─────────────────────────────────────
 *
 * ⚠️  C'est Microsoft qui dit de quelle boîte le compte relié est le compte
 *     (`/me`), et la relève n'est mise en service que sur la boîte de la
 *     messagerie qui porte CETTE adresse. Sans cela, quelqu'un qui relie un
 *     second compte Microsoft verrait le courrier de l'un copié dans la boîte
 *     de l'autre.
 *
 * ── D'où elle part ──────────────────────────────────────────────────────────
 *
 * Des cent derniers messages de la boîte de réception — comme une boîte par mot
 * de passe à sa première relève (`lib/mail/comptes.ts`).
 */
export async function mettreEnService(
  tenantId: string,
  userId: string,
  moyens: Pick<MoyensDePasse, "graph" | "renouvellement" | "maintenant"> = moyensReels(),
  connu?: { jeton: string; portees: readonly string[] },
): Promise<IssueDeMiseEnService> {
  if (!receptionOuverteA(tenantId)) return { issue: "ferme" };

  let rendu: { jeton: string; portees: readonly string[] };
  try {
    rendu = connu ?? (await jetonValide(tenantId, userId, "microsoft", moyens.maintenant, { renouvellement: moyens.renouvellement }));
  } catch (err) {
    if (err instanceof LiaisonInutilisable) return { issue: "liaison" };
    if (err instanceof RefusDeJeton) {
      if (err.nature !== "passager") console.error(`[releve-microsoft] l'application NØDE OS est refusée par Microsoft (${err.code} ${err.numeros.join(",")})`);
      return { issue: "indisponible" };
    }
    throw err;
  }
  if (!lectureDeLaBoitePermise(rendu.portees) || !envoiPermis(rendu.portees)) return { issue: "accord_requis" };

  const graph = moyens.graph(rendu.jeton);
  try {
    const adresse = await adresseDeLaBoite(graph);
    if (!adresse) return { issue: "sans_boite" };
    const boiteId = await boiteARelever(tenantId, userId, adresse);
    if (!boiteId) return { issue: (await boiteMicrosoftDe(tenantId, userId)) ? "autre_boite" : "sans_boite" };

    const depuis = instantDeDepart(await graph.appeler("GET", cheminDuPlusAncienACopier()));
    if (!(await activerReleve(tenantId, userId, boiteId, new Date(depuis)))) return { issue: "sans_boite" };
    return { issue: "en_service", boiteId };
  } catch (err) {
    if (err instanceof ErreurDeFournisseur) {
      if (err.nature === "droit") return { issue: "accord_requis" };
      if (err.nature === "boite") return { issue: "sans_boite" };
      if (err.nature === "requete") console.error(`[releve-microsoft] mise en service : requête refusée par Microsoft (${err.statut} ${err.code})`);
      return { issue: "indisponible" };
    }
    throw err;
  }
}

// ── La passe de fond ────────────────────────────────────────────────────────

export interface BilanGlobal {
  /** Boîtes en service à cette passe. */
  boites: number;
  /** Messages copiés. */
  copies: number;
  /** Boîtes dont le titulaire doit agir : la relève s'est arrêtée, son écran le dit. Pas une panne. */
  aLaPersonne: number;
  passageres: number;
  /** Ce qui casse chez NOUS — c'est sur ce nombre que l'ordonnanceur alerte. */
  erreurs: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

/** Au-delà, la passe d'une boîte est abandonnée à son sort et la suivante commence. */
const DELAI_PAR_BOITE_MS = 240_000;

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/** Le bilan de la DERNIÈRE passe : la route répond avant de travailler, un 200 ne dit rien de ce qu'elle a réussi. */
export function dernierBilanGlobal(): BilanGlobal | null {
  return dernier;
}

/** La passe de l'ordonnanceur : toutes les boîtes en service, l'une après l'autre. `null` si une passe tourne déjà. */
export function lancerReleveGlobale(passe: typeof passeDeReleve = passeDeReleve): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const aFaire = await relevesAFaire();
    const total: BilanGlobal = { boites: aFaire.length, copies: 0, aLaPersonne: 0, passageres: 0, erreurs: 0, fin: "" };
    for (const { tenantId, boiteId } of aFaire) {
      let minuterie: ReturnType<typeof setTimeout> | undefined;
      try {
        // ⚠️  Bornée : une boîte dont la passe ne revient pas ne doit pas priver
        //     les suivantes de la leur — ni empêcher toute passe future,
        //     puisqu'une seule tourne à la fois.
        const r = await Promise.race([
          passe(tenantId, boiteId),
          new Promise<"trop_long">((resoudre) => {
            minuterie = setTimeout(() => resoudre("trop_long"), DELAI_PAR_BOITE_MS);
          }),
        ]);
        if (r === "trop_long") {
          total.erreurs++;
          console.error(`[releve-microsoft] boîte ${boiteId} : passe abandonnée après ${DELAI_PAR_BOITE_MS / 1000} s`);
        } else if (r.issue === "faite") total.copies += r.bilan.copies + r.bilan.aLireDansOutlook;
        else if (r.issue === "a_la_personne") total.aLaPersonne++;
        else if (r.issue === "passagere") total.passageres++;
        else if (r.issue === "defaut") total.erreurs++;
      } catch (err) {
        // Une boîte en défaut ne doit pas priver les suivantes de leur relève.
        total.erreurs++;
        console.error(`[releve-microsoft] boîte ${boiteId} : passe interrompue`, err instanceof Error ? err.name : err);
      } finally {
        clearTimeout(minuterie);
      }
    }
    total.fin = new Date().toISOString();
    dernier = total;
    return total;
  })().finally(() => {
    passeGlobale = null;
  });
  return passeGlobale;
}
