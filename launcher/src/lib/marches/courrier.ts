import "server-only";

import { callLlm, LlmEgressError, PiiLeakBlockedError } from "@/lib/llm/egress";
import { echeanceEnClair } from "@/lib/marches/affichage";
import type { Annonce } from "@/lib/marches/annonce";
import { PRECISION_MAX, genreDe, type Brouillon, type GenreDeCourrier } from "@/lib/marches/courrier-genres";
import type { Dossier } from "@/lib/marches/dossier";
import { extraireJson } from "@/lib/marches/resume";
import { PiiShield } from "@/lib/privacy/pii";

/**
 * Le brouillon d'un e-mail autour d'un marché public, rédigé par un modèle.
 *
 * ── Ce qu'on lui donne ──────────────────────────────────────────────────────
 *
 * Quelques FAITS de l'avis — son objet, l'acheteur, son numéro, sa date limite,
 * ses lots —, le nom de l'entreprise qui écrit, et ce que la personne ajoute de
 * sa main. Pas le corps de l'avis : pour écrire six lignes, il n'en faut pas
 * seize mille caractères, et moins le modèle en lit, moins il en invente.
 *
 * ── Ce qu'on ne lui donne pas ───────────────────────────────────────────────
 *
 * ⚠️  Ni le contact de l'acheteur (son nom, son adresse : c'est l'écran qui
 *     adresse le message), ni le nom de la personne connectée : la signature
 *     est ajoutée ICI, après le modèle (`signer`). Une adresse ou un téléphone
 *     tapés dans la précision sont masqués par le bouclier du point de sortie.
 *
 * ── Ce qu'on vérifie après lui ──────────────────────────────────────────────
 *
 * Une consigne ne suffit pas (les essais du résumé l'ont montré) : une date, un
 * nombre, une heure que ni l'avis ni la personne n'ont écrits, un article de
 * loi, un passage laissé entre crochets sont RELEVÉS (`aVerifier`) et dits à
 * l'écran. On ne les retire pas : dans une lettre, une phrase ôtée laisse un
 * trou. C'est un brouillon — la personne le relit, et c'est elle qui l'envoie.
 *
 * ── Ce que le VRAI modèle a fait (18 brouillons, 12/10/2026) ────────────────
 *
 *   • il SIGNE du nom de l'entreprise malgré la consigne (10 fois sur 18) :
 *     avec notre signature, le nom apparaissait deux fois → `sansSignature` ;
 *   • il prête à l'entreprise une SPÉCIALITÉ que personne n'a écrite (« notre
 *     entreprise, spécialisée dans les solutions d'isolation… », 3 fois) ;
 *   • il CHOISIT UN LOT à sa place (« notamment pour le Lot 1 ») ;
 *   • il appelle « marché n° » le numéro de l'avis.
 * La consigne le lui interdit désormais ; et comme elle ne suffit pas, les deux
 * premiers sont aussi relevés par `aVerifier`, le dernier corrigé (`numeroDAvis`).
 */

const NIVEAU = "moyen" as const;
/** Six lignes à écrire : bien moins long qu'un résumé. Au-delà, on rend la main (et le crédit). */
const DELAI_MS = 45_000;
/** Au-delà, ce n'est plus un e-mail : le composeur de la messagerie borne ce qu'il reçoit à 4 000 caractères. */
const CORPS_MAX = 2_400;
const OBJET_MAX = 160;

export class CourrierImpossible extends Error {
  /** Vrai quand un nouvel essai peut réussir (modèle saturé, délai dépassé, réponse illisible). */
  readonly transitoire: boolean;

  constructor(message: string, transitoire = false) {
    super(message);
    this.name = "CourrierImpossible";
    this.transitoire = transitoire;
  }
}

/**
 * ⚠️  Aucun exemple de ce qu'il ne faut pas écrire : relevé sur le vrai modèle
 *     pour le résumé, citer un mot interdit le lui fait écrire.
 */
export const CONSIGNE = `Tu rédiges un e-mail professionnel, en français, pour une entreprise qui répond à un marché public.

Tu réponds par un objet JSON à deux clés, « objet » et « corps », et rien d'autre. Les deux valeurs sont des chaînes de caractères, jamais un objet ni une liste.

Le message :
- vouvoie, reste courtois et direct, en phrases courtes ; entre 60 et 150 mots ;
- commence par « Madame, Monsieur, » et se termine par une courte formule de politesse ;
- ne porte pas de signature : le nom de l'expéditeur est ajouté après toi ;
- est en texte simple, avec un saut de ligne entre deux paragraphes, sans mise en forme.

Ce que tu peux écrire :
- les faits donnés sous « Le marché » et sous « Ce que l'entreprise veut dire », et eux seuls ;
- aucune date, aucune heure, aucun montant, aucun délai, aucun nom de personne, aucun numéro et aucune référence à un texte de loi qui n'y figure pas ;
- de l'entreprise qui écrit, tu ne sais que son nom : tu ne dis rien de son métier, de ce qu'elle sait faire ni de ce qu'elle a déjà fait, sauf si elle l'écrit elle-même ;
- tu ne choisis pas à sa place : si elle ne nomme pas le lot qui l'intéresse, tu n'en nommes aucun en particulier ;
- quand une information manque, tu n'en parles pas, et tu ne laisses aucun passage à compléter.

Le numéro donné est celui de l'avis publié au BOAMP : tu écris « avis n° », suivi de ce numéro.

« objet » tient en une ligne. Il cite le numéro de l'avis quand le message s'adresse à l'acheteur.`;

/** Ce que chaque genre demande au modèle. Une phrase d'intention, pas un modèle de lettre : il recopierait le modèle. */
const DEMANDES: Record<GenreDeCourrier, string> = {
  question: "L'entreprise pose à l'acheteur la question décrite plus bas, sur cette consultation. Reformule-la clairement, sans en ajouter d'autre, et demande une réponse écrite.",
  visite: "L'entreprise demande à l'acheteur un rendez-vous pour visiter le site avant de remettre son offre. Si elle indique ses disponibilités plus bas, reprends-les telles quelles.",
  devis:
    "L'entreprise prépare son offre pour ce marché. Elle demande un prix à un fournisseur ou à un sous-traitant, pour ce qui est décrit plus bas. Dis de quel marché il s'agit et ce qui est demandé ; si la date limite du marché est donnée, cite-la et demande une réponse rapide. Ne promets rien.",
  groupement: "L'entreprise propose à une autre entreprise de répondre avec elle à ce marché, selon ce qui est décrit plus bas. Dis de quel marché il s'agit, ce qui est proposé, et propose d'en parler rapidement. Ne promets rien.",
  motifs: "L'offre de l'entreprise pour ce marché n'a pas été retenue. Elle demande à l'acheteur, par écrit, les motifs du rejet de son offre, le nom de l'entreprise retenue et les notes obtenues. Le ton est factuel, sans reproche.",
  relance: "L'entreprise relance l'acheteur, resté sans réponse, sur le point décrit plus bas. Le message est bref et courtois ; il commence par « Nous revenons vers vous au sujet de ».",
};

const propre = (v: string): string => v.replace(/\s+/g, " ").trim();
/** Douze lots nommés au plus : au-delà, la liste noie le message. */
const LOTS_CITES = 12;

/** Ce que le modèle sait du marché : des faits de l'avis — jamais son contact, jamais son texte entier. */
export function faitsDuMarche(annonce: Pick<Annonce, "id" | "objet" | "acheteur" | "jourLimite" | "heureLimite">, dossier: Pick<Dossier, "acheteur" | "reference" | "echeance" | "lots" | "lieu">): string {
  const jour = dossier.echeance?.jour ?? annonce.jourLimite;
  const heure = dossier.echeance ? dossier.echeance.heure : annonce.heureLimite;
  const lots = dossier.lots.map((l) => propre(l.titre)).filter(Boolean);
  return [
    `Objet : ${propre(annonce.objet)}`,
    `Acheteur : ${propre(dossier.acheteur.nom || annonce.acheteur) || "non nommé dans l'avis"}`,
    `Avis BOAMP n° ${annonce.id}`,
    dossier.reference ? `Référence de l'acheteur : ${propre(dossier.reference)}` : "",
    jour ? `Date limite de remise des offres : ${echeanceEnClair({ jour, heure })}` : "",
    lots.length > 0 ? `Lots : ${lots.slice(0, LOTS_CITES).join(" ; ")}${lots.length > LOTS_CITES ? ` ; et ${lots.length - LOTS_CITES} autres` : ""}` : "",
    dossier.lieu ? `Lieu : ${propre(dossier.lieu)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Ce que la personne ajoute de sa main, borné : c'est une précision, pas un texte à faire reformuler en entier. */
export const precisionPropre = (precision: unknown): string => (typeof precision === "string" ? precision.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, PRECISION_MAX) : "");

/** Le message envoyé au modèle. Ce que la personne veut dire vient en DERNIER : c'est la fin que le modèle retient le mieux. */
export function demandeDuCourrier(params: { genre: GenreDeCourrier; faits: string; entreprise: string; precision: string }): string {
  return [
    `--- Le genre de message ---\n${DEMANDES[params.genre]}`,
    `--- Le marché ---\n${params.faits}`,
    `--- L'entreprise qui écrit ---\n${propre(params.entreprise) || "Une entreprise candidate"}`,
    `--- Ce que l'entreprise veut dire ---\n${params.precision || "Rien de plus que ce qui précède."}`,
  ].join("\n\n");
}

const chaine = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.filter((x) => typeof x === "string").join("\n\n") : "");
/** Le modèle écrit parfois du Markdown malgré la consigne : dans un e-mail en texte simple, ses astérisques resteraient. */
const sansMiseEnForme = (v: string): string => v.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/^\s*[-*]\s+/gm, "- ");

/** La réponse du modèle → un objet et un corps, ou `null` si elle n'en porte pas. Les clés voisines qu'il emploie parfois sont acceptées. */
export function lireBrouillon(brut: unknown): { objet: string; corps: string } | null {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return null;
  const o = brut as Record<string, unknown>;
  const corps = sansMiseEnForme(chaine(o.corps ?? o.message ?? o.body ?? o.texte ?? o.contenu))
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((ligne) => ligne.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // Moins de quarante caractères : une formule d'appel sans rien derrière, pas un message.
  if (corps.length < 40) return null;
  // « Objet : … », entre guillemets ou non : le champ le dit déjà.
  const objet = propre(sansMiseEnForme(chaine(o.objet ?? o.sujet ?? o.subject)))
    .replace(/^["«»\s]+|["«»\s]+$/g, "")
    .replace(/^(?:objet|sujet)\s*:\s*/i, "")
    .replace(/^["«»\s]+|["«»\s]+$/g, "");
  return { objet: objet.length > OBJET_MAX ? `${objet.slice(0, OBJET_MAX - 1).trimEnd()}…` : objet, corps: corps.length > CORPS_MAX ? `${corps.slice(0, CORPS_MAX).replace(/\s+\S*$/, "")}…` : corps };
}

const OBJETS_PAR_DEFAUT: Record<GenreDeCourrier, string> = {
  question: "question sur la consultation",
  visite: "demande de visite du site",
  devis: "demande de prix",
  groupement: "proposition de réponse commune",
  motifs: "demande des motifs du rejet de notre offre",
  relance: "relance",
};

/** L'objet que NOUS écrivons quand le modèle n'en rend pas : le numéro de l'avis pour l'acheteur, l'objet du marché pour une autre entreprise. */
export function objetParDefaut(genre: GenreDeCourrier, annonce: Pick<Annonce, "id" | "objet">): string {
  const sujet = OBJETS_PAR_DEFAUT[genre];
  const titre = genreDe(genre)?.destinataire === "acheteur" ? `Avis n° ${annonce.id} — ${sujet}` : `${sujet.charAt(0).toUpperCase()}${sujet.slice(1)} — ${propre(annonce.objet)}`;
  return titre.length > OBJET_MAX ? `${titre.slice(0, OBJET_MAX - 1).trimEnd()}…` : titre;
}

const sansCasse = (v: string): string => propre(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "'").toLowerCase();

/**
 * Le corps, sans la signature que le modèle y met malgré la consigne : le nom de
 * l'entreprise seul sur sa ligne, à la fin (relevé : 10 brouillons sur 18).
 * Notre signature le redira — une fois.
 */
export function sansSignature(corps: string, entreprise: string): string {
  const nom = sansCasse(entreprise);
  const lignes = corps.split("\n");
  while (lignes.length > 1) {
    const derniere = sansCasse(lignes[lignes.length - 1]);
    if (derniere === "" || (nom !== "" && (derniere === nom || derniere === `l'equipe ${nom}` || derniere === `pour ${nom}`))) lignes.pop();
    else break;
  }
  return lignes.join("\n");
}

const ARTICLES: Record<string, string> = { le: "l'avis", du: "de l'avis", au: "à l'avis", ce: "cet avis" };

/**
 * « le marché n° 26-93116 » → « l'avis n° 26-93116 » : ce numéro est celui de
 * l'avis au BOAMP, pas celui d'un marché. L'article suit — « du marché » devient
 * « de l'avis », pas « du avis ».
 */
export function numeroDAvis(texte: string, id: string): string {
  const numero = id.replace("-", "[-‑]");
  return texte.replace(new RegExp(`\\b(?:(le|du|au|ce)\\s+)?(march[ée])(?: BOAMP)? n° ?${numero}`, "gi"), (_tout, article: string | undefined, mot: string) => {
    if (!article) return `${/^M/.test(mot) ? "Avis" : "avis"} n° ${id}`;
    const remis = ARTICLES[article.toLowerCase()];
    return `${/^[A-Z]/.test(article) ? remis.charAt(0).toUpperCase() + remis.slice(1) : remis} n° ${id}`;
  });
}

/** Le corps, suivi de qui écrit. La formule de politesse est celle du modèle ; le nom est le nôtre — il n'est jamais parti chez lui. */
export function signer(corps: string, personne: string, entreprise: string): string {
  const signature = [propre(personne), propre(entreprise)].filter(Boolean).join("\n");
  const sans = sansSignature(corps, entreprise);
  return signature ? `${sans}\n\n${signature}` : sans;
}

const MOIS = "janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre";
// « article R. 2181-3 », « art. L2141-1 » : la référence à un texte de loi, et la même avec son numéro entier.
const ARTICLE = /\b(?:articles?|art\.)\s+[LRD]\.?\s?\d/i;
const ARTICLE_ENTIER = /\b(?:articles?|art\.)\s+[LRD]\.?\s?[\d-]+/gi;
const sansAccent = (v: string): string => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Les nombres d'au moins quatre chiffres d'un texte, écrits d'un bloc ou avec des espaces entre les milliers. */
function grandsNombres(texte: string): string[] {
  return [...texte.matchAll(/\d(?:[\d   ]*\d)?/g)].map((m) => m[0].replace(/\D/g, "")).filter((n) => n.length >= 4);
}

/** « 12 h », « 12h30 », « 12:00 » → « 12:00 », « 12:30 » : la même heure sous ses écritures. */
function heures(texte: string): string[] {
  return [...texte.matchAll(/\b(\d{1,2})\s?(?:h|heures?|:)\s?(\d{2})?(?!\d)/gi)].filter((m) => Number(m[1]) < 24).map((m) => `${Number(m[1])}:${m[2] ?? "00"}`);
}

/** « 19 novembre », « 1er mars » → « 19 novembre », « 1 mars », sans accents. */
function jours(texte: string): string[] {
  return [...sansAccent(texte).matchAll(new RegExp(`\\b(\\d{1,2})(?:er)?\\s+(${sansAccent(MOIS)})\\b`, "g"))].map((m) => `${Number(m[1])} ${m[2]}`);
}

// Ce qu'une entreprise dit d'elle-même pour se vendre : « spécialisée dans… », « notre expertise », « nos références ».
// Le modèle n'en sait rien : s'il l'écrit, il l'a inventé. Le possessif compte — « la référence de l'acheteur » n'en est pas.
const QUALITE = /\b(?:sp[ée]cialis[ée]e?s?\s+(?:dans|en)|(?:notre|nos)\s+(?:expertise|savoir-faire|exp[ée]rience|r[ée]f[ée]rences?|comp[ée]tences?|sp[ée]cialit[ée]s?))(?![A-Za-zÀ-ÿ])/gi;
/** Le mot qui porte la qualité, réduit à son début : « spécialisée dans » et « spécialisés en » disent la même chose. */
const racineDeQualite = (q: string): string => sansCasse(q).replace(/^(?:notre|nos)\s+/, "").replace(/\s+(?:dans|en)$/, "").slice(0, 8);
const lotsCites = (texte: string): string[] => [...new Set([...texte.matchAll(/\blots?\s+(?:n°\s*)?(\d{1,2})\b/gi)].map((m) => String(Number(m[1]))))];

/**
 * Ce que le brouillon affirme et que ni l'avis ni la personne n'ont écrit.
 * `faits` : ce qu'on a donné au modèle sur le marché ; `precision` : ce que la
 * personne a tapé ; `lots` : combien de lots le marché compte.
 *
 * Rien n'est retiré du brouillon : chaque constat est une phrase pour l'écran,
 * qui la montre au-dessus du texte — « à relire avant d'envoyer ».
 */
export function aVerifier(corps: string, contexte: { faits: string; precision: string; lots?: number }): string[] {
  const sources = `${contexte.faits}\n${contexte.precision}`;
  const constats: string[] = [];
  const dits = { nombres: new Set(grandsNombres(sources)), heures: new Set(heures(sources)), jours: new Set(jours(sources)), dates: sansAccent(sources) };

  // Le numéro d'un article de loi est signalé avec l'article, pas une seconde fois comme « un nombre ».
  const nombres = [...new Set(grandsNombres(corps.replace(ARTICLE_ENTIER, " ")).filter((n) => !dits.nombres.has(n)))];
  if (nombres.length > 0) constats.push(`Un nombre qui n'est ni dans l'avis ni dans votre texte : ${nombres.join(", ")}.`);

  const dates = [...new Set([...jours(corps).filter((j) => !dits.jours.has(j)), ...[...corps.matchAll(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g)].map((m) => m[0]).filter((d) => !dits.dates.includes(d))])];
  if (dates.length > 0) constats.push(`Une date qui n'est ni dans l'avis ni dans votre texte : ${dates.join(", ")}.`);

  const horaires = [...new Set(heures(corps).filter((h) => !dits.heures.has(h)))];
  if (horaires.length > 0) constats.push(`Une heure qui n'est ni dans l'avis ni dans votre texte : ${horaires.map((h) => h.replace(":", " h ")).join(", ")}.`);

  if (ARTICLE.test(corps) && !ARTICLE.test(sources)) constats.push("Un article de loi est cité : vérifiez-le avant d'envoyer.");

  const aCompleter = [...new Set([...corps.matchAll(/\[[^\]\n]{1,60}\]/g)].map((m) => m[0]))];
  if (aCompleter.length > 0) constats.push(`Des passages restent à compléter : ${aCompleter.join(", ")}.`);

  // Une qualité prêtée à l'entreprise (« spécialisée dans… », « notre expertise ») que la personne n'a pas écrite.
  const dites = sansCasse(contexte.precision);
  const qualites = [...new Set([...corps.matchAll(QUALITE)].map((m) => propre(m[0]).toLowerCase()))].filter((q) => !dites.includes(racineDeQualite(q)));
  if (qualites.length > 0) constats.push(`Le brouillon parle de votre entreprise (« ${qualites.join(" », « ")} ») : vous ne l'aviez pas écrit.`);

  // Un lot nommé alors que la personne n'en a nommé aucun — sauf si le brouillon les cite TOUS : ce n'est alors pas un choix.
  const choisis = lotsCites(corps).filter((l) => !lotsCites(contexte.precision).includes(l));
  if (choisis.length > 0 && lotsCites(corps).length < (contexte.lots ?? Number.POSITIVE_INFINITY)) constats.push(`Le brouillon cite le lot ${choisis.join(", ")} : vous n'aviez pas dit lequel vous intéresse.`);
  return constats;
}

export async function redigerCourrier(params: {
  genre: GenreDeCourrier;
  annonce: Annonce;
  dossier: Dossier;
  /** Ce que la personne a tapé — déjà borné (`precisionPropre`). */
  precision: string;
  /** Le nom de l'entreprise : il part au modèle. */
  entreprise: string;
  /** Le nom de la personne : il ne part PAS au modèle, il signe après lui. */
  personne: string;
  tenantId: string;
  userId: string;
}): Promise<Brouillon> {
  const faits = faitsDuMarche(params.annonce, params.dossier);
  const shield = new PiiShield();
  let rendu: string;
  try {
    const resultat = await callLlm({
      niveau: NIVEAU,
      messages: [
        { role: "system", content: CONSIGNE },
        { role: "user", content: demandeDuCourrier({ genre: params.genre, faits, entreprise: params.entreprise, precision: params.precision }) },
      ],
      temperature: 0.2,
      json: true,
      timeoutMs: DELAI_MS,
      shield,
      feature: "marches",
      tenantId: params.tenantId,
      userId: params.userId,
    });
    rendu = shield.unmask(resultat.maskedContent);
  } catch (err) {
    if (err instanceof PiiLeakBlockedError) throw new CourrierImpossible("Brouillon interrompu : une donnée personnelle de votre texte n'a pas pu être protégée avant l'envoi.");
    if (err instanceof LlmEgressError) throw new CourrierImpossible("L'assistant n'a pas répondu. Réessayez dans un instant.", true);
    throw err;
  }

  const lu = lireBrouillon(extraireJson(rendu));
  if (!lu) throw new CourrierImpossible("L'assistant n'a pas rendu de brouillon lisible. Réessayez.", true);
  const objet = numeroDAvis(lu.objet, params.annonce.id);
  const corps = numeroDAvis(lu.corps, params.annonce.id);
  return {
    objet: objet || objetParDefaut(params.genre, params.annonce),
    corps: signer(corps, params.personne, params.entreprise),
    // Contrôlé contre ce qu'on lui a donné — et sur SON texte : la signature est la nôtre.
    aVerifier: aVerifier(`${objet}\n${sansSignature(corps, params.entreprise)}`, { faits, precision: params.precision, lots: params.dossier.lots.length }),
  };
}
