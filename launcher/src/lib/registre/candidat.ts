import { lireDirigeants, type Dirigeant } from "@/lib/registre/dirigeants";
import { ficheDe, type FicheDEntreprise } from "@/lib/registre/fiche";
import { CANDIDATS_MAX } from "@/lib/registre/termes";

// Les bornes d'une recherche vivent dans `termes.ts`, pour les écrans ; on les rend d'ici aussi, pour le serveur.
export { CANDIDATS_MAX, TERMES_MIN, termesPropres } from "@/lib/registre/termes";

/**
 * Une entreprise que le registre propose pour « Compléter » une fiche du CRM :
 * sa fiche (`fiche.ts`), et ce que le CRM sait ranger en plus — une rue, un
 * choix d'effectif, un chiffre d'affaires, des dirigeants.
 *
 * ── Trois lectures qui ne vont pas de soi (relevées le 12/10/2026) ──────────
 *
 * ⚠️  UN CHIFFRE D'AFFAIRES DE « 0 » N'EST PAS ZÉRO EURO. Sur 9 entreprises qui
 *     publient leurs comptes, 3 portaient `ca: 0` à côté d'un résultat net de
 *     77 674 € ou de 220 371 € : leur compte de résultat n'est pas public, et
 *     le registre écrit zéro. On ne retient qu'un chiffre POSITIF.
 *
 * ⚠️  LA RUE N'EST PAS L'ADRESSE. `siege.adresse` porte le complément
 *     (« ZONE ARTISANALE »), le code postal et la commune. Le champ « Adresse »
 *     d'une piste attend « le numéro et la rue » — c'est aussi ce qui la place
 *     le mieux sur la carte. On la compose depuis ses parties.
 *
 * ⚠️  « NN » N'EST PAS UNE TRANCHE. C'est « unité non employeuse, ou présumée
 *     telle faute de déclaration » : la fiche le tait (`fiche.ts`), ici on dit
 *     « sans salarié déclaré » — les mots du registre, pas « zéro salarié ».
 *
 * ⚠️  PUR : partagé par le serveur et les essais. Les écrans n'en prennent que
 *     le TYPE (`import type`) : ce module tire les nomenclatures (60 Ko).
 */

export interface Candidat extends FicheDEntreprise {
  /** Le numéro et la rue du siège (« 3 RUE DE L'EGLISE ») ; vide quand le registre ne les donne pas. */
  rue: string;
  /** Le choix « Effectif » du CRM où tombe la tranche du registre (« 11-50 ») ; vide quand aucun ne convient. */
  taille: string;
  /** Le registre la dit sans salarié déclaré. */
  sansSalarie: boolean;
  /** Le dernier chiffre d'affaires publié, en euros ; `null` quand ses comptes ne le disent pas. */
  chiffre: { annee: string; montant: number } | null;
  dirigeants: Dirigeant[];
}

/**
 * La tranche du registre → le choix « Effectif » du CRM (`config/crm.ts`, six cases).
 *
 * Deux tranches chevauchent une borne d'une unité : « 10 à 19 » est rangée en
 * « 11 à 50 » (neuf de ses dix valeurs y sont), « 200 à 249 » en « 201 à 500 »,
 * « 500 à 999 » en « 501 à 1 000 ». La note déposée sur la fiche garde, elle,
 * les mots exacts du registre. « 0 salarié » n'a pas de case : rien n'est écrit.
 */
const TAILLE_PAR_TRANCHE: Record<string, string> = {
  "01": "1-10",
  "02": "1-10",
  "03": "1-10",
  "11": "11-50",
  "12": "11-50",
  "21": "51-200",
  "22": "51-200",
  "31": "201-500",
  "32": "201-500",
  "41": "501-1000",
  "42": "1000+",
  "51": "1000+",
  "52": "1000+",
  "53": "1000+",
};

const texte = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "");

function rueDuSiege(siege: Record<string, unknown>, fiche: FicheDEntreprise): string {
  // Une adresse dont la diffusion est refusée n'a pas de rue non plus.
  if (!fiche.adresse) return "";
  const voie = texte(siege.libelle_voie);
  // « 59-61 RUE LA FAYETTE » : un siège sur plusieurs numéros garde les deux, comme le registre l'écrit.
  const numero = [texte(siege.numero_voie), texte(siege.dernier_numero_voie)].filter(Boolean).join("-");
  if (voie) return [numero, texte(siege.indice_repetition), texte(siege.type_voie), voie].filter(Boolean).join(" ");
  // Sans voie (un lieu-dit écrit en complément) : l'adresse entière, moins sa commune.
  const commune = ` ${fiche.codePostal} ${fiche.ville}`;
  return fiche.codePostal && fiche.ville && fiche.adresse.endsWith(commune) ? fiche.adresse.slice(0, -commune.length).trim() : "";
}

function dernierChiffre(finances: unknown): Candidat["chiffre"] {
  if (typeof finances !== "object" || finances === null) return null;
  let dernier: Candidat["chiffre"] = null;
  for (const [annee, comptes] of Object.entries(finances)) {
    if (!/^\d{4}$/.test(annee) || typeof comptes !== "object" || comptes === null) continue;
    const ca = (comptes as Record<string, unknown>).ca;
    if (typeof ca !== "number" || !Number.isFinite(ca) || ca <= 0) continue;
    if (!dernier || annee > dernier.annee) dernier = { annee, montant: Math.round(ca) };
  }
  return dernier;
}

/** Un résultat du registre → le candidat, ou `null` s'il n'a pas de SIREN lisible. */
export function lireCandidat(resultat: unknown): Candidat | null {
  const fiche = ficheDe(resultat);
  if (!fiche) return null;
  const r = resultat as Record<string, unknown>;
  const siege = (typeof r.siege === "object" && r.siege !== null ? r.siege : {}) as Record<string, unknown>;
  const tranche = texte(r.tranche_effectif_salarie);
  return {
    ...fiche,
    rue: rueDuSiege(siege, fiche),
    taille: TAILLE_PAR_TRANCHE[tranche] ?? "",
    sansSalarie: tranche === "NN",
    chiffre: dernierChiffre(r.finances),
    dirigeants: lireDirigeants(resultat),
  };
}

/**
 * Les résultats d'une recherche → cinq candidats au plus : celles qui sont en
 * activité d'abord, dans l'ordre du registre. Une entreprise cessée porte
 * souvent le nom de celle qui lui a succédé ; on démarche la seconde.
 */
export function lireCandidats(resultats: unknown): Candidat[] {
  if (!Array.isArray(resultats)) return [];
  const candidats: Candidat[] = [];
  for (const resultat of resultats) {
    const candidat = lireCandidat(resultat);
    // Le registre peut rendre deux fois la même entreprise (un établissement par ligne) : une fois suffit.
    if (candidat && !candidats.some((c) => c.siren === candidat.siren)) candidats.push(candidat);
    if (candidats.length === CANDIDATS_MAX) break;
  }
  // Un tri stable : à état égal, l'ordre du registre.
  return candidats.sort((a, b) => Number(a.cessee) - Number(b.cessee));
}
