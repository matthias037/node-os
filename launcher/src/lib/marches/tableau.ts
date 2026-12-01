import type { ResultatDeMarche } from "@/lib/marches/attribution";
import type { CritereDuDossier, Dossier } from "@/lib/marches/dossier";
import { cleDeLaRelance } from "@/lib/marches/etapes";

/**
 * Le TABLEAU DE BORD d'un marché : ce que l'on comprend d'un coup d'œil.
 *
 * Demandé par le propriétaire le 13/10/2026 : « quand je clique sur un projet,
 * ça serait bien de faire un vrai dashboard de suivi avec les infos ext ». La
 * page d'un marché était une suite de volets à déplier : on n'y voyait ni où
 * l'on en était de sa réponse, ni à qui l'on avait affaire.
 *
 * Trois lectures, toutes faites de ce que l'on a DÉJÀ sous la main :
 *
 *   • l'AVANCEMENT de la réponse — les étapes posées par « Suivre », cochées ou
 *     non dans les relances de l'affaire ;
 *   • la SYNTHÈSE DE L'ACHETEUR — sur ses derniers marchés attribués : combien
 *     d'offres il reçoit d'habitude, et, parmi ceux du MÊME MÉTIER, le marché le
 *     plus VOISIN de celui-ci quand son prix est connu (à qui, combien, contre
 *     combien d'offres) ;
 *   • le JUGEMENT en une tuile — le critère qui pèse le plus, puis les suivants.
 *
 * ⚠️  RIEN N'EST ESTIMÉ. Un avis ne dit pas toujours son montant (5 sur 14 dans
 *     la liste du propriétaire ce jour-là) : la tuile dit alors « Non écrit », et
 *     montre à côté le prix d'un marché voisin du même acheteur — un fait publié,
 *     pas une prévision. Le mot « voisin » est pesé : l'écran donne son objet,
 *     pour que chacun juge de la ressemblance.
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

/* ───────────────────────────── L'avancement ───────────────────────────── */

/** Une relance telle que Frappe la rend (`CRM Task`) : on y lit `title`, `status` et `due_date`, rien d'autre. */
export type RelanceLue = Readonly<Record<string, unknown>>;

export interface Avancement {
  /** Les étapes de la réponse faites, et leur nombre — les relances que l'équipe a écrites elle-même ne comptent pas. */
  faites: number;
  total: number;
  /** La première étape encore à faire, dans l'ordre des dates. `null` : tout est fait, ou rien n'est posé. */
  prochaine: { titre: string; jour: string; enRetard: boolean } | null;
}

const FAITE = "Done";
const ANNULEE = "Canceled";
const jourDe = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

/**
 * Où en est la réponse. `aujourdHui` : le jour de Paris, « AAAA-MM-JJ ».
 *
 * ⚠️  Une étape ANNULÉE n'est ni faite ni à faire : elle sort du compte (une
 *     visite qui n'a pas lieu ne laisse pas la barre à 7 sur 8 pour toujours).
 */
export function avancement(relances: readonly RelanceLue[], aujourdHui: string): Avancement {
  const etapes = relances.filter((r) => cleDeLaRelance(r.title) !== null && String(r.status ?? "") !== ANNULEE);
  const aFaire = etapes
    .filter((r) => String(r.status ?? "") !== FAITE)
    .map((r) => ({ titre: String(r.title).split(" — ")[0].trim(), jour: jourDe(r.due_date) }))
    // Sans date, une étape passe après celles qui en ont une : on ne sait pas quand elle tombe.
    .sort((a, b) => (a.jour === b.jour ? 0 : a.jour === "" ? 1 : b.jour === "" ? -1 : a.jour < b.jour ? -1 : 1));
  const prochaine = aFaire[0] ?? null;
  return {
    faites: etapes.length - aFaire.length,
    total: etapes.length,
    prochaine: prochaine ? { ...prochaine, enRetard: prochaine.jour !== "" && prochaine.jour < aujourdHui } : null,
  };
}

/* ─────────────────────────── Le jugement des offres ─────────────────────────── */

export interface Tuile {
  /** Ce qui s'écrit en grand ; vide quand il n'y a rien à dire — l'écran écrit alors « Non écrit », jamais un nombre. */
  valeur: string;
  precision: string;
}

const RIEN: Tuile = { valeur: "", precision: "" };

const enNombre = (texte: string): number => {
  const m = /(\d+(?:[.,]\d+)?)/.exec(texte);
  return m ? Number(m[1].replace(",", ".")) : Number.NaN;
};
const nombreEnFrancais = (n: number): string => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(n);

// Les critères que tout acheteur écrit à sa façon, ramenés à un mot : « Performances en matière de protection de
// l'environnement » ne tient pas dans une tuile, et « Prix des prestations » est « Prix ». Le prix, la technique et
// les délais ne se reconnaissent qu'en TÊTE du nom : « Service après-vente et assistance technique » n'est pas la
// valeur technique.
const FAMILLES: [RegExp, string][] = [
  [/^(?:prix|montant)\b|(?:offre|valeur) financi[èe]re/i, "Prix"],
  [/^(?:(?:valeur|qualit[ée]|m[ée]moire)\s+)?techniques?\b/i, "Valeur technique"],
  [/environnement|d[ée]veloppement durable/i, "Environnement"],
  [/insertion/i, "Insertion"],
  [/^d[ée]lais?\b/i, "Délais"],
];

/** La place d'un nom dans une tuile ; au-delà il est coupé à un mot, et le dit (« … »). */
const LARGEUR_D_UN_NOM = 32;

/**
 * Le nom d'un critère, assez court pour une tuile : « Valeur technique de
 * l'offre appréciée au regard du mémoire… » → « Valeur technique », « Critère
 * du prix des prestations » → « Prix ».
 */
/** Sans l'étiquette qui précède parfois le nom : « Critère n° 1 : Valeur technique », « 2 - Prix », « Critères : environnementaux ». */
const sansEtiquette = (nom: string): string =>
  nom
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(?:sous-)?crit[èe]res?\s*(?:n[°o]\s*)?\d*\s*[:.)\-–]\s*/i, "")
    .replace(/^\d+\s*[:.)\-–]\s*/, "");

export function nomCourtDuCritere(nom: string): string {
  // « Le critère du prix… », « La valeur technique… » : ni l'article ni le mot « critère » ne disent lequel.
  const n = sansEtiquette(nom)
    .replace(/^(?:l[ea]s?\s+|l['’]\s*)/i, "")
    .replace(/^crit[èe]res?\s+(?:(?:du|des|de la|de l['’]|de|d['’])\s*)?/i, "")
    // « Performances en matière de valorisation des déchets » : c'est la suite qui dit de quoi il s'agit.
    .replace(/^performances?\s+en\s+mati[èe]re\s+(?:de la\s+|de l['’]\s*|des\s+|du\s+|de\s+|d['’]\s*)/i, "");
  const famille = FAMILLES.find(([forme]) => forme.test(n));
  if (famille) return famille[1];
  // Ce qui suit deux-points, une parenthèse ou un tiret n'est plus le nom, si court soit-il (« RSE : sur la base… »).
  const nu = n.split(/\s*[:(–]|\s-\s/)[0].trim() || n;
  // Ce qui suit une préposition non plus — sauf à ne laisser que trois lettres (« Tri des déchets » reste entier).
  const coupe = nu.split(/\s(?:de l[' ’a]|du |des |d['’e ]|appr[ée]ci|au regard)/i)[0].trim();
  const garde = coupe.length >= 4 ? coupe : nu;
  const court =
    garde.length <= LARGEUR_D_UN_NOM
      ? garde
      : `${garde
          .slice(0, LARGEUR_D_UN_NOM)
          .replace(/\s+\S*$/, "")
          // Un nom coupé ne finit pas sur un mot de liaison (« Service après-vente et… »).
          .replace(/(?:\s+(?:et|ou|de|du|des|la|le|les|en|à|au|aux|pour|sur))+$/i, "")}…`;
  return court.charAt(0).toUpperCase() + court.slice(1);
}

// « Valeur technique : 40% », « 1 - Prix 50 % », « - Qualité : 30 points » : l'unité est écrite.
const NOM_PUIS_POIDS = /^(?:\d+\s*[-.)]\s*|[-–•*]\s*)?(\D.*?)\s*(?:[:=]|\s[-–])?\s*(\d{1,3}(?:[.,]\d+)?)\s*(?:%|points?|pts?)\s*\.?$/i;
// « Prix - 40 », « Méthodologie : 15 » : un nombre nu ne se lit que derrière un séparateur.
const NOM_PUIS_NOMBRE = /^(?:\d+\s*[-.)]\s*|[-–•*]\s*)?(\D.*?)\s*(?:[:=]|\s[-–])\s*(\d{1,3}(?:[.,]\d+)?)\s*\.?$/;
// « 60 % : prix », plus rare.
const POIDS_PUIS_NOM = /^(?:[-–•*]\s*)?(\d{1,3}(?:[.,]\d+)?)\s*%\s*[:\-–]?\s*(\D.+?)\s*\.?$/;
// « Les offres sont notées sur 100 » : ce qui précède le nombre n'est pas un nom de critère.
const FINIT_SUR_UNE_LIAISON = /(?:^|\s)(?:sur|à|a|de|sous|pour|par)$/i;

/**
 * Les critères qu'un avis NATIONAL écrit en toutes lettres, quand ils se lisent
 * SÛREMENT — sinon rien.
 *
 * Relevé le 13/10/2026 sur 300 avis nationaux ouverts : 190 écrivent quelque
 * chose, dont 90 un simple renvoi (« énoncé dans le Rc ») et 57 des
 * pourcentages — presque toujours un critère par ligne (« Valeur technique :
 * 40% »), parfois sur une seule ligne séparés par des virgules. Une douzaine
 * notent sur 100 points, ou écrivent le poids sans unité (« Prix - 40 »).
 *
 * ⚠️  TOUT OU RIEN : chaque morceau doit être un nom et son poids, et les poids
 *     doivent faire 100. Une phrase qui emboîte des sous-critères (« Valeur
 *     technique : 60 % (20 % capacités, 20 % organisation…) ») ne passe pas : la
 *     tuile renvoie alors au détail, plutôt que d'annoncer 20 % pour un critère
 *     qui en pèse 60. C'est aussi ce total qui permet de lire des points ou un
 *     nombre nu comme des pourcentages : sur 100, ils en sont.
 *
 * ⚠️  Un texte qui parle de LOTS n'est pas lu : les poids y changent d'un lot à
 *     l'autre, et l'on ne saurait pas duquel on parle.
 */
export function criteresEcrits(texte: string): CritereDuDossier[] {
  if (/\blots?\b/i.test(texte)) return [];
  const morceaux = texte
    .split(/\n+/)
    .map((l) => l.trim())
    // Une ligne d'annonce (« … pondérés de la manière suivante : ») n'est pas un critère.
    .filter((l) => l && !(l.endsWith(":") && !/\d/.test(l)))
    // Plusieurs poids sur une ligne : ils sont séparés par des virgules, des points-virgules, des barres ou des tirets.
    // (La virgule d'un nombre — « 62,5 % » — n'en sépare pas.)
    .flatMap((l) => ((l.match(/%/g) ?? []).length > 1 ? l.split(/\s*(?:;|,(?!\d)|\/)\s*|\s+[-–]\s+/) : [l]))
    .map((m) => m.trim())
    .filter(Boolean);
  const lus: { nom: string; n: number }[] = [];
  for (const morceau of morceaux) {
    const direct = NOM_PUIS_POIDS.exec(morceau) ?? NOM_PUIS_NOMBRE.exec(morceau);
    const inverse = direct ? null : POIDS_PUIS_NOM.exec(morceau);
    const nom = (direct ? direct[1] : inverse ? inverse[2] : "").trim();
    const n = enNombre(direct ? direct[2] : inverse ? inverse[1] : "");
    if (!/\p{L}{3}/u.test(nom) || FINIT_SUR_UNE_LIAISON.test(nom) || Number.isNaN(n)) return [];
    lus.push({ nom, n });
  }
  const total = lus.reduce((s, c) => s + c.n, 0);
  if (lus.length === 0 || Math.abs(total - 100) > 0.5) return [];
  return lus.map((c) => ({ nom: c.nom, poids: `${nombreEnFrancais(c.n)} %`, detail: "" }));
}

// Un renvoi : « énoncé dans le Rc », « critères énoncés dans les documents de la consultation », « voir l'article 6.5 »,
// la case du formulaire adapté. Un texte qui porte des chiffres sans commencer par « voir » n'en est pas un : il pèse.
const renvoieAuReglement = (texte: string): boolean => {
  const x = texte.trim();
  if (/^(?:voir|se r[ée]f[ée]rer|cf\b)/i.test(x) || /^pond[ée]rations?\.?$/i.test(x)) return true;
  return !/\d/.test(x) && /r[èe]glement|\bR\.?C\b|documents? (?:de (?:la )?consultation|du march[ée])|cahier des charges/i.test(x);
};

/** Au-delà, un « nom » de critère est une phrase : elle se lit dans le volet, pas dans une tuile. */
const LONGUEUR_D_UN_NOM = 60;

/** Des critères écrits qu'on ne sait pas ramener à des poids : la tuile envoie les lire, elle n'invente rien. */
const A_LIRE: Tuile = { valeur: "À lire", precision: "Écrit en toutes lettres, plus bas" };

// Le genre qu'un avis européen donne à son critère, en un mot de tuile.
const GENRES: Record<string, string> = { prix: "Prix", "coût": "Coût", "qualité": "Qualité" };

/**
 * Le nom à écrire dans la tuile.
 *
 * ⚠️  Un acheteur écrit parfois la DÉFINITION de son critère à la place de son
 *     nom, ou derrière lui (relevé le 13/10/2026 : « Définition et appréciation
 *     du critère : Ce critère est noté selon la formule… », pour le prix). Ce
 *     qui précède « Définition » est le nom, s'il en reste un ; sinon l'avis
 *     européen dit le GENRE du critère — prix, qualité, coût — et c'est lui
 *     qu'on écrit. Une phrase coupée (« Définition et ») ne nommait rien.
 */
function nomDuCritere(c: CritereDuDossier): string {
  const genre = GENRES[(c.type ?? "").toLowerCase()];
  // Le nom, s'il y en a un : ce qui précède « Définition », deux-points, une parenthèse ou un tiret.
  const tete = sansEtiquette(c.nom)
    .split(/\s*\bD[ée]finition\b/i)[0]
    .split(/\s*[:(–]|\s-\s/)[0]
    .trim();
  // Un nom court reste un nom (« RSE », « Prix ») : seuls une phrase, un renvoi (« Cf règlement ») ou rien cèdent la
  // place au genre — et, sans genre, au nom tel qu'il est écrit.
  if (tete.length >= 2 && tete.length <= LONGUEUR_D_UN_NOM && !renvoieAuReglement(tete)) return nomCourtDuCritere(tete);
  return genre ?? nomCourtDuCritere(c.nom);
}

interface Pese {
  nom: string;
  n: number;
  /** « % », « points » — ou rien quand l'avis pèse autrement (un prix fixe) : son écriture est alors rendue telle quelle. */
  unite: "%" | "points" | "";
  brut: string;
}

const peser = (c: CritereDuDossier): Pese => ({ nom: nomDuCritere(c), n: enNombre(c.poids), unite: c.poids.includes("%") ? "%" : /point/i.test(c.poids) ? "points" : "", brut: c.poids.trim() });
const poidsEnClair = (c: Pese): string => (c.unite === "%" ? `${nombreEnFrancais(c.n)} %` : c.unite === "points" ? `${nombreEnFrancais(c.n)} point${c.n > 1 ? "s" : ""}` : c.brut);

/**
 * Les critères en une tuile : le poids de celui qui pèse le plus en grand
 * (« 57 % »), puis son nom et les deux suivants (« Valeur technique, puis Coût
 * global 30 %, Délais 10 % »).
 *
 * ⚠️  Le poids des suivants s'écrit APRÈS leur nom : « Prix · 40 % Valeur
 *     technique » se lisait « Prix : 40 % ».
 *
 * ⚠️  Deux critères du même nom court s'ADDITIONNENT : un acheteur qui détaille
 *     « Valeur technique – planning : 10 % », « Valeur technique – méthode :
 *     30 % » juge la valeur technique à 40 %, pas à 10.
 *
 * Des critères sans poids : « Non pondéré », et leurs noms dans l'ordre de
 * l'avis. Une phrase qu'on ne sait pas lire : « À lire ». Aucun critère, ou un
 * simple renvoi : vide — l'écran renvoie au règlement.
 */
export function jugementEnTuile(criteres: readonly CritereDuDossier[]): Tuile {
  // Un avis national les écrit en une phrase : on y lit les poids quand ils s'y lisent sûrement.
  const ecrits = criteres.length === 1 && !criteres[0].poids ? criteresEcrits(criteres[0].nom) : [];
  const peses: Pese[] = [];
  for (const c of (ecrits.length > 0 ? ecrits : criteres).map(peser)) {
    if (!c.nom || Number.isNaN(c.n)) continue;
    const meme = c.unite ? peses.find((p) => p.nom.toLowerCase() === c.nom.toLowerCase() && p.unite === c.unite) : undefined;
    if (meme) meme.n += c.n;
    else peses.push(c);
  }
  if (peses.length > 0) {
    // Du plus lourd au plus léger ; à poids égal, l'ordre de l'avis.
    const [premier, ...suivants] = [...peses].sort((a, b) => b.n - a.n);
    const ensuite = suivants.slice(0, 2).map((c) => `${c.nom} ${poidsEnClair(c)}`);
    return { valeur: poidsEnClair(premier), precision: ensuite.length > 0 ? `${premier.nom}, puis ${ensuite.join(", ")}` : premier.nom };
  }
  const noms = criteres.map((c) => c.nom.trim()).filter(Boolean);
  if (noms.length === 0 || noms.every(renvoieAuReglement)) return RIEN;
  // Une phrase, ou des chiffres qu'on n'a pas su lire (« Prix sur 60 points, technique sur 40 décomposée… ») : « non
  // pondéré » serait faux.
  if (noms.some((n) => n.length > LONGUEUR_D_UN_NOM || /\d/.test(n))) return A_LIRE;
  return { valeur: "Non pondéré", precision: criteres.filter((c) => c.nom.trim()).slice(0, 3).map(nomDuCritere).join(" · ") };
}

// Le nom COURT : deux lots dont les critères ne diffèrent que par la phrase qui suit leur nom (« Valeur technique :
// appréciée au regard du mémoire du lot 2 ») sont jugés de la même façon.
const empreinte = (criteres: readonly CritereDuDossier[]): string => criteres.map((c) => `${nomDuCritere(c).toLowerCase()}=${c.poids.replace(/\s+/g, "")}`).join("|");

/**
 * Comment l'offre est jugée, pour le marché ENTIER.
 *
 * ⚠️  Un marché alloti peut juger chaque lot à sa façon (relevé : le prix à
 *     50 % pour la charpente, à 40 % pour les menuiseries). Donner les critères
 *     du premier lot tromperait qui répond au deuxième : la tuile dit alors
 *     « Selon le lot », et le volet « Comment l'offre est jugée » les donne tous.
 */
export function jugementDuDossier(dossier: Pick<Dossier, "criteres" | "lots">): Tuile {
  if (dossier.criteres.length > 0) return jugementEnTuile(dossier.criteres);
  if (!dossier.lots.some((l) => l.criteres.length > 0)) return RIEN;
  // Y compris un lot qui n'écrit RIEN à côté d'un lot qui écrit : ses critères ne sont pas ceux du voisin.
  if (new Set(dossier.lots.map((l) => empreinte(l.criteres))).size > 1) return { valeur: "Selon le lot", precision: "Les critères changent d'un lot à l'autre" };
  return jugementEnTuile(dossier.lots[0].criteres);
}

/* ─────────────────────────── La synthèse de l'acheteur ─────────────────────────── */

export interface MarcheVoisin {
  /** L'objet du marché attribué, tel que l'acheteur l'a publié. */
  objet: string;
  /** Le titre du lot dont viennent le prix et le titulaire, quand ce marché en avait plusieurs ; vide sinon. */
  lot: string;
  /** Le jour de parution du résultat, « AAAA-MM-JJ ». */
  date: string;
  /** « 176 158,92 € » — tel qu'écrit. */
  montant: string;
  /** L'entreprise retenue (le mandataire, quand il y en a plusieurs). */
  titulaire: string;
  offres: number | null;
  url: string;
}

/** Le nombre d'offres reçues d'habitude (médiane), et sur combien de lots on l'a compté. */
export interface OffresRecues {
  mediane: number;
  sur: number;
}

export interface SyntheseDeLAcheteur {
  /** Combien de résultats le BOAMP a pour cet acheteur, et sur combien on a compté. */
  total: number;
  lus: number;
  /** Ce qu'il reçoit d'habitude, tous achats confondus. `null` : aucun résultat ne le dit. */
  offres: OffresRecues | null;
  /**
   * Ses marchés du MÊME MÉTIER que cet avis (les descripteurs du BOAMP) : combien il en a attribué, et les offres
   * qu'ils ont reçues. `null` : l'avis ne porte pas de métier, ou le BOAMP n'a pas répondu à cette question-là.
   */
  duMetier: { total: number; offres: OffresRecues | null } | null;
  /** Le marché du même métier le plus proche de celui-ci par son objet, quand son prix est écrit. */
  voisin: MarcheVoisin | null;
}

// Les mots qui ne disent rien du SUJET d'un marché : articles et liaisons, le vocabulaire de tous les marchés, les
// gestes (rénover, remplacer, entretenir : deux marchés qui n'ont que « réhabilitation » en commun ne se ressemblent
// pas), et les mots de lieu les plus courants.
const MOTS_VIDES = new Set(
  [
    "le la les un une des du de d l au aux et ou en pour par sur dans avec sans a sa son ses ce cette ces qui que dont se sont est ainsi notamment",
    "relatif relative relatifs relatives concernant ayant objet marche marches accord cadre accords lot lots prestation prestations fourniture fournitures service services",
    "travaux mise oeuvre place realisation acquisition achat consultation procedure gestion bons commande subsequent subsequents portant besoin besoins compte titre relance",
    "amenagement entretien renovation rehabilitation construction creation remplacement installation refection reparation maintenance extension modernisation requalification",
    "renforcement restructuration reconstruction renouvellement deploiement conception location souscription programme operation projet phase tranche",
    "commune communal communale communaux communaute agglomeration ville departement departemental departementale region regional regionale metropole syndicat municipal municipale",
    "public publique publics publiques batiment batiments site sites secteur zone ancien ancienne centre avenue boulevard chemin route nouveau nouvelle divers diverses",
    // Les qualificatifs passe-partout : « la technique audiovisuelle » n'est pas voisine d'une « assistance technique ».
    "technique techniques general generale generaux generales specifique specifiques particulier particuliere complementaire complementaires supplementaire annexe annexes",
    "ensemble tous toutes autre autres mission missions etude etudes assistance",
  ]
    .join(" ")
    .split(" "),
);

const AUCUN_MOT: ReadonlySet<string> = new Set();

/**
 * Les mots d'un objet qui disent de quoi il s'agit : sans accents, sans les
 * mots de liaison, ceux de tout marché, ni ceux de `sauf` (le nom de
 * l'acheteur : tous ses marchés le citent).
 */
export function motsQuiComptent(texte: string, sauf: ReadonlySet<string> = AUCUN_MOT): string[] {
  const mots = texte
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    // Une ligature n'est pas un accent : sans cela « mise en œuvre » laissait un mot « uvre ».
    .replace(/œ/g, "oe")
    .split(/[^a-z0-9]+/)
    // Un pluriel et son singulier sont le même mot (« logiciels », « logiciel »).
    .map((m) => (m.length > 4 && m.endsWith("s") ? m.slice(0, -1) : m))
    // Un nombre n'est pas un sujet : une année, un numéro de marché (« 2026-TRVX-4 »), un code postal.
    .filter((m) => m.length >= 4 && !/\d/.test(m) && !MOTS_VIDES.has(m) && !MOTS_VIDES.has(`${m}s`) && !sauf.has(m));
  return [...new Set(mots)];
}

/** Combien de mots qui comptent deux objets ont en commun — hors ceux de `sauf`. */
export function proximite(a: string, b: string, sauf: ReadonlySet<string> = AUCUN_MOT): number {
  const mots = new Set(motsQuiComptent(a, sauf));
  return motsQuiComptent(b, sauf).filter((m) => mots.has(m)).length;
}

function mediane(nombres: readonly number[]): number {
  const tries = [...nombres].sort((x, y) => x - y);
  const milieu = Math.floor(tries.length / 2);
  return tries.length % 2 === 1 ? tries[milieu] : Math.round((tries[milieu - 1] + tries[milieu]) / 2);
}

function offresRecues(resultats: readonly ResultatDeMarche[]): OffresRecues | null {
  const offres = resultats.flatMap((r) => r.lots.map((l) => l.offres)).filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0);
  return offres.length > 0 ? { mediane: mediane(offres), sur: offres.length } : null;
}

export interface MarchesLus {
  total: number;
  resultats: readonly ResultatDeMarche[];
}

/**
 * Ce que les marchés attribués par un acheteur disent de lui, pour CE
 * marché-ci.
 *
 * `attributions` : ses derniers résultats, tous achats confondus. `duMetier` :
 * ceux qui portent un des métiers de l'avis — c'est parmi eux SEULEMENT que
 * l'on cherche un voisin.
 *
 * ── Ce qui fait un marché « voisin » ────────────────────────────────────────
 *
 * Mesuré le 13/10/2026 sur 58 avis réels de trois métiers : neuf candidats,
 * six retenus — tous justes —, trois écartés — tous à raison (le marché
 * informatique des collèges pour un magazine « d'information », l'exploitation
 * d'un service d'assainissement pour la réhabilitation d'une canalisation, le
 * désamiantage d'un bâtiment pour la création de ses salles de danse).
 *
 *   1. le même MÉTIER : il vient de la question posée au BOAMP ;
 *   2. attribué AVANT la parution de l'avis, avec un prix et un titulaire — le
 *      résultat de ce marché-ci, une fois publié, n'est pas son propre voisin ;
 *   3. le MOT PRINCIPAL de l'un est dans l'autre : le premier mot du sujet d'un
 *      objet dit ce qu'on achète (« logiciel », « magazine », « canalisation ») ;
 *      un mot partagé plus loin (« information ») ne suffit pas ;
 *   4. à plusieurs, celui qui partage le plus de mots — le plus récent à
 *      égalité.
 *
 * Les mots du NOM de l'acheteur ne comptent jamais : tous ses marchés les
 * portent (« … de la Communauté d'agglomération Lisieux Normandie »).
 *
 * ⚠️  Un marché ALLOTI a un prix par lot, pas un prix : c'est le TITRE du lot
 *     qui est comparé, il doit parler surtout de l'objet (plus de la moitié de
 *     ses mots), et l'écran le nomme. Relevé : pour la relance du lot
 *     « conception » d'un magazine, le lot « distribution » du marché précédent
 *     n'est pas un voisin, bien qu'il dise « magazine ».
 */
export function syntheseDeLAcheteur(marche: { objet: string; acheteur: string; parution: string }, attributions: MarchesLus, duMetier: MarchesLus | null): SyntheseDeLAcheteur {
  const duNom = new Set(motsQuiComptent(marche.acheteur));
  const sujet = motsQuiComptent(marche.objet, duNom);
  const duSujet = new Set(sujet);
  const communs = (mots: readonly string[]): number => mots.filter((m) => duSujet.has(m)).length;

  let voisin: (MarcheVoisin & { p: number }) | null = null;
  for (const r of duMetier?.resultats ?? []) {
    if (marche.parution && r.date >= marche.parution) continue;
    const alloti = r.lots.length > 1;
    const deLObjet = motsQuiComptent(r.objet, duNom);
    for (const lot of r.lots) {
      if (lot.issue !== "attribue" || !lot.montant || lot.titulaires.length === 0) continue;
      const duLot = motsQuiComptent(lot.titre, duNom);
      if (alloti && communs(duLot) * 2 <= duLot.length) continue;
      // Ce que CE lot achète : son titre quand le marché en a plusieurs, l'objet du marché sinon.
      const achete = alloti ? duLot : deLObjet;
      if (!(sujet.length > 0 && achete.includes(sujet[0])) && !(achete.length > 0 && duSujet.has(achete[0]))) continue;
      const p = communs([...new Set([...deLObjet, ...duLot])]);
      // À égalité dans un même marché, le premier lot reste : l'ordre de l'avis.
      if (!voisin || p > voisin.p || (p === voisin.p && r.date > voisin.date)) {
        voisin = { p, objet: r.objet, lot: alloti ? lot.titre : "", date: r.date, montant: lot.montant, titulaire: lot.titulaires[0].split(",")[0].trim(), offres: lot.offres, url: r.url };
      }
    }
  }

  return {
    total: Math.max(attributions.total, attributions.resultats.length),
    lus: attributions.resultats.length,
    offres: offresRecues(attributions.resultats),
    duMetier: duMetier ? { total: Math.max(duMetier.total, duMetier.resultats.length), offres: offresRecues(duMetier.resultats) } : null,
    voisin: voisin ? { objet: voisin.objet, lot: voisin.lot, date: voisin.date, montant: voisin.montant, titulaire: voisin.titulaire, offres: voisin.offres, url: voisin.url } : null,
  };
}

/* ─────────────────────────── La concurrence en une tuile ─────────────────────────── */

const offresEnMots = (n: number): string => `${n} offre${n > 1 ? "s" : ""}`;
const lotsEnMots = (n: number): string => `${n} lot${n > 1 ? "s" : ""}`;

/** En dessous de trois lots, « d'habitude » ne voudrait rien dire : la tuile dit sur combien elle compte. */
export const LOTS_POUR_UNE_HABITUDE = 3;

/**
 * Contre combien d'offres on se battra, en une tuile — du chiffre qui parle le
 * plus de CE genre d'achat à celui qui en parle le moins :
 *
 *   1. ce que l'acheteur reçoit d'habitude pour ce MÉTIER (trois lots au moins) ;
 *   2. ce qu'a reçu le marché VOISIN ;
 *   3. ce qu'il reçoit d'habitude, tous achats confondus (trois lots au moins) —
 *      un logiciel et une voirie n'attirent pas les mêmes candidats ;
 *   4. sur un ou deux lots, le chiffre et sur combien il est compté.
 *
 * Vide quand aucun résultat ne le dit — l'écran écrit alors « Inconnue », jamais
 * un nombre.
 */
export function concurrenceEnTuile(synthese: SyntheseDeLAcheteur | null | undefined): Tuile {
  if (!synthese) return RIEN;
  const metier = synthese.duMetier?.offres ?? null;
  const tous = synthese.offres;
  if (metier && metier.sur >= LOTS_POUR_UNE_HABITUDE) return { valeur: offresEnMots(metier.mediane), precision: "d'habitude chez lui, dans ce métier" };
  if (synthese.voisin?.offres) return { valeur: offresEnMots(synthese.voisin.offres), precision: "sur un marché voisin" };
  if (tous && tous.sur >= LOTS_POUR_UNE_HABITUDE) return { valeur: offresEnMots(tous.mediane), precision: "d'habitude chez cet acheteur" };
  if (metier) return { valeur: offresEnMots(metier.mediane), precision: `sur ${lotsEnMots(metier.sur)} du même métier` };
  if (tous) return { valeur: offresEnMots(tous.mediane), precision: `sur ${lotsEnMots(tous.sur)} attribué${tous.sur > 1 ? "s" : ""}` };
  return RIEN;
}
