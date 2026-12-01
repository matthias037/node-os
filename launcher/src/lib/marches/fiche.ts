import { familleCourte, objetEntier } from "@/lib/marches/affichage";
import type { Annonce } from "@/lib/marches/annonce";
import type { Dossier } from "@/lib/marches/dossier";
import { AVIS_POUR_VOUS, LONGUEUR_DU_METIER_AFFICHEE, type AvisPourVous, type FaitsDuMarche, type FicheDeMarche, type Pertinence } from "@/lib/marches/fiche-type";
import { LIBELLES_DES_TYPES, type TypeDeMarche } from "@/lib/marches/profil";
import { jugementDuDossier } from "@/lib/marches/tableau";

/**
 * La FICHE d'un marché : ce que l'assistant en dit d'avance.
 *
 * Demandé par le propriétaire le 13/10/2026 : « il y a des projets mais je ne
 * comprends pas le but ». L'objet d'un avis est écrit pour un juriste
 * (« Accord-cadre à bons de commande relatif à des prestations de… ») : on ne
 * sait ni ce qui s'achète, ni si c'est pour soi.
 *
 * ── Deux écritures, deux durées de vie ──────────────────────────────────────
 *
 *   • la FICHE — un titre en clair, une phrase, le métier concerné. Elle ne
 *     dit rien de celui qui lit : écrite UNE fois par avis, pour toutes les
 *     entreprises ;
 *   • la PERTINENCE — « votre métier », « à regarder », « pas votre métier » :
 *     elle dépend du métier de l'entreprise, et lui appartient.
 *
 * ── Qui écrit quoi ──────────────────────────────────────────────────────────
 *
 * Le modèle n'écrit que des MOTS. Tout ce qui se compte — le montant, la durée,
 * les lots, les critères — est lu par le code (`faitsDuDossier`) : c'est sur
 * ces chiffres qu'on décide, et un modèle les arrondit ou les invente.
 *
 * ── Ce qui n'y entre jamais ─────────────────────────────────────────────────
 *
 * Une fiche est GARDÉE (quatre mois après la date limite). Elle ne porte donc
 * ni nom de personne, ni adresse, ni téléphone : les rubriques de contact ne
 * partent pas au modèle, le bouclier du point de sortie masque le reste, et
 * `lireFiche` refuse toute réponse qui en porterait quand même une trace.
 *
 * ⚠️  PUR : la consigne, la demande et la relecture, sans réseau ni base —
 *     rejouées par les essais, et par le banc (`scripts/banc-fiches.mts`) avant
 *     tout appel payant.
 */

/** Une consigne revue fait réécrire les fiches : elles portent le numéro de celle qui les a écrites. */
export const VERSION_DE_FICHE = 2;

/* ───────────────────────────── Les faits ───────────────────────────── */

/** Ce que le code a lu de l'avis, pour les cartes de la liste. */
export function faitsDuDossier(dossier: Dossier): FaitsDuMarche {
  const jugement = jugementDuDossier(dossier);
  return {
    montant: dossier.montant.slice(0, 120),
    duree: dossier.duree.slice(0, 80),
    lots: dossier.lots.length,
    jugement: { valeur: jugement.valeur.slice(0, 40), precision: jugement.precision.slice(0, 160) },
    visite: Boolean(dossier.visite),
  };
}

const texteDe = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/** Les faits relus de la base : ce qui n'a pas la forme attendue est rendu vide, jamais affiché tel quel. */
export function lireFaits(brut: unknown): FaitsDuMarche {
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const j = (o.jugement && typeof o.jugement === "object" ? o.jugement : {}) as Record<string, unknown>;
  const lots = typeof o.lots === "number" && Number.isInteger(o.lots) && o.lots > 0 ? Math.min(o.lots, 999) : 0;
  return { montant: texteDe(o.montant, 120), duree: texteDe(o.duree, 80), lots, jugement: { valeur: texteDe(j.valeur, 40), precision: texteDe(j.precision, 160) }, visite: o.visite === true };
}

/* ───────────────────────────── La fiche ───────────────────────────── */

export const CONSIGNE_DE_LA_FICHE = `Tu TRADUIS l'objet d'un avis de marché public français, du langage administratif vers le français de tous les jours, pour le dirigeant d'une petite entreprise qui n'en a jamais lu. En dix secondes, il doit comprendre ce que l'acheteur veut acheter.

Une traduction n'ajoute rien :
- Chaque chose que tu nommes figure dans l'avis. Tu ne détailles pas ce que l'avis ne détaille pas : ni fonctions d'un logiciel, ni liste de produits, ni étapes d'un travail qu'il ne nomme pas.
- AUCUN exemple, AUCUNE parenthèse, AUCUNE supposition : jamais « comme », « par exemple », « etc. », « peut-être », « sans doute ».
- Tu ne dis PAS pourquoi l'acheteur le veut, ni ce que cela lui apportera, ni ce qu'il pourrait vouloir d'autre.
- Si l'avis ne dit pas clairement ce qui est demandé, tu dis seulement ce qu'il dit. Tu ne choisis pas à sa place entre acheter, entretenir et améliorer.
- Un texte qui s'arrête au milieu d'un mot ou d'une phrase, ou qui finit par « […] », a été COUPÉ : tu n'écris rien de ce qui manque, et tu ne complètes jamais un mot coupé.
- Tu gardes les mots de l'avis quand ils sont déjà simples (« conception », « réalisation », « maintenance », « fourniture », « formation ») : tu ne les remplaces pas par d'autres.
- Quand l'avis nomme un logiciel, un produit, un bâtiment ou un service par son nom, tu gardes ce nom.
- Tu remplaces les mots de la commande publique par ce qu'ils veulent dire, ou tu les ôtes : pas d'« accord-cadre », de « bons de commande », de « marché subséquent », de « lot », de « titulaire », de « prestations », de « reconduction », de « forfait ».
- Aucun nom de personne, aucune adresse e-mail, aucun numéro de téléphone, aucune référence de dossier.
- Ni montant, ni date, ni durée, ni mode de paiement : l'écran les affiche déjà.
- Tu ne juges pas : jamais « intéressant », « important », « simple », « idéal pour ».

Réponds par un objet JSON, et rien d'autre. Chaque valeur est une CHAÎNE.
{
  "titre": "la chose achetée, en neuf mots au plus : un groupe de mots qui commence par elle (« Nettoyage des vitres de trois écoles », « Camion-benne neuf pour la voirie »), pas une phrase, sans le nom de l'acheteur, sans point final",
  "enClair": "UNE SEULE phrase, trente mots au plus, qui commence par l'acheteur : qui achète ou fait faire quoi",
  "pourQui": "le métier de l'entreprise qui fait ce travail, en douze mots au plus, commençant par « Pour » (« Pour une entreprise de nettoyage »)"
}`;

const sansBlancs = (t: string): string => t.replace(/\s+/g, " ").trim();
const borne = (t: string, max: number): string => (t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t);

// Ce qu'une « description » dit de la PROCÉDURE, pas du travail. Un avis national y écrit souvent sa mécanique
// (« Accord-cadre à bons de commande, mono-attributaire, prix fermes, sans montant minimum ») : le vrai modèle en
// tirait « sans prix fixe par envoi » pour des prix… fermes.
const MECANIQUE =
  /accords?-cadres?|bons? de commande|march[ée]s? subs[ée]quents?|(?:mono|multi)[- ]?attributaire|\bprix\s+(?:fermes?|forfaitaires?|unitaires?|r[ée]visables?|global)|montant\s+(?:minimum|maximum|mini|maxi)|proc[ée]dure\s+(?:adapt[ée]e|formalis[ée]e|ouverte|restreinte)|commande publique|articles?\s+[LR]\.?\s?\d|reconduct|\btranches?\s+(?:ferme|optionnelle|conditionnelle)|consultation est pass[ée]e|lot unique|variantes?/i;

/** La description d'un avis, sans les phrases qui ne parlent que de procédure. Vide s'il n'en reste rien. */
export function sansMecanique(description: string): string {
  return sansBlancs(
    sansBlancs(description)
      // Le point de « L. 2125-1 » ou « R. 2123-1 » ne finit pas une phrase : coupée là, la référence d'article passait.
      .split(/(?<=[.!?;])(?<!\b[LR]\.)\s+/)
      .filter((phrase) => !MECANIQUE.test(phrase))
      .join(" "),
  );
}

/**
 * Ce qui part au modèle : ce que le code a déjà lu de l'avis, pas l'avis entier.
 *
 * Un avis mis à plat fait 2 000 à 16 000 caractères (les pièces, les critères,
 * les règles de dépôt) ; dire ce qui s'achète n'en demande pas le quart.
 * L'objet, la description et les titres des lots suffisent.
 *
 * ⚠️  Pas les mots-clés du BOAMP. Essayé en tête puis en queue, dits
 *     « approximatifs » : le vrai modèle décrivait quand même le travail d'après
 *     eux (« entretenir les serveurs et les réseaux » pour un logiciel classé
 *     « maintenance serveurs et réseaux », « avec du matériel de sécurité » pour
 *     une supervision de réseaux d'eau). Ils servent au jugement « votre
 *     métier ? », où ils sont donnés à part.
 *
 * ⚠️  Rien de plus, même pour un avis qui n'écrit que son objet. Essayé sur le
 *     vrai modèle le 13/10/2026 : le début de l'avis mis à plat (l'adresse de
 *     l'acheteur, sa plateforme, ses règles de dépôt) était pris pour le sujet ;
 *     et ses « renseignements complémentaires » (reconductions, plafonds) lui
 *     faisaient écrire que « les cours peuvent être répétés trois fois » pour un
 *     marché reconductible trois fois. Un avis qui dit peu donne une fiche
 *     courte.
 */
export function demandeDeLaFiche(annonce: Pick<Annonce, "objet" | "acheteur" | "famille" | "types">, dossier: Pick<Dossier, "description" | "lots"> & Partial<Pick<Dossier, "intitule">>): string {
  const lots = dossier.lots.slice(0, 12).map((l) => `- ${borne(sansBlancs(l.titre), 140)}`);
  const description = sansMecanique(dossier.description);
  const objet = objetEntier(annonce.objet, dossier.intitule ?? "");
  return [
    `Objet : ${objet}`,
    `Acheteur : ${sansBlancs(annonce.acheteur)}`,
    annonce.types.length > 0 ? `Type de marché : ${annonce.types.map((t) => LIBELLES_DES_TYPES[t as TypeDeMarche] ?? t).join(", ")}` : "",
    annonce.famille ? `Catégorie : ${familleCourte(annonce.famille)}` : "",
    // Une description qui ne fait que redire l'objet n'apprend rien de plus.
    description && description !== sansBlancs(annonce.objet) && description !== objet ? `Description : ${borne(description, 1_600)}` : "",
    lots.length > 0 ? `Découpé en ${dossier.lots.length} parties :\n${lots.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// L'écran écrit du texte, pas du Markdown ; et un modèle entoure volontiers sa phrase de guillemets.
const nu = (v: unknown): string =>
  typeof v !== "string"
    ? ""
    : sansBlancs(
        v
          .replace(/\[([^\]]+)\]\(https?:\/\/[^)\s]+\)/g, "$1")
          .replace(/\*\*|`/g, "")
          .replace(/^[«"“]\s*|\s*[»"”]$/g, ""),
      );

// Malgré la consigne, le vrai modèle brode (relevé le 13/10/2026) : « des outils bureautiques (comme Word, Excel,
// PowerPoint) » pour un avis qui dit « formations bureautique », « et peut-être la diffusion si c'est inclus ».
//
// ⚠️  « ex. » à part : un `\b` après son point ne marquerait aucune frontière (le point et le blanc qui le suit ne sont
//     ni l'un ni l'autre des lettres), et la parenthèse restait.
const EXEMPLES = /\s*\((?:[^()]*(?:\b(?:comme|par exemple|etc|tels? que|telles? que|notamment)\b|\bex\.)[^()]*|[^()]*,\s*…|[^()]*\.\.\.)\)/gi;
// La même broderie sans parenthèse : « … les outils bureautiques comme Word, Excel et PowerPoint. » Tout ce qui suit
// le mot, jusqu'à la fin de la phrase, est une liste d'exemples.
const EXEMPLES_A_LA_SUITE = /,?\s+(?:comme|tels? que|telles? que|par exemple|notamment)\s[^.!?]*/gi;
// ⚠️  Pas de `\b` ici : en JavaScript il ne connaît que les lettres sans accent, et ne voyait donc aucune frontière
//     devant « éventuellement » — le mot passait. Les frontières sont dites en toutes lettres.
const SUPPOSE = /(?<![\p{L}\p{N}])(?:peut-être|sans doute|probablement|vraisemblablement|éventuellement|si c['’]est inclus|si besoin|au besoin)(?![\p{L}\p{N}])/iu;

/**
 * Une explication sans ses broderies : la parenthèse d'exemples est ôtée, la
 * phrase qui suppose est retirée. Vide quand il ne reste rien de sûr.
 *
 * ⚠️  Retirer, pas réécrire : une parenthèse d'exemples s'enlève sans abîmer la
 *     phrase ; une supposition, elle, ne se corrige pas — sa phrase part entière.
 */
export function sansBroderie(texte: string): string {
  const sansExemples = texte.replace(EXEMPLES, "").replace(EXEMPLES_A_LA_SUITE, "");
  const phrases = sansExemples.split(/(?<=[.!?])\s+/).filter((p) => !SUPPOSE.test(p));
  return sansBlancs(phrases.join(" ")).replace(/\s+([,.;])/g, "$1");
}

/** La première phrase d'un texte — une abréviation (« M. », « St. ») ou un nombre à virgule ne la terminent pas. */
export function premierePhrase(texte: string): string {
  const fin = /[.!?](?=\s+\p{Lu})/u.exec(texte.replace(/\b(\p{Lu}\p{Ll}{0,2})\.(?=\s)/gu, "$1\u0001"));
  const phrase = fin ? texte.slice(0, fin.index + 1) : texte;
  return phrase.trim();
}

// Ce qu'une fiche GARDÉE ne doit jamais porter. Le bouclier du point de sortie a masqué adresses et téléphones avant
// l'envoi : un jeton `__PII_…__` dans la réponse est l'un d'eux, revenu. Les formes écrites en clair restent
// refusées aussi — une réponse n'est pas tenue de recopier.
//
// ⚠️  L'arobase SEULE suffit, pas seulement l'adresse entière : la base refuse toute arobase (migration 079), et ce
//     que le code laisserait passer que la base refuse serait redemandé au modèle à chaque passe. Le code doit refuser
//     au moins tout ce que la base refuse.
const TRACE_DE_PERSONNE = /__PII_|@|(?:\+33|\b0)\s?[1-9](?:[\s.-]?\d{2}){4}\b|\b(?:M\.|Mme|Mlle|Monsieur|Madame|Mademoiselle|Me|Dr)\s+\p{Lu}[\p{L}-]+/u;
/** Un nom, une adresse, un téléphone — ou le jeton qui en masquait un. */
export const porteUnePersonne = (texte: string): boolean => TRACE_DE_PERSONNE.test(texte);

// « Non précisé » n'est pas une information : un champ qui ne fait que dire son absence se tait.
const NE_DIT_RIEN = /\bnon\s+(?:pr[ée]cis|communiqu|sp[ée]cifi|renseign|indiqu|mentionn|d[ée]fini)/i;

export type TexteDeFiche = Pick<FicheDeMarche, "titre" | "enClair" | "pourQui">;

/**
 * Ce que le modèle a rendu, ramené à ce qu'on garde. `null` : rien d'utilisable
 * — pas de titre, pas d'explication, ou une trace de personne dans l'un des deux.
 *
 * ⚠️  Refuser, pas réparer : une fiche est gardée des mois et montrée à toutes
 *     les entreprises. Un titre dont on aurait retiré un nom à la main resterait
 *     une phrase bancale ; l'avis sera relu à la prochaine passe.
 */
export function lireFiche(brut: unknown): TexteDeFiche | null {
  if (!brut || typeof brut !== "object") return null;
  const o = brut as Record<string, unknown>;
  const titre = borne(sansBroderie(nu(o.titre)).replace(/[.\s]+$/, ""), 110);
  // UNE phrase. La consigne le demande ; quand le modèle en écrit deux, la seconde est du remplissage une fois sur
  // deux (relevé : « Elle existe déjà. », « Les formations doivent couvrir les outils utilisés par le personnel. »).
  const enClair = borne(premierePhrase(sansBroderie(nu(o.enClair))), 320);
  const pourQui = borne(sansBroderie(nu(o.pourQui)).replace(/[.\s]+$/, ""), 160);
  if (titre.length < 6 || enClair.length < 20) return null;
  if (porteUnePersonne(titre) || porteUnePersonne(enClair)) return null;
  if (NE_DIT_RIEN.test(titre) || NE_DIT_RIEN.test(enClair)) return null;
  return { titre, enClair, pourQui: porteUnePersonne(pourQui) || NE_DIT_RIEN.test(pourQui) ? "" : pourQui };
}

const sansEspaces = (t: string): string => t.replace(/[\s\u00a0\u202f]/g, "");

/**
 * La fiche, confrontée à ce qui est PARTI au modèle : un nombre de quatre
 * chiffres ou plus (une année mise à part) doit s'y retrouver.
 *
 * La consigne interdit montants et dates ; le modèle en écrit parfois quand
 * même. Un chiffre qui vient de l'avis est toléré ; un chiffre qui n'y est pas
 * a été inventé, et la fiche entière est refusée — on ne sait plus ce qu'elle
 * vaut.
 */
export function fonderLaFiche(fiche: TexteDeFiche, source: string): TexteDeFiche | null {
  const serre = sansEspaces(source);
  const sansPoints = serre.replace(/(\d)\.(?=\d)/g, "$1");
  const porte = (ou: string, n: string): boolean => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(ou);
  const fondee = (ligne: string): boolean => (sansEspaces(ligne).match(/\d{4,}/g) ?? []).every((n) => /^(?:19|20)\d\d$/.test(n) || porte(serre, n) || porte(sansPoints, n));
  return fondee(fiche.titre) && fondee(fiche.enClair) && fondee(fiche.pourQui) ? fiche : null;
}

/* ───────────────────────────── La pertinence ───────────────────────────── */

/** Une consigne de pertinence revue fait rejuger : son numéro entre dans l'empreinte du métier. */
export const VERSION_DE_PERTINENCE = 2;

/** Huit marchés par demande : au-delà, le modèle confond les numéros. */
export const MARCHES_PAR_JUGEMENT = 8;

/** La phrase « votre métier » : quatre cents caractères, sur une ligne. */
export const LONGUEUR_DU_METIER = LONGUEUR_DU_METIER_AFFICHEE;
export const metierEnClairPropre = (texte: unknown): string => (typeof texte === "string" ? sansBlancs(texte.replace(/[\u0000-\u001f\u007f]/g, " ")).slice(0, LONGUEUR_DU_METIER) : "");

export const CONSIGNE_DE_LA_PERTINENCE = `Tu aides le dirigeant d'une petite entreprise à trier des marchés publics. On te donne son métier, puis des marchés numérotés. Pour CHACUN, tu dis si le travail demandé est celui que fait son entreprise.

- "oui" : son entreprise fait ce travail ; elle pourrait y répondre.
- "peut-etre" : une PARTIE seulement du travail est son métier, ou il lui faudrait s'associer à une autre entreprise.
- "non" : le travail demandé n'est pas le sien — même s'il touche au même domaine. Vendre, installer, entretenir, former et fabriquer sont des métiers différents.

Règles :
- Tu juges UNIQUEMENT si le travail demandé est son métier. Ni le montant, ni le lieu, ni la taille de l'entreprise, ni ses chances de gagner.
- Ce qu'il dit NE PAS faire est un "non", sauf si ce n'est qu'une partie du marché.
- "raison" : douze mots au plus, sans verbe conjugué : d'abord ce qui est demandé, avec les mots du marché, puis ce que c'est pour lui (« Entretien d'espaces verts, hors de votre métier »). Tu le désignes par « votre métier », jamais par « vous » suivi d'un verbe.
- Pour "peut-etre", la raison nomme la partie qui est son métier et celle qui ne l'est pas (« Site internet de votre métier, hébergement non »). Tu ne dis JAMAIS ce qu'un marché « pourrait » contenir : ni « possible », ni « peut inclure », ni « éventuel ». Seulement ce qui est écrit.
- Tu réponds pour TOUS les marchés, dans l'ordre, chacun avec son numéro.

Réponds par un objet JSON, et rien d'autre :
{ "avis": [ { "n": 1, "avis": "oui", "raison": "…" }, { "n": 2, "avis": "non", "raison": "…" } ] }`;

export interface MetierDeLEntreprise {
  /** Ce que le Dirigeant a écrit de son métier ; vide tant qu'il n'a rien écrit. */
  phrase: string;
  /** Les métiers du tri (réglés ou déduits), en clair : « Logiciel », « Informatique (prestations) ». */
  metiers: readonly string[];
}

/** De quoi juger : la phrase, ou à défaut les métiers du tri. Faux : rien à dire du métier, donc rien à juger. */
export const metierConnu = (m: MetierDeLEntreprise): boolean => m.phrase.trim().length > 0 || m.metiers.length > 0;

export interface MarcheAJuger {
  titre: string;
  enClair: string;
  pourQui: string;
  /** Les mots-clés que le BOAMP donne à l'avis. */
  motsCles: readonly string[];
}

/** Ce qui part au modèle pour juger : le métier, puis les fiches — jamais les avis. */
export function demandeDePertinence(metier: MetierDeLEntreprise, marches: readonly MarcheAJuger[]): string {
  const sien = [metier.phrase.trim() ? `Son métier, dit par lui : ${sansBlancs(metier.phrase)}` : "", metier.metiers.length > 0 ? `Les métiers qu'il a cochés pour son tri : ${metier.metiers.slice(0, 12).join(", ")}` : ""].filter(Boolean).join("\n");
  const liste = marches
    .map((m, i) => [`${i + 1}. ${sansBlancs(m.titre)}`, `   ${sansBlancs(m.enClair)}`, m.pourQui ? `   ${sansBlancs(m.pourQui)}` : "", m.motsCles.length > 0 ? `   Mots-clés : ${m.motsCles.slice(0, 6).join(", ")}` : ""].filter(Boolean).join("\n"))
    .join("\n");
  return `${sien}\n\n--- Marchés ---\n${liste}`;
}

// Relevé le 13/10/2026 sur le vrai modèle, avec la phrase d'un vrai métier : « Gestion licences Office 365,
// développement logiciel possible pour outils métiers », « peut inclure développement logiciel partiel ». Pour justifier
// un « à regarder », il inventait ce que le marché POURRAIT demander. Même règle que pour la fiche : aucune frontière
// en `\b`, qui ne voit pas les accents.
const RAISON_QUI_SUPPOSE =
  /(?<![\p{L}\p{N}])(?:possibles?|possiblement|potentiel(?:le)?s?|potentiellement|éventuel(?:le)?s?|peut (?:inclure|comprendre|contenir|nécessiter|demander|concerner)|peuvent (?:inclure|comprendre|contenir|nécessiter|demander|concerner)|pourrai(?:t|ent)|susceptibles?|envisageables?)(?![\p{L}\p{N}])/iu;
/** Une raison qui prête au marché ce qu'il ne dit pas. */
export const raisonQuiSuppose = (raison: string): boolean => RAISON_QUI_SUPPOSE.test(raison) || SUPPOSE.test(raison);

const estUnAvis = (v: unknown): v is AvisPourVous => typeof v === "string" && (AVIS_POUR_VOUS as readonly string[]).includes(v);

/**
 * Ce que le modèle a jugé, rangé par numéro. Un marché qu'il a oublié, jugé
 * deux fois, ou jugé d'un mot inconnu reste SANS avis : l'écran n'en montre
 * pas, et la passe le redemande une fois — pas davantage (`passe.ts`).
 */
export function lirePertinences(brut: unknown, combien: number): (Pertinence | null)[] {
  const rendus: (Pertinence | null)[] = Array.from({ length: combien }, () => null);
  const o = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const vus = new Set<number>();
  for (const element of Array.isArray(o.avis) ? o.avis : []) {
    if (!element || typeof element !== "object") continue;
    const e = element as Record<string, unknown>;
    const n = typeof e.n === "number" ? e.n : Number(e.n);
    if (!Number.isInteger(n) || n < 1 || n > combien) continue;
    // Deux réponses pour un même numéro : on ne sait pas laquelle croire.
    if (vus.has(n)) {
      rendus[n - 1] = null;
      continue;
    }
    vus.add(n);
    const avis = typeof e.avis === "string" ? e.avis.trim().toLowerCase().replace("peut-être", "peut-etre") : e.avis;
    if (!estUnAvis(avis)) continue;
    const raison = borne(nu(e.raison).replace(/[.\s]+$/, ""), 160);
    // L'avis est gardé ; une raison qui suppose est retirée — elle prêtait au marché ce qu'il ne dit pas.
    rendus[n - 1] = { avis, raison: porteUnePersonne(raison) || raisonQuiSuppose(raison) ? "" : raison };
  }
  return rendus;
}

/**
 * L'empreinte du métier d'après lequel un avis a été rendu : il change (la
 * phrase, les métiers du tri, la consigne), et les marchés sont rejugés.
 *
 * Un condensé court, pas un secret : huit chiffres hexadécimaux suffisent à
 * dire « ce n'est plus le même métier ». Deux métiers de même empreinte
 * laisseraient un avis d'avant — une chance sur quatre milliards.
 */
export function empreinteDuMetier(metier: MetierDeLEntreprise): string {
  const texte = `${VERSION_DE_PERTINENCE}|${sansBlancs(metier.phrase).toLowerCase()}|${[...metier.metiers].map((m) => m.toLowerCase()).sort().join(",")}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
