import "server-only";

import { callLlm, LlmEgressError, PiiLeakBlockedError } from "@/lib/llm/egress";
import { PiiShield } from "@/lib/privacy/pii";
import { echeanceEnClair, familleCourte } from "@/lib/marches/affichage";
import type { Annonce } from "@/lib/marches/annonce";
import { sansLeContact } from "@/lib/marches/contact";
import { lireDossier } from "@/lib/marches/dossier";
import { nomDuDepartement } from "@/lib/marches/referentiel";
import type { ResumeDAvis } from "@/lib/marches/resume-type";
import { echeanceEcrite, preparerLeCorps } from "@/lib/marches/texte-annonce";

/**
 * Le résumé d'un avis, pour décider en une minute s'il vaut le dossier.
 *
 * ── Ce qu'on demande au modèle ──────────────────────────────────────────────
 *
 * Six rubriques, toujours les mêmes, dans des mots de chantier : de quoi il
 * s'agit, les lots, comment l'offre sera jugée, ce qu'il faut remettre, les
 * dates, et ce qui mérite qu'on s'y arrête. Du JSON, relu champ par champ :
 * l'écran n'affiche que ce qu'il attend.
 *
 * ── Ce qu'on lui interdit ───────────────────────────────────────────────────
 *
 * D'inventer. Un avis ne dit pas toujours le montant ni la durée ; un résumé
 * qui les « estime » ferait prendre une décision sur un chiffre que personne
 * n'a écrit. Ce qui n'est pas dans l'avis reste vide, et l'écran le montre
 * vide. L'avis officiel fait foi — le lien est toujours à côté.
 */

/** Un résumé = un échange avec le modèle sur un texte long : le prix d'un échange du paramétrage assisté. */
export const CREDITS_RESUME = 2;
const NIVEAU = "moyen" as const;
// Mesuré le 12/10/2026 sur le vrai modèle : 20 à 38 s pour un avis de 5 000 à 16 000 caractères. Sous 45 s, un
// avis long tombait en « n'a pas répondu » alors que la réponse arrivait.
const DELAI_MS = 80_000;


export class ResumeImpossible extends Error {
  /** Vrai quand un nouvel essai peut réussir (modèle saturé, délai dépassé). */
  readonly transitoire: boolean;

  constructor(message: string, transitoire = false) {
    super(message);
    this.name = "ResumeImpossible";
    this.transitoire = transitoire;
  }
}

/**
 * Redit APRÈS le texte de l'avis. Relevé sur le vrai modèle : la consigne seule
 * ne l'empêchait pas d'ajouter « offre technique et financière détaillée » ou
 * « pas de visite des lieux exigée » à un avis qui n'en disait rien.
 *
 * ⚠️  Aucun exemple de ce qu'il ne faut pas écrire : un premier rappel citait
 *     « visite » et « groupement » — le modèle les a aussitôt repris (« Pas de
 *     visite exigée », « Pas de groupement imposé »).
 */
const RAPPEL = `--- Rappel ---
N'écris que ce qui figure dans l'avis ci-dessus. Si l'avis ne dit rien d'un point, la liste reste vide.
Tu ne dis jamais ce que l'avis n'exige PAS ou ne mentionne PAS : seulement ce qu'il demande, impose ou interdit.`;

/** Ce que l'écran affiche en tête de « À surveiller » quand l'avis était trop long pour être lu en entier. */
export const AVIS_COUPE = "Avis très long : la fin n'a pas été lue. Ouvrez l'avis officiel pour les derniers lots.";

const CONSIGNE = `Tu résumes un avis de marché public français pour le dirigeant d'une petite entreprise, qui doit décider s'il y répond.

Comment lire l'avis :
- Il t'est donné en lignes « étiquette : valeur », tirées du formulaire officiel. Les étiquettes et certains codes sont en anglais.
- « — Lot … — » ouvre ce qui est propre à un lot. « — Commun à tous les lots — » vaut pour chacun d'eux.
- « Critère d'attribution : … » donne un critère de jugement des offres, avec son poids s'il est écrit.
- La plupart des lignes reprennent les mots du formulaire officiel. Un code resté en anglais porte le nom de sa liste entre parenthèses : ne l'interprète que si son sens est évident, sinon ignore-le.

Règles :
- Tu n'utilises QUE ce qui est écrit dans l'avis. Tu n'estimes rien, tu ne complètes rien.
- Une information absente de l'avis donne une chaîne vide ou une liste vide. Tu n'écris jamais « non précisé », et tu ne remplis pas une liste avec des généralités.
- Tu ne dis pas si le délai de réponse est court ou long : l'écran affiche déjà les jours restants.
- Des phrases courtes, des mots simples, en français. Pas de jargon juridique, pas de code du formulaire.
- Tu ne cites aucun nom de personne, aucune adresse e-mail, aucun numéro de téléphone.
- Au plus six éléments par liste — sauf « lots », qui les donne tous — et vingt-cinq mots au plus par élément.

Réponds par un objet JSON, et rien d'autre. Chaque valeur est une CHAÎNE ou une liste de CHAÎNES : jamais un objet, jamais un nombre seul.
{
  "enBref": "deux phrases : ce qui est demandé, et pour qui",
  "lots": ["un lot par élément : son titre, puis son montant et sa durée s'ils sont écrits ; liste vide si le marché n'a qu'un lot"],
  "criteres": ["un critère de jugement par élément, avec son poids s'il est écrit ; nomme le lot quand les critères changent d'un lot à l'autre"],
  "aRemettre": ["les pièces et conditions pour candidater : formulaires, références, qualifications, échantillons, visite…"],
  "dates": ["une date par élément, suivie de ce qu'elle marque"],
  "montant": "le montant ou la fourchette de l'ensemble du marché, tel qu'écrit ; vide s'il n'est donné que lot par lot, ou pas du tout",
  "duree": "la durée du marché ou le délai d'exécution, tel qu'écrit ; vide s'il n'est pas donné",
  "aSurveiller": ["ce qui change la décision de répondre : visite obligatoire, échantillons, groupement imposé, variantes interdites ou exigées, reconduction…"]
}`;

/**
 * Ce qu'un modèle met dans une case qu'on voulait en une phrase.
 *
 * ⚠️  Malgré la consigne, le vrai modèle rend des OBJETS (relevé le 12/10/2026
 *     sur le premier avis essayé) : un lot en `{ "numéro": "Lot 1", "objet": … }`,
 *     une date en `{ "date": …, "marque": … }`, le montant en `{ "Lot 1": … }`.
 *     Une relecture qui n'acceptait que des chaînes affichait un résumé sans
 *     lots, sans dates et sans montant — alors que tout y était.
 *
 * Dans une LISTE, les clés d'un objet sont des noms de champs : on garde les
 * valeurs (« Lot 1 : Infrastructure »). Dans un champ SEUL, les clés disent
 * quelque chose (« Lot 1 », « Lot 2 ») : on les garde.
 */
function enPhrase(v: unknown, avecLesCles: boolean): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return v.map((x) => enPhrase(x, avecLesCles)).filter(Boolean).join(" ; ");
  if (!v || typeof v !== "object") return "";
  const paires = Object.entries(v as Record<string, unknown>)
    .map(([cle, x]) => [cle, enPhrase(x, avecLesCles).trim()] as const)
    .filter(([, x]) => x);
  // Une seule clé n'apprend rien : `{ "fr": "…" }` (relevé) donnerait « fr : La ville de… » en tête du résumé.
  return avecLesCles && paires.length > 1 ? paires.map(([cle, x]) => `${cle} : ${x}`).join(" ; ") : paires.map(([, x]) => x).join(" : ");
}

/**
 * « Non précisé » n'est pas une information. La consigne l'interdit ; le vrai
 * modèle l'écrit quand même (« Critère d'attribution non précisé dans l'avis »,
 * relevé le 12/10/2026). Une rubrique vide se tait à l'écran — c'est mieux
 * qu'une ligne qui a l'air d'un renseignement.
 */
const NE_DIT_RIEN = /\bnon\s+(?:pr[ée]cis|communiqu|sp[ée]cifi|renseign|indiqu|mentionn|d[ée]fini|fourni|disponible)/i;

// Un nombre SEUL ne dit rien (« 3 » : un lot ? un montant ?) : il ne s'affiche pas. Dans un objet, il reste à sa place.
// L'écran écrit du texte, pas du Markdown : « **obligatoirement dématérialisé** » y montrerait ses astérisques.
const nu = (v: string): string =>
  v
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)\s]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
const phrase = (v: unknown, max: number): string => (typeof v === "number" ? "" : nu(enPhrase(v, true)).slice(0, max));
/** Un champ seul qui ne fait que dire son absence est rendu vide. */
const renseignement = (v: unknown, max: number): string => (NE_DIT_RIEN.test(phrase(v, max)) ? "" : phrase(v, max));
const element = (v: unknown): string => (typeof v === "number" ? "" : nu(enPhrase(v, false)).replace(/^[-•–]\s+/, "").slice(0, 400));

/**
 * « Pas de visite exigée », « Aucun groupement imposé » : ce que l'avis ne
 * demande pas. Relevé sur le vrai modèle — quatre avis, onze lignes de ce
 * genre, la plupart sans rien dans l'avis pour les fonder. Ce qu'il faut
 * remettre et ce qu'il faut surveiller sont des choses qui EXISTENT : une ligne
 * qui commence par une absence n'y a pas sa place. « Variantes interdites »,
 * qui dit une règle, reste.
 */
const DIT_UNE_ABSENCE = /^(?:pas\s+d[e']|aucune?\b|sans\b)/i;
const presentes = (lignes: string[]): string[] => lignes.filter((l) => !DIT_UNE_ABSENCE.test(l));
// Une liste d'un seul élément est parfois rendue sans ses crochets.
const phrases = (v: unknown, n: number): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" || (v && typeof v === "object") ? [v] : [])
    .map(element)
    .filter((e) => e && !NE_DIT_RIEN.test(e))
    .slice(0, n);

/** Ce que le modèle a rendu, ramené à ce que l'écran affiche. `null` s'il n'a rien rendu d'utilisable. */
export function lireResume(brut: unknown): ResumeDAvis | null {
  if (!brut || typeof brut !== "object") return null;
  const o = brut as Record<string, unknown>;
  const resume: ResumeDAvis = {
    enBref: phrase(o.enBref, 700),
    lots: phrases(o.lots, 30),
    criteres: phrases(o.criteres, 12),
    aRemettre: presentes(phrases(o.aRemettre, 16)),
    dates: phrases(o.dates, 10),
    montant: renseignement(o.montant, 400),
    duree: renseignement(o.duree, 400),
    aSurveiller: presentes(phrases(o.aSurveiller, 10)),
  };
  return resume.enBref ? resume : null;
}

const sansEspaces = (t: string): string => t.replace(/[\s\u00a0\u202f]/g, "");

/**
 * Ce que le résumé affirme, confronté à ce qui est PARTI au modèle.
 *
 * Une consigne ne suffit pas à empêcher un modèle d'inventer ; deux choses se
 * vérifient sans lui, et ce sont celles sur lesquelles on décide :
 *
 *   • les CRITÈRES de jugement. Relevé le 12/10/2026 : pour un avis qui n'en
 *     écrivait aucun, le vrai modèle a rendu « Critère d'attribution : prix ».
 *     Si rien, dans ce qui est parti, ne porte une étiquette de critère, la
 *     rubrique est vidée ;
 *
 *   • les MONTANTS. Tout nombre de quatre chiffres ou plus (une année mise à
 *     part) doit se retrouver dans l'avis. Un lot ou un montant qui en cite un
 *     autre n'est pas affiché ;
 *
 *   • le montant D'ENSEMBLE. Relevé : « 2 400 000 € HT maximum pour l'ensemble
 *     des lots » — le plafond du seul lot 1, d'un marché qui en compte trois.
 *     Quand l'avis est découpé en lots, le montant d'ensemble doit être écrit
 *     AVANT eux ; un chiffre qui n'existe que dans un lot reste dans ce lot.
 *
 * ⚠️  Ce contrôle retire, il ne corrige pas : un résumé auquel il manque une
 *     ligne se complète sur l'avis officiel ; une ligne fausse ne se voit pas.
 */
export function fonder(resume: ResumeDAvis, source: string): ResumeDAvis {
  const serre = sansEspaces(source);
  const sansPoints = serre.replace(/(\d)\.(?=\d)/g, "$1");
  // Le nombre ENTIER : « 240000 » n'est pas dans « 2400000 », même s'il en est un morceau.
  const porte = (ou: string, n: string): boolean => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(ou);
  const dans = (ou: string, ouSansPoints: string) => (ligne: string): boolean =>
    (sansEspaces(ligne).match(/\d{4,}/g) ?? []).every((n) => /^(?:19|20)\d\d$/.test(n) || porte(ou, n) || porte(ouSansPoints, n));
  const montantsFondes = dans(serre, sansPoints);
  // Ce qui précède le premier lot (« — Lot 1 : … — », « — Commun à tous les lots — ») : l'avis dans son ensemble.
  const ensemble = sansEspaces(source.split(/\n— [^\n]* —(?:\n|$)/)[0]);
  const fondeSurLEnsemble = dans(ensemble, ensemble.replace(/(\d)\.(?=\d)/g, "$1"));
  // Une ÉTIQUETTE qui parle de critère : « Critère d'attribution : », « procedure › criteresAttrib : », « criteres : ».
  const parleDeCriteres = /(?:^|\n)[^\n:]*crit[eè]re[^\n:]*:/i.test(source);
  return {
    ...resume,
    lots: resume.lots.filter(montantsFondes),
    criteres: parleDeCriteres ? resume.criteres.filter(montantsFondes) : [],
    montant: fondeSurLEnsemble(resume.montant) ? resume.montant : "",
  };
}

/** Le premier objet JSON d'une réponse de modèle, qui l'entoure parfois de texte ou de balises. `null` s'il n'y en a pas de lisible. */
export function extraireJson(texte: string): unknown {
  const debut = texte.indexOf("{");
  const fin = texte.lastIndexOf("}");
  if (debut === -1 || fin <= debut) return null;
  try {
    return JSON.parse(texte.slice(debut, fin + 1));
  } catch {
    return null;
  }
}

/**
 * L'en-tête que nous écrivons nous-mêmes : ce que la liste sait déjà de l'avis.
 *
 * ⚠️  La date limite est celle que l'avis ÉCRIT (`ecrite`, lue dans son corps),
 *     en toutes lettres : c'est la seule ligne qui ne pardonne pas. Le champ de
 *     la liste est faux d'une heure pour un avis européen sur trois, et son
 *     écriture brute (« 2026-11-13T11:00:00.000Z ») ferait écrire « 11 h » au
 *     modèle pour un dépôt à midi. Sans date dans le corps, on dit ce que la
 *     liste sait — le jour, et l'heure seulement quand elle est sûre.
 */
export function enTete(annonce: Annonce, ecrite: { jour: string | null; heure: string | null } | null = null): string {
  const echeance = ecrite ?? { jour: annonce.jourLimite, heure: annonce.heureLimite };
  const limite = echeanceEnClair(echeance);
  return [
    `Objet : ${annonce.objet}`,
    `Acheteur : ${annonce.acheteur}`,
    annonce.departements.length > 0 ? `Départements : ${annonce.departements.map(nomDuDepartement).join(", ")}` : "",
    // « Heure écrite dans l'avis » : celle de l'acheteur — Paris le plus souvent, mais pas en outre-mer.
    limite ? `Date limite de réponse : ${limite}${echeance.heure ? " (heure écrite dans l'avis)" : ""}` : "",
    // « Marchés <90 k€ (MAPA) » : le vrai modèle a lu le sigle comme « réservé aux petites entreprises ». On l'écrit sans.
    annonce.famille ? `Catégorie : ${familleCourte(annonce.famille)}` : "",
    annonce.procedure ? `Procédure : ${annonce.procedure}` : "",
    annonce.descripteurs.length > 0 ? `Mots-clés : ${annonce.descripteurs.map((d) => d.libelle).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function resumerAvis(params: { annonce: Annonce; corps: unknown; tenantId: string; userId: string }): Promise<ResumeDAvis> {
  const prepare = preparerLeCorps(params.corps);
  // Le contact que l'avis désigne n'a rien à faire chez le modèle — y compris quand l'acheteur redit son nom dans une phrase libre.
  const texte = sansLeContact(prepare.texte, lireDossier(params.corps).contact);
  const coupe = prepare.coupe;
  if (texte.length < 80) throw new ResumeImpossible("Cet avis n'a pas de texte à résumer : ouvrez-le sur le site du BOAMP.");

  const tete = enTete(params.annonce, echeanceEcrite(params.corps));
  const shield = new PiiShield();
  let rendu: string;
  try {
    const resultat = await callLlm({
      niveau: NIVEAU,
      messages: [
        { role: "system", content: CONSIGNE },
        { role: "user", content: `${tete}\n\n--- Texte de l'avis ---\n${texte}\n\n${RAPPEL}` },
      ],
      temperature: 0,
      json: true,
      timeoutMs: DELAI_MS,
      shield,
      feature: "marches",
      tenantId: params.tenantId,
      userId: params.userId,
    });
    rendu = shield.unmask(resultat.maskedContent);
  } catch (err) {
    if (err instanceof PiiLeakBlockedError) throw new ResumeImpossible("Résumé interrompu : une donnée personnelle de l'avis n'a pas pu être protégée avant l'envoi.");
    if (err instanceof LlmEgressError) throw new ResumeImpossible("L'assistant n'a pas répondu. Réessayez dans un instant.", true);
    throw err;
  }

  const lu = lireResume(extraireJson(rendu));
  if (!lu) throw new ResumeImpossible("L'assistant n'a pas rendu de résumé lisible. Réessayez.", true);
  const resume = fonder(lu, `${tete}\n${texte}`);
  // Dit par NOUS, pas par le modèle : qu'il ait lu la marque de coupe ou non, la personne doit le savoir.
  return coupe ? { ...resume, aSurveiller: [AVIS_COUPE, ...resume.aSurveiller] } : resume;
}
