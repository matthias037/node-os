import "server-only";

import { randomBytes } from "node:crypto";

import { TEXTES_DU_STOCKAGE } from "@/config/rangement";
import { LiaisonInutilisable, delierCompte, jetonValide } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur, RefusDeJeton, type Renouvellement } from "@/lib/comptes-relies/erreurs";
import { estUnFournisseur, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { LIAISONS } from "@/lib/comptes-relies/liaisons";
import { driveGoogle } from "@/lib/google-drive/drive";
import { clientGraph } from "@/lib/microsoft365/graph";
import { oneDrive } from "@/lib/microsoft365/onedrive";
import {
  arreterRangement,
  contexteDuRangement,
  memoireDuRangement,
  nombreDeRanges,
  noterPasse,
  prendreLaPasse,
  rangementsARelever,
} from "@/lib/rangement/depot";
import { lecteurReel } from "@/lib/rangement/lecture";
import { fichiersAccordes, rangementOuvertA } from "@/lib/rangement/ouverture";
import {
  LectureIndisponible,
  executerRangement,
  phraseDuBilan,
  type BilanDeRangement,
  type MoyensDeRangement,
} from "@/lib/rangement/rangement";
import { DossierAbsent, SansStockage, StockagePlein, type Stockage } from "@/lib/rangement/stockage";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";

/**
 * La passe du rangement, branchée sur la vraie base, le vrai Frappe et le vrai
 * stockage (Google Drive, OneDrive). La logique est dans
 * `rangement.ts`, qui ne connaît aucun d'eux.
 */

/** Le stockage d'un fournisseur, pour un jeton. */
export const STOCKAGES: Record<FournisseurDeCompte, (jeton: string) => Stockage> = {
  google: (jeton) => driveGoogle(jeton),
  microsoft: (jeton) => oneDrive(clientGraph(jeton)),
};

/** Le nom du stockage, tel qu'on l'écrit dans une phrase — écrit une seule fois, dans `config/rangement.ts`. */
export const NOM_DU_STOCKAGE: Record<FournisseurDeCompte, string> = {
  google: TEXTES_DU_STOCKAGE.google.nom,
  microsoft: TEXTES_DU_STOCKAGE.microsoft.nom,
};

/**
 * Le nombre de documents qu'une passe s'autorise pour UNE entreprise.
 *
 * Chacun coûte une mise en page chez Frappe (une à deux secondes) et un dépôt.
 * Douze toutes les cinq minutes : une année de factures d'un artisan est rangée
 * dans l'après-midi, sans jamais occuper Frappe plus d'une demi-minute.
 */
export const BUDGET = 12;

/**
 * Le budget de la passe lancée par un CLIC (« Commencer à ranger », « Ranger
 * maintenant ») : la personne attend la réponse. Trois documents donnent la
 * preuve en quelques secondes ; le reste part avec les passes de fond, et la
 * phrase le dit (« la suite dans quelques minutes »).
 */
export const BUDGET_A_L_ECRAN = 3;

/** Ce que la personne lit quand le rangement s'est arrêté de lui-même. */
export const MOTIFS = {
  dossier: (nom: string) =>
    `Le dossier « NØDE OS » a été supprimé de votre ${nom} : le rangement s'est arrêté. Remettez-le en service pour en créer un nouveau — seuls les documents à venir y seront déposés.`,
  plein: (nom: string) => `Votre ${nom} est plein : plus rien ne peut y être déposé. Faites de la place, puis remettez le rangement en service.`,
  sansStockage: (nom: string) =>
    `Ce compte n'a pas de ${nom} où déposer (licence sans stockage, ou ${nom} jamais ouvert). Ouvrez-le une fois, ou reliez un autre compte.`,
  accord: (nom: string) =>
    `${nom} refuse à NØDE OS d'y déposer des fichiers : l'autorisation n'a pas été donnée, ou a été retirée. Reliez de nouveau votre compte.`,
  dirigeant: "La personne chez qui les documents étaient rangés n'est plus Dirigeant de cet espace : le rangement s'est arrêté. Un Dirigeant peut le remettre en service chez lui.",
} as const;

export type IssueDePasse =
  /** La passe a tourné jusqu'au bout. */
  | { issue: "faite"; bilan: BilanDeRangement }
  /** Rien à faire : rangement en pause, espace fermé, autre passe en cours. */
  | { issue: "ignoree" }
  /** La personne doit agir (relier de nouveau, faire de la place, remettre en service). Ce n'est pas une panne. */
  | { issue: "a_la_personne" }
  /** Le fournisseur, Frappe ou le réseau, momentanément. */
  | { issue: "passagere" }
  /** C'est chez NOUS que cela casse : application refusée, requête mal formée, service non activé. */
  | { issue: "defaut" };

export interface MoyensDePasse {
  stockage: (jeton: string) => Stockage;
  /** La lecture des documents de l'entreprise, par son compte de service. */
  lecteur: (tenantId: string) => Promise<Pick<MoyensDeRangement, "lister" | "pdf">>;
  /** Le renouvellement du jeton — remplacé dans les essais, qui ne joignent jamais le fournisseur. */
  renouvellement?: Renouvellement;
  maintenant: Date;
  budget: number;
}

/** Les vrais moyens. Exporté pour l'essai contre une vraie base, qui en remplace deux sur trois. */
export const moyensReels = (fournisseur: FournisseurDeCompte): MoyensDePasse => ({
  stockage: STOCKAGES[fournisseur],
  lecteur: async (tenantId) => lecteurReel(await resolveTenantTarget(tenantId)),
  maintenant: new Date(),
  budget: BUDGET,
});

/**
 * Une passe du rangement pour UNE entreprise.
 *
 * ── Une panne n'efface rien, et ne compte contre personne ───────────────────
 *
 * Le rangement ne fait que DÉPOSER : une passe interrompue laisse ce qui était
 * déposé, et la suivante reprend où elle en était. Rien ici ne retire un
 * fichier de chez la personne.
 *
 * ── Qui doit agir ───────────────────────────────────────────────────────────
 *
 * ⚠️  Les refus sont rangés par ce qu'ils obligent à faire — c'est sur
 *     `defaut` que l'ordonnanceur nous alerte, et sur `a_la_personne` que
 *     l'écran s'adresse au Dirigeant. Prendre l'un pour l'autre, c'est soit
 *     nous réveiller pour un Drive plein, soit dire à un client de « relier de
 *     nouveau » quand c'est notre réglage qui manque.
 */
export async function passeDuRangement(tenantId: string, moyens?: MoyensDePasse): Promise<IssueDePasse> {
  const r = await contexteDuRangement(tenantId);
  if (!r || !r.actif) return { issue: "ignoree" };
  const m = moyens ?? moyensReels(r.fournisseur);
  if (!(await rangementOuvertA(r.fournisseur, tenantId))) return { issue: "ignoree" };
  if (!(await prendreLaPasse(tenantId))) return { issue: "ignoree" };

  const nom = NOM_DU_STOCKAGE[r.fournisseur];
  const noter = (succes: boolean, detail: string) => noterPasse(tenantId, { succes, detail });
  const arreter = async (motif: string, oublierLeDossier = false): Promise<IssueDePasse> => {
    await arreterRangement(tenantId, motif, oublierLeDossier);
    await noter(false, motif);
    return { issue: "a_la_personne" };
  };

  try {
    // ⚠️  Vérifié à CHAQUE passe : les factures de l'entreprise ne continuent
    //     pas d'arriver chez quelqu'un qui n'en est plus le Dirigeant.
    if (!r.estDirigeant) return await arreter(MOTIFS.dirigeant);

    const { jeton, portees } = await jetonValide(tenantId, r.userId, r.fournisseur, m.maintenant, { renouvellement: m.renouvellement });
    if (!fichiersAccordes(r.fournisseur, portees)) return await arreter(MOTIFS.accord(nom));

    const bilan = await executerRangement(
      { stockage: m.stockage(jeton), memoire: memoireDuRangement(tenantId), ...(await m.lecteur(tenantId)), cle: () => randomBytes(16).toString("hex") },
      { natures: r.natures, depuis: r.depuis, curseurs: r.curseurs, racine: r.racine, lien: r.lien, dossiers: r.dossiers },
      m.budget,
    );
    if (bilan.ecartees.length > 0) {
      console.error(`[rangement] ${r.site} : lecture refusée par Frappe au compte de service — ${bilan.ecartees.join(", ")}`);
    }
    // Toutes les natures refusées : rien n'a pu être lu, ce n'est pas « rien de nouveau ».
    if (r.natures.length > 0 && bilan.ecartees.length === r.natures.length) {
      await noter(false, "NØDE OS n'a pas pu lire vos documents : nous regardons pourquoi.");
      return { issue: "defaut" };
    }
    await noter(true, phraseDuBilan(bilan, await nombreDeRanges(tenantId)));
    return { issue: "faite", bilan };
  } catch (err) {
    if (err instanceof LiaisonInutilisable) {
      await noter(false, err.message);
      return { issue: "a_la_personne" };
    }
    if (err instanceof DossierAbsent) return await arreter(MOTIFS.dossier(nom), true);
    if (err instanceof StockagePlein) return await arreter(MOTIFS.plein(nom));
    if (err instanceof SansStockage) return await arreter(MOTIFS.sansStockage(nom));
    if (err instanceof LectureIndisponible) {
      await noter(false, "Vos documents n'étaient pas joignables : un nouvel essai aura lieu dans quelques minutes.");
      return { issue: "passagere" };
    }
    if (err instanceof ErreurDeFournisseur) {
      if (err.nature === "droit") return await arreter(MOTIFS.accord(nom));
      if (err.nature === "boite") return await arreter(MOTIFS.sansStockage(nom));
      if (err.nature === "trop" || err.nature === "panne" || err.nature === "jeton") {
        // « jeton » ici : le fournisseur vient de refuser un jeton que nous
        // tenions pour valide. La liaison est-elle rompue ? On le lui demande
        // tout de suite — sinon, rien n'indique que la personne ait quoi que
        // ce soit à faire.
        const rompue = err.nature === "jeton" ? await liaisonRompue(tenantId, r, m) : null;
        if (rompue) {
          await noter(false, rompue);
          return { issue: "a_la_personne" };
        }
        await noter(false, `${nom} n'a pas répondu comme attendu : un nouvel essai aura lieu dans quelques minutes.`);
        return { issue: "passagere" };
      }
      // Requête refusée dans sa forme, service non activé pour notre
      // application, conflit ou absence inattendus : notre code ou notre réglage.
      console.error(`[rangement] ${r.site} : requête refusée par ${nom} (${err.statut} ${err.code})`);
      await noter(false, `${nom} a refusé un dépôt de NØDE OS : nous regardons pourquoi.`);
      return { issue: "defaut" };
    }
    if (err instanceof RefusDeJeton) {
      if (err.nature === "passager") {
        await noter(false, `${nom} est momentanément indisponible : un nouvel essai aura lieu dans quelques minutes.`);
        return { issue: "passagere" };
      }
      console.error(`[rangement] l'application NØDE OS est refusée par ${nom} (${err.code} ${err.numeros.join(",")})`);
      await noter(false, `La liaison de NØDE OS avec ${nom} est momentanément interrompue de notre côté : nous la rétablissons.`);
      return { issue: "defaut" };
    }
    console.error(`[rangement] ${r.site} : passe interrompue`, err instanceof Error ? err.name : err);
    await noter(false, "NØDE OS n'a pas pu ranger vos documents : un nouvel essai aura lieu dans quelques minutes.");
    return { issue: "defaut" };
  }
}

// ── Le fichier d'essai ──────────────────────────────────────────────────────

export const NOM_DE_L_ESSAI = "Essai de rangement NØDE OS.txt";
const CLE_DE_L_ESSAI = "essai-de-rangement";

export type IssueDeLEssai =
  | { issue: "depose" | "deja_la"; lien: string | null }
  /** Pas de rangement, liaison rompue, autorisation manquante : la phrase dit quoi faire. */
  | { issue: "impossible"; message: string }
  | { issue: "refuse"; message: string };

/**
 * Dépose un petit fichier d'essai dans le dossier de NØDE OS — la preuve que le
 * rangement fonctionne, sans attendre la prochaine facture.
 *
 * Il n'est déposé qu'UNE fois : un second clic le retrouve et le dit.
 */
export async function deposerUnEssai(tenantId: string, moyens?: Pick<MoyensDePasse, "stockage" | "renouvellement" | "maintenant">): Promise<IssueDeLEssai> {
  const r = await contexteDuRangement(tenantId);
  if (!r) return { issue: "impossible", message: "Le rangement n'est pas en place." };
  const nom = NOM_DU_STOCKAGE[r.fournisseur];
  const m = moyens ?? moyensReels(r.fournisseur);
  try {
    const { jeton, portees } = await jetonValide(tenantId, r.userId, r.fournisseur, m.maintenant, { renouvellement: m.renouvellement });
    if (!fichiersAccordes(r.fournisseur, portees)) return { issue: "impossible", message: MOTIFS.accord(nom) };
    const stockage = m.stockage(jeton);
    const racine = await stockage.racine(r.racine);
    const memoire = memoireDuRangement(tenantId);
    if (racine.id !== r.racine || racine.lien !== r.lien) await memoire.poserRacine(racine.id, racine.lien);
    if (await stockage.retrouver({ parent: racine.id, nom: NOM_DE_L_ESSAI, cle: CLE_DE_L_ESSAI })) return { issue: "deja_la", lien: racine.lien };
    const texte =
      "Ce fichier a été déposé par NØDE OS pour vérifier que le rangement de vos documents fonctionne.\r\n" +
      "Vous pouvez le supprimer : il ne sert à rien d'autre.\r\n";
    await stockage.deposer({ parent: racine.id, nom: NOM_DE_L_ESSAI, octets: Buffer.from(texte, "utf8"), type: "text/plain", cle: CLE_DE_L_ESSAI });
    return { issue: "depose", lien: racine.lien };
  } catch (err) {
    if (err instanceof LiaisonInutilisable) return { issue: "impossible", message: err.message };
    if (err instanceof DossierAbsent) return { issue: "refuse", message: MOTIFS.dossier(nom) };
    if (err instanceof StockagePlein) return { issue: "refuse", message: MOTIFS.plein(nom) };
    if (err instanceof SansStockage) return { issue: "refuse", message: MOTIFS.sansStockage(nom) };
    if (err instanceof ErreurDeFournisseur && err.nature === "droit") return { issue: "refuse", message: MOTIFS.accord(nom) };
    // Un jeton refusé : si la liaison est rompue, c'est CE que la personne doit lire — pas « réessayez ».
    if (err instanceof ErreurDeFournisseur && err.nature === "jeton") {
      const rompue = await liaisonRompue(tenantId, r, m);
      if (rompue) return { issue: "impossible", message: rompue };
    }
    // Le détail reste dans le journal : statut et code, jamais un texte du fournisseur.
    console.error(
      `[rangement] ${r.site} : essai de dépôt refusé`,
      err instanceof ErreurDeFournisseur ? `${err.statut} ${err.code}` : err instanceof RefusDeJeton ? err.code : err instanceof Error ? err.name : err,
    );
    const chezNous = (err instanceof ErreurDeFournisseur && err.nature === "requete") || (err instanceof RefusDeJeton && err.nature === "application");
    return {
      issue: "refuse",
      message: chezNous
        ? `${nom} a refusé le dépôt à cause d'un réglage de NØDE OS, pas du vôtre. Dites-le-nous depuis le support : c'est à nous de le régler.`
        : `${nom} n'a pas accepté le dépôt pour l'instant. Réessayez dans quelques minutes.`,
    };
  }
}

// ── Un jeton refusé ─────────────────────────────────────────────────────────

/**
 * Le stockage vient de refuser un jeton que nous tenions pour valide : la
 * liaison est-elle rompue ? Le renouveler MAINTENANT le dit.
 *
 * ── Pourquoi ne pas attendre le renouvellement suivant ─────────────────────
 *
 * Un jeton de Dropbox vaut quatre heures. Chez lui, supprimer le dossier de
 * l'application — ou retirer NØDE OS de ses applications reliées — coupe la
 * liaison sur-le-champ (`lib/dropbox/dropbox.ts`) : sans cette vérification,
 * l'écran dirait « un nouvel essai aura lieu dans quelques minutes » pendant
 * quatre heures, à quelqu'un qui doit relier de nouveau son compte.
 *
 * @returns la phrase à montrer si la liaison est rompue (elle est alors
 *          marquée telle) ; `null` si elle tient — ou si on ne peut pas encore
 *          le savoir, et la passe suivante reposera la question.
 */
async function liaisonRompue(
  tenantId: string,
  r: { userId: string; fournisseur: FournisseurDeCompte },
  m: Pick<MoyensDePasse, "renouvellement" | "maintenant">,
): Promise<string | null> {
  try {
    await jetonValide(tenantId, r.userId, r.fournisseur, m.maintenant, { renouvellement: m.renouvellement, forcer: true });
    return null;
  } catch (err) {
    return err instanceof LiaisonInutilisable ? err.message : null;
  }
}

// ── Un compte qui ne sert qu'au rangement ───────────────────────────────────

/**
 * Délie un compte relié qui ne servait QU'AU rangement (Dropbox) : nos jetons
 * sont détruits, et l'accès est révoqué chez le fournisseur.
 *
 * ── Pourquoi le rangement s'en charge ───────────────────────────────────────
 *
 * Un compte Microsoft 365 ou Google sert aussi à l'agenda : il se délie depuis
 * « Votre agenda », et retirer le rangement ne doit pas y toucher. Un compte
 * Dropbox, lui, n'apparaît sur aucun autre écran — le garder une fois le
 * rangement retiré, ce serait garder un accès que plus rien n'utilise et que
 * personne ne pourrait reprendre. Ne fait donc RIEN pour les deux premiers.
 *
 * ⚠️  Le rangement de l'entreprise part avec le compte s'il était chez lui
 *     (cascade, migration 065). Les fichiers déposés, eux, restent où ils sont.
 *
 * @returns vrai si un compte a été délié.
 */
export async function delierStockageSeul(
  tenantId: string,
  userId: string,
  fournisseur: FournisseurDeCompte,
  revoquer: ((rafraichissement: string) => Promise<boolean>) | undefined = LIAISONS[fournisseur].revoquer,
): Promise<boolean> {
  if (estUnFournisseur(fournisseur)) return false;
  const delie = await delierCompte(tenantId, userId, fournisseur);
  // Au mieux : notre copie du jeton est déjà détruite, c'est ce qui compte.
  if (revoquer && delie?.rafraichissement) await revoquer(delie.rafraichissement).catch(() => false);
  return delie !== null;
}

// ── La passe de fond ────────────────────────────────────────────────────────

export interface BilanGlobal {
  rangements: number;
  /** Documents déposés chez les fournisseurs. */
  deposes: number;
  /** Entreprises où quelqu'un doit agir : liaison rompue, dossier supprimé, stockage plein. Pas une panne. */
  aLaPersonne: number;
  passageres: number;
  /** Ce qui casse chez NOUS — c'est sur ce nombre que l'ordonnanceur alerte. */
  erreurs: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

/** Au-delà, la passe d'une entreprise est abandonnée à son sort et la suivante commence. */
const DELAI_PAR_ENTREPRISE_MS = 240_000;

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/** Le bilan de la DERNIÈRE passe : la route répond avant de travailler, un 200 ne dit rien de ce qu'elle a réussi. */
export function dernierBilanGlobal(): BilanGlobal | null {
  return dernier;
}

/** La passe de l'ordonnanceur : tous les rangements en service, l'un après l'autre. `null` si une passe tourne déjà. */
export function lancerPasseGlobale(): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const aRelever = await rangementsARelever();
    const total: BilanGlobal = { rangements: aRelever.length, deposes: 0, aLaPersonne: 0, passageres: 0, erreurs: 0, fin: "" };
    for (const tenantId of aRelever) {
      let minuterie: ReturnType<typeof setTimeout> | undefined;
      try {
        // ⚠️  Bornée : une entreprise dont la passe ne revient pas ne doit pas
        //     priver les suivantes de la leur — ni empêcher toute passe future,
        //     puisqu'une seule tourne à la fois.
        const r = await Promise.race([
          passeDuRangement(tenantId),
          new Promise<"trop_long">((resoudre) => {
            minuterie = setTimeout(() => resoudre("trop_long"), DELAI_PAR_ENTREPRISE_MS);
          }),
        ]);
        if (r === "trop_long") {
          total.erreurs++;
          console.error(`[rangement] entreprise ${tenantId} : passe abandonnée après ${DELAI_PAR_ENTREPRISE_MS / 1000} s`);
        } else if (r.issue === "faite") total.deposes += r.bilan.ranges + r.bilan.retrouves;
        else if (r.issue === "a_la_personne") total.aLaPersonne++;
        else if (r.issue === "passagere") total.passageres++;
        else if (r.issue === "defaut") total.erreurs++;
      } catch (err) {
        // Une entreprise en défaut ne doit pas priver les suivantes de leur rangement.
        total.erreurs++;
        console.error(`[rangement] entreprise ${tenantId} : passe interrompue`, err instanceof Error ? err.name : err);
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
