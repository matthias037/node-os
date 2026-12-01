import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import type { Annonce } from "@/lib/marches/annonce";
import { annonceEntiere, annoncesNommeesSuivies, annoncesSuivies } from "@/lib/marches/boamp";
import { ceQuiEstDit, preparerPourLEspace, type AtelierDeLAssistant, type BilanDeLAssistant, type DitParLAssistant } from "@/lib/marches/assistant/passe";
import type { MetierDeLEntreprise } from "@/lib/marches/fiche";
import { ecrireLaFiche, jugerLesMarches } from "@/lib/marches/fiche-ia";
import { fichesDemandeesAujourdHui, garderLaFiche, garderLesPertinences, lireLeMetier, lireLesFiches, lireLesPertinences } from "@/lib/marches/fiches-depot";
import { tableauOuvertA } from "@/lib/marches/ouverture";
import { profilExploitable, type ProfilMarches } from "@/lib/marches/profil";
import { descripteurConnu, libelleDuDescripteur } from "@/lib/marches/referentiel";
import { lireProfil, lireSuivis } from "@/lib/marches/suivis";

/**
 * L'assistant des marchés, branché sur la vraie base, le vrai BOAMP et le vrai
 * modèle. La logique est dans `passe.ts`, qui ne connaît aucun des trois.
 *
 * ── Deux déclencheurs ───────────────────────────────────────────────────────
 *
 *   • l'ordonnanceur, toutes les quinze minutes : les entreprises à qui le
 *     tableau de bord est ouvert, qui ont RÉGLÉ leur tri et qui regardent leurs
 *     marchés. Les fiches sont alors prêtes avant que quelqu'un n'ouvre la page ;
 *   • la liste elle-même, quand il lui manque une fiche ou un avis : la passe
 *     de cette entreprise part après la réponse. C'est le seul chemin pour un
 *     tri DÉDUIT (du SIREN, du nom) — la déduction lit ERPNext avec la session
 *     de la personne, ce qu'une tâche de fond ne peut pas faire.
 *
 * ── Ce que cela coûte, et qui le paie ───────────────────────────────────────
 *
 * Mesuré sur le vrai modèle le 13/10/2026 : 0,015 centime la fiche, 0,003
 * centime l'avis. Aucun crédit n'est débité à l'entreprise ; la dépense est la
 * nôtre, imputée à l'entreprise pour laquelle on écrit (elle se lit dans la
 * marge). Deux bornes : `FICHES_PAR_PASSE`, et un plafond par JOUR pour tout le
 * parc (`MARCHES_FICHES_PAR_JOUR`, 300 par défaut — quatre à cinq centimes).
 *
 * ⚠️  Ce plafond réglé à ZÉRO arrête l'assistant : ni fiche, ni avis, et
 *     l'écran n'attend plus rien. Ce qui est déjà écrit reste lisible. Atteint
 *     dans la journée, il fait attendre les fiches au lendemain — et le bilan
 *     le dit (`plafondAtteint`), pour que l'ordonnanceur alerte : un plafond
 *     qui se tait ferait passer un réglage trop bas pour une panne.
 */

/** Une passe n'écrit pas plus de quarante fiches pour une entreprise : le reste attend la suivante. */
export const FICHES_PAR_PASSE = 40;
const PLAFOND_PAR_DEFAUT = 300;
/** Le plafond du jour, pour tout le parc : lu dans l'environnement, borné, jamais négatif. */
export function plafondDuJour(brut: string | undefined = process.env.MARCHES_FICHES_PAR_JOUR): number {
  const n = Number((brut ?? "").trim());
  return (brut ?? "").trim() !== "" && Number.isInteger(n) && n >= 0 ? Math.min(n, 5_000) : PLAFOND_PAR_DEFAUT;
}

export function atelierDe(tenantId: string): AtelierDeLAssistant {
  return {
    lireLAvis: annonceEntiere,
    fichesGardees: lireLesFiches,
    ecrireLaFiche: (avis) => ecrireLaFiche({ ...avis, tenantId }),
    garderLaFiche,
    pertinencesGardees: (ids) => lireLesPertinences(tenantId, ids),
    juger: (metier, marches) => jugerLesMarches({ metier, marches, tenantId }),
    garderLesPertinences: (empreinte, avis) => garderLesPertinences(tenantId, empreinte, avis),
  };
}

/**
 * Le métier d'une entreprise tel que l'assistant le lit : sa phrase, et les
 * métiers de son tri en clair. Un code que le référentiel ne connaît pas n'a
 * pas de nom : il ne part pas au modèle sous celui de « Descripteur 123 ».
 */
export async function metierDe(tenantId: string, profil: ProfilMarches): Promise<MetierDeLEntreprise> {
  return { phrase: await lireLeMetier(tenantId), metiers: profil.descripteurs.filter(descripteurConnu).map(libelleDuDescripteur) };
}

export interface LectureDeLAssistant {
  parAvis: Map<string, DitParLAssistant>;
  /** Combien de fiches ou d'avis restent à écrire pour ces marchés. */
  manquants: number;
  /** La phrase du métier, telle que le Dirigeant l'a écrite ; vide sinon. */
  metier: string;
}

/**
 * Ce que l'assistant a déjà écrit pour ces marchés et cette entreprise : trois
 * lectures en base, aucun appel au modèle. `null` là où le tableau de bord
 * n'est pas ouvert — ou si la base ne répond pas : la liste s'affiche alors
 * sans l'assistant, elle ne tombe pas.
 */
export async function lireLAssistant(tenantId: string, profil: ProfilMarches, ids: readonly string[]): Promise<LectureDeLAssistant | null> {
  if (!tableauOuvertA(tenantId)) return null;
  try {
    const [fiches, pertinences, metier] = await Promise.all([lireLesFiches(ids), lireLesPertinences(tenantId, ids), metierDe(tenantId, profil)]);
    const dit = ceQuiEstDit(ids, fiches, pertinences, metier);
    // L'assistant arrêté (plafond à zéro) : rien ne viendra, l'écran n'a rien à attendre.
    return { ...dit, manquants: plafondDuJour() === 0 ? 0 : dit.manquants, metier: metier.phrase };
  } catch (err) {
    console.error(`[marches-assistant] entreprise ${tenantId} — ce que l'assistant a écrit est illisible`, err instanceof Error ? err.message : err);
    return null;
  }
}

export interface BilanDUnEspace extends BilanDeLAssistant {
  /** Des fiches attendent parce que le plafond du JOUR est atteint — et non parce que la passe en avait écrit assez. */
  plafondAtteint: boolean;
}

const enCours = new Map<string, Promise<BilanDUnEspace | null>>();

/**
 * La passe d'UNE entreprise, sur ces marchés. Une seule à la fois par
 * entreprise : un second appel pendant qu'elle tourne rend la même promesse.
 * `null` : le tableau de bord ne lui est pas ouvert, ou l'assistant est arrêté
 * (plafond du jour à zéro).
 */
export function preparerLEspace(tenantId: string, profil: ProfilMarches, annonces: readonly Annonce[]): Promise<BilanDUnEspace | null> {
  const deja = enCours.get(tenantId);
  if (deja) return deja;
  const passe = (async (): Promise<BilanDUnEspace | null> => {
    if (!tableauOuvertA(tenantId) || annonces.length === 0) return null;
    const plafond = plafondDuJour();
    if (plafond === 0) return null;
    const reste = Math.max(0, plafond - (await fichesDemandeesAujourdHui()));
    const bilan = await preparerPourLEspace({ annonces, metier: await metierDe(tenantId, profil), budget: Math.min(FICHES_PAR_PASSE, reste), atelier: atelierDe(tenantId) });
    if (bilan.ecrites + bilan.refusees + bilan.juges + bilan.sansAvis + bilan.erreurs > 0) {
      console.log(`[marches-assistant] entreprise ${tenantId} : ${bilan.ecrites} fiche(s) écrite(s), ${bilan.refusees} refusée(s), ${bilan.enAttente} en attente, ${bilan.juges} avis rendu(s), ${bilan.sansAvis} sans avis, ${bilan.erreurs} erreur(s)`);
    }
    return { ...bilan, plafondAtteint: bilan.enAttente > 0 && reste < FICHES_PAR_PASSE };
  })().finally(() => {
    enCours.delete(tenantId);
  });
  enCours.set(tenantId, passe);
  return passe;
}

/** Entre deux passes lancées par l'écran, pour une même entreprise : une personne qui navigue ne relance pas le modèle à chaque page. */
const REPIT_MS = 45_000;
const finies = new Map<string, number>();

/**
 * La passe qu'une ROUTE lance quand il lui manque une fiche ou un avis : la
 * même, mais pas plus d'une fois toutes les quarante-cinq secondes par
 * entreprise. Sans cela, un avis que le modèle ne sait pas juger ferait repartir
 * une demande à chaque ouverture de page.
 */
export async function preparerSiBesoin(tenantId: string, profil: ProfilMarches, annonces: readonly Annonce[], maintenant: number = Date.now()): Promise<BilanDUnEspace | null> {
  if (maintenant - (finies.get(tenantId) ?? 0) < REPIT_MS && !enCours.has(tenantId)) return null;
  try {
    return await preparerLEspace(tenantId, profil, annonces);
  } finally {
    finies.set(tenantId, Date.now());
  }
}

/** Les marchés qu'une entreprise a sous les yeux : sa liste (les avis ouverts de son tri) et ceux qu'elle suit. */
async function marchesDe(tenantId: string, profil: ProfilMarches, maintenant: Date): Promise<Annonce[]> {
  const suivis = [...(await lireSuivis(tenantId)).entries()].filter(([, s]) => s.etat === "suivie").map(([id]) => id);
  const [liste, nommes] = await Promise.all([annoncesSuivies(profil, maintenant), suivis.length > 0 ? annoncesNommeesSuivies(suivis) : Promise.resolve({ annonces: [] as Annonce[] })]);
  return [...liste.annonces, ...nommes.annonces];
}

/** Trente jours sans ouvrir la liste : plus personne n'attend ces fiches. */
const JOURS_D_ACTIVITE = 30;

/** Les entreprises qui regardent leurs marchés (une visite récente, ou un marché suivi). Des identifiants, rien d'autre. */
export async function espacesActifs(): Promise<string[]> {
  const { rows } = await withAdminRead((tx) =>
    tx.query<{ tenant_id: string }>(
      `SELECT DISTINCT tenant_id FROM marches_vus WHERE vu_le > now() - interval '${JOURS_D_ACTIVITE} days'
       UNION
       SELECT DISTINCT tenant_id FROM marches_suivis WHERE etat = 'suivie'`,
    ),
  );
  return rows.map((r) => r.tenant_id);
}

export interface BilanGlobal extends BilanDUnEspace {
  espaces: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/** Le bilan de la DERNIÈRE passe — ce sur quoi l'ordonnanceur alerte : la route répond avant de travailler. */
export function dernierBilanDeLAssistant(): BilanGlobal | null {
  return dernier;
}

/**
 * La passe de l'ordonnanceur : les entreprises à qui le tableau de bord est
 * ouvert, actives, et dont le tri est RÉGLÉ. `null` si une passe tourne déjà.
 */
export function lancerLAssistant(maintenant: Date = new Date()): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const espaces = (await espacesActifs()).filter(tableauOuvertA);
    const total: BilanGlobal = { espaces: 0, ecrites: 0, refusees: 0, enAttente: 0, juges: 0, sansAvis: 0, erreurs: 0, plafondAtteint: false, fin: "" };
    for (const tenantId of espaces) {
      try {
        const profil = await lireProfil(tenantId);
        // Un tri déduit ne se recalcule pas ici : c'est la liste, ouverte par une personne, qui lance sa passe.
        if (!profil || !profilExploitable(profil)) continue;
        total.espaces += 1;
        const b = await preparerLEspace(tenantId, profil, await marchesDe(tenantId, profil, maintenant));
        if (!b) continue;
        total.ecrites += b.ecrites;
        total.refusees += b.refusees;
        total.enAttente += b.enAttente;
        total.juges += b.juges;
        total.sansAvis += b.sansAvis;
        total.erreurs += b.erreurs;
        total.plafondAtteint ||= b.plafondAtteint;
      } catch (err) {
        // Une entreprise en défaut (BOAMP muet à ce moment-là, base) ne prive pas les suivantes.
        total.erreurs += 1;
        console.error(`[marches-assistant] entreprise ${tenantId} : passe interrompue`, err instanceof Error ? err.message : err);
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
