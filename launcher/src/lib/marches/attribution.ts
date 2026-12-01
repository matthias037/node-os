import { identifiantValide, urlDeLAvis } from "@/lib/marches/annonce";
import { champ, chemin, enListe, estArbre, nombreEnClair, propre, texteDe, tous, valeurDe } from "@/lib/marches/arbre";
import { formulaireDe } from "@/lib/marches/formulaires";
import { titreDuLot } from "@/lib/marches/texte-annonce";

/**
 * Le RÉSULTAT d'un marché, lu dans son avis d'attribution : qui l'a emporté, à
 * quel prix, contre combien d'offres.
 *
 * ── Pourquoi lire le corps ──────────────────────────────────────────────────
 *
 * La liste du BOAMP a un champ `titulaire`. Relevé le 12/10/2026 : il est VIDE
 * dans 25 résultats sur 36 (menuiserie, Calvados, deux ans), et jamais rempli
 * pour un avis national. Le nom de l'entreprise retenue est alors dans le corps
 * de l'avis — ou nulle part. Le prix et le nombre d'offres, eux, n'existent que
 * dans le corps.
 *
 * ── Deux formes ─────────────────────────────────────────────────────────────
 *
 *   • européen (`ContractAwardNotice`) : une chaîne de renvois. Le résultat
 *     d'un lot (`LotResult`) désigne l'offre retenue (`LotTender`), qui porte
 *     son montant et désigne son auteur (`TenderingParty`), qui désigne une ou
 *     plusieurs organisations (`Tenderer`), nommées ailleurs dans l'avis ;
 *   • national (`attribution › attributionMarche`) : un TEXTE LIBRE. Relevé sur
 *     200 avis : près d'un sur deux suit le gabarit d'une plateforme —
 *
 *         Nombre d'offres reçues : 3
 *         Date d'attribution : 12/09/26
 *         Marché n° : 2026-014
 *         <l'entreprise, son adresse>
 *         Montant Ht  : 184 500,00 Euros
 *
 *     — répété pour chaque marché conclu. Ce gabarit-là est lu, ligne pour
 *     ligne ; quelques autres écrivent « Nom du titulaire : … ». Tout le reste
 *     est rendu TEL QUEL : découper une phrase libre ferait dire à l'avis ce
 *     qu'il n'écrit pas.
 *
 * ⚠️  UN CHAMP VIDE EST UN CHAMP QUE L'AVIS N'ÉCRIT PAS. Un lot « sans suite »
 *     n'a pas de titulaire ; un accord-cadre n'a souvent qu'un plafond.
 *
 * ⚠️  Ce sont des données publiques d'entreprises, publiées pour être lues.
 *     Rien n'en est gardé chez nous : c'est relu à la demande.
 *
 * ⚠️  PUR.
 */

export interface LotAttribue {
  /** Le titre du lot ; vide quand le marché n'en a qu'un. */
  titre: string;
  issue: "attribue" | "sans-suite";
  /** Les entreprises retenues, mandataire en tête quand l'avis le désigne. */
  titulaires: string[];
  /** « 184 500 € », « 400 000 € au plus » — vide quand l'avis ne l'écrit pas. */
  montant: string;
  /** Le nombre d'offres reçues, quand l'avis l'écrit. */
  offres: number | null;
  /** Vrai quand ce nombre ne compte que les offres remises en ligne : l'avis n'écrit pas le total. */
  offresEnLigne: boolean;
}

export interface Attribution {
  lots: LotAttribue[];
  /** Ce qu'un avis national écrit de l'attribution, tel quel. */
  texte: string;
}

export const ATTRIBUTION_VIDE: Attribution = { lots: [], texte: "" };

/** « 184500 » + « EUR » → « 184 500 € ». */
function montantDe(noeud: unknown): string {
  const nombre = texteDe(noeud);
  if (!nombre || !/^\d/.test(nombre)) return "";
  const monnaie = estArbre(noeud) && typeof noeud["@currencyID"] === "string" ? noeud["@currencyID"] : "EUR";
  return `${nombreEnClair(nombre)} ${monnaie === "EUR" ? "€" : monnaie}`;
}

const identifiant = (noeud: unknown): string => texteDe(champ(noeud, "ID"));
const sansDouble = (liste: readonly string[]): string[] => [...new Set(liste.filter(Boolean))];

function attributionEuropeenne(corps: unknown): Attribution {
  const avis = estArbre(corps) ? Object.values(corps as Record<string, unknown>).map((v) => (estArbre(v) ? Object.values(v)[0] : undefined))[0] : undefined;
  const resultat = tous(avis, "NoticeResult")[0];
  if (!estArbre(avis) || !estArbre(resultat)) return ATTRIBUTION_VIDE;

  // Les noms : chaque organisation de l'avis, par son identifiant (« ORG-0003 »).
  const noms = new Map<string, string>();
  for (const organisation of tous(avis, "Organization")) {
    const societe = champ(organisation, "Company");
    const id = texteDe(chemin(societe, "PartyIdentification", "ID"));
    const nom = valeurDe(chemin(societe, "PartyName", "Name"));
    if (id && nom) noms.set(id, nom);
  }

  // Qui a remis quoi : une offre désigne son auteur, qui désigne ses membres — le mandataire d'abord.
  const membres = new Map<string, string[]>();
  for (const parti of enListe(champ(resultat, "TenderingParty"))) {
    const soumissionnaires = enListe(champ(parti, "Tenderer")).filter(estArbre);
    const mandataireDAbord = [...soumissionnaires].sort((a, b) => Number(texteDe(champ(b, "GroupLeadIndicator")) === "true") - Number(texteDe(champ(a, "GroupLeadIndicator")) === "true"));
    membres.set(identifiant(parti), mandataireDAbord.map((s) => noms.get(identifiant(s)) ?? ""));
  }
  const offres = new Map<string, { auteurs: string[]; montant: string }>();
  for (const offre of enListe(champ(resultat, "LotTender"))) {
    offres.set(identifiant(offre), { auteurs: membres.get(texteDe(chemin(offre, "TenderingParty", "ID"))) ?? [], montant: montantDe(chemin(offre, "LegalMonetaryTotal", "PayableAmount")) });
  }

  const lotsDeLAvis = enListe(champ(avis, "ProcurementProjectLot"));
  const titres = new Map(lotsDeLAvis.map((lot, rang) => [identifiant(lot), titreDuLot(lot, rang)] as const));
  const alloti = lotsDeLAvis.length > 1;

  const lots: LotAttribue[] = [];
  for (const resultatDuLot of enListe(champ(resultat, "LotResult"))) {
    const code = texteDe(champ(resultatDuLot, "TenderResultCode"));
    // « open-nw » : pas encore de décision. Ce n'est ni un gagnant, ni un abandon.
    if (code !== "selec-w" && code !== "clos-nw") continue;

    const retenues = enListe(champ(resultatDuLot, "LotTender")).map((o) => offres.get(identifiant(o))).filter((o) => o !== undefined);
    const montants = sansDouble(retenues.map((o) => o.montant));
    const plafond = montantDe(chemin(resultatDuLot, "FrameworkAgreementValues", "MaximumValueAmount"));
    // Plusieurs offres retenues, plusieurs montants : aucun n'est « le » montant du lot.
    const montant = montants.length === 1 ? montants[0] : plafond ? `${plafond} au plus` : "";

    // « tenders » : toutes les offres reçues. À défaut, « t-esubm » : celles remises en ligne — un autre nombre, et on le dit.
    const statistiques = enListe(champ(resultatDuLot, "ReceivedSubmissionsStatistics"));
    const compte = (code: string) => statistiques.find((s) => texteDe(champ(s, "StatisticsCode")) === code);
    const recues = compte("tenders") ?? compte("t-esubm");
    const nombre = Number(texteDe(champ(recues, "StatisticsNumeric")));
    const lisible = recues !== undefined && texteDe(champ(recues, "StatisticsNumeric")) !== "" && Number.isInteger(nombre) && nombre >= 0;

    lots.push({
      titre: alloti ? (titres.get(texteDe(chemin(resultatDuLot, "TenderLot", "ID"))) ?? "") : "",
      issue: code === "selec-w" ? "attribue" : "sans-suite",
      titulaires: code === "selec-w" ? sansDouble(retenues.flatMap((o) => o.auteurs)) : [],
      montant: code === "selec-w" ? montant : "",
      offres: lisible ? nombre : null,
      offresEnLigne: lisible && compte("tenders") === undefined,
    });
  }
  return { lots, texte: "" };
}

/** Un texte libre d'attribution peut faire plusieurs milliers de caractères : le début, et l'avis officiel a la suite. */
const LONGUEUR_DU_TEXTE = 900;

// « Montant Ht  : 184 500,00 Euros » : la casse varie (« HT », « Ht »), et les milliers sont séparés d'une espace insécable.
const GABARIT =
  /(?:Nombre d['’]offres re[çc]ues\s*:\s*(\d{1,4})[^\n]*\n)?(?:Date d['’]attribution\s*:[^\n]*\n)?March[ée] n°\s*:([^\n]*)\n([^\n:]{2,200})\nMontant H\.?T\.?\s*:\s*(\d[\d\s]*(?:[.,]\d+)?)\s*(?:euros?|eur|€)/gi;
const TITULAIRE_NOMME = /^(?:Nom du titulaire|Attributaire|Titulaire)\s*:\s*([^\n]{2,200})$/gim;

function attributionNationale(corps: unknown): Attribution {
  const racine = estArbre(corps) ? Object.values(corps)[0] : undefined;
  const brut = chemin(racine, "attribution", "attributionMarche");
  // Les retours à la ligne structurent ce texte (une ligne par information) : on les garde, on nettoie le reste.
  const texte = (typeof brut === "string" ? brut : valeurDe(brut))
    .split(/\r?\n/)
    .map(propre)
    .filter(Boolean)
    .join("\n");
  if (!texte) return ATTRIBUTION_VIDE;

  // Le gabarit d'une plateforme, un bloc par marché conclu. Les deux premières lignes manquent parfois.
  const lots: LotAttribue[] = [];
  for (const bloc of texte.matchAll(GABARIT)) {
    const [, offres, numero, titulaire, montant] = bloc;
    lots.push({
      titre: numero.trim() ? `Marché n° ${numero.trim()}` : "",
      issue: "attribue",
      titulaires: [titulaire.trim()],
      montant: `${nombreEnClair(montant)} €`,
      offres: offres ? Number(offres) : null,
      offresEnLigne: false,
    });
  }
  // Un autre usage : « Nom du titulaire : … », sans le reste. On n'en tire que les noms.
  if (lots.length === 0) {
    const nommes = sansDouble([...texte.matchAll(TITULAIRE_NOMME)].map((m) => m[1].trim()));
    const recues = /nombre d['’]offres re[çc]ues\s*:\s*(\d{1,4})\b/i.exec(texte);
    if (nommes.length > 0) lots.push({ titre: "", issue: "attribue", titulaires: nommes, montant: "", offres: recues ? Number(recues[1]) : null, offresEnLigne: false });
  }
  return { lots, texte: texte.length > LONGUEUR_DU_TEXTE ? `${texte.slice(0, LONGUEUR_DU_TEXTE).replace(/\s+\S*$/, "")}… (suite dans l'avis)` : texte };
}

/** Le corps d'un avis d'attribution → son résultat. Un corps illisible rend un résultat vide, jamais une erreur. */
export function lireAttribution(corps: unknown): Attribution {
  try {
    const formulaire = formulaireDe(corps);
    return formulaire === "EFORMS" ? attributionEuropeenne(corps) : formulaire === "FNSimple" ? attributionNationale(corps) : ATTRIBUTION_VIDE;
  } catch {
    return ATTRIBUTION_VIDE;
  }
}

/** Les entreprises retenues d'un résultat, tous lots confondus, chacune une fois. */
export const titulairesDe = (attribution: Attribution): string[] => sansDouble(attribution.lots.flatMap((l) => l.titulaires));

/** Un marché attribué, tel que l'écran le montre : de quoi il s'agissait, quand, et ce que l'avis dit de son issue. */
export interface ResultatDeMarche {
  /** L'identifiant de l'avis d'attribution. */
  id: string;
  objet: string;
  /** Le nom sous lequel l'acheteur a publié ce résultat. */
  acheteur: string;
  /** Le jour de parution du résultat, « AAAA-MM-JJ ». */
  date: string;
  url: string;
  lots: LotAttribue[];
  /** Le texte d'un avis national, quand on n'a pas su y lire de lots. */
  texte: string;
}

/** Les champs demandés au BOAMP pour un résultat : la liste, et le corps — c'est lui qui porte le prix et les offres. */
export const CHAMPS_D_UN_RESULTAT = ["idweb", "objet", "nomacheteur", "dateparution", "titulaire", "url_avis", "donnees"] as const;

/**
 * Une ligne de l'API → un résultat, ou `null` si elle n'a ni identifiant ni objet.
 *
 * Le corps d'abord ; quand il ne nomme personne, le champ `titulaire` de la
 * liste — relevé : les deux concordent 31 fois sur 31 quand ils existent tous
 * les deux, mais l'un manque souvent sans l'autre.
 */
export function lireResultat(ligne: unknown): ResultatDeMarche | null {
  const o = (ligne ?? {}) as Record<string, unknown>;
  const id = typeof o.idweb === "string" ? o.idweb.trim() : "";
  const objet = typeof o.objet === "string" ? propre(o.objet) : "";
  if (!identifiantValide(id) || !objet) return null;

  let corps: unknown = null;
  try {
    corps = typeof o.donnees === "string" ? JSON.parse(o.donnees) : (o.donnees ?? null);
  } catch {
    corps = null;
  }
  const attribution = lireAttribution(corps);
  const deLaListe = sansDouble((Array.isArray(o.titulaire) ? o.titulaire : [o.titulaire]).filter((t): t is string => typeof t === "string").map(propre));
  const lots =
    titulairesDe(attribution).length === 0 && deLaListe.length > 0
      ? // Le corps ne nomme personne : ce que la liste en sait — avec le prix et les offres du corps quand il n'a qu'un lot.
        [{ titre: "", issue: "attribue" as const, titulaires: deLaListe, montant: attribution.lots.length === 1 ? attribution.lots[0].montant : "", offres: attribution.lots.length === 1 ? attribution.lots[0].offres : null, offresEnLigne: attribution.lots.length === 1 ? attribution.lots[0].offresEnLigne : false }]
      : attribution.lots;
  const lien = typeof o.url_avis === "string" ? o.url_avis.trim() : "";
  return {
    id,
    objet,
    acheteur: typeof o.nomacheteur === "string" ? propre(o.nomacheteur) : "",
    date: typeof o.dateparution === "string" ? o.dateparution.slice(0, 10) : "",
    // Seul le site officiel est accepté comme destination.
    url: /^https:\/\/www\.boamp\.fr\//.test(lien) ? lien : urlDeLAvis(id),
    lots,
    // Des lots lus : le texte libre n'apprend plus rien, et il alourdit la réponse.
    texte: lots.length > 0 ? "" : attribution.texte,
  };
}

// ── Qui gagne : les entreprises retenues, comptées ──────────────────────────

export interface Gagnant {
  /** Le nom de l'entreprise, tel que le premier résultat l'écrit. */
  nom: string;
  /** Dans combien de résultats elle est retenue pour au moins un lot. */
  marches: number;
  /** Le jour du plus récent, « AAAA-MM-JJ ». */
  dernier: string;
}

// Une forme juridique n'est pas un nom : « Charpentes de l'Orne SARL » et « SARL CHARPENTES DE L'ORNE » sont la même entreprise.
const FORME_JURIDIQUE = /^(?:SARL|SAS|SASU|SA|EURL|EIRL|EI|SCOP|SNC|SCI)$/;

/**
 * De quoi reconnaître la même entreprise sous deux écritures : sans casse, sans
 * accents, sans ponctuation, sans forme juridique — et sans l'adresse qu'un
 * avis national écrit à la suite du nom (« NOM, 3 rue …, 61000 Ville »).
 *
 * ⚠️  Ce n'est PAS un identifiant. Deux entreprises homonymes sont comptées
 *     comme une, et « Dupont Frères » n'est pas rapprochée de « Ets Dupont ».
 *     L'écran dit que ce compte vient des noms, pas d'un registre.
 */
export function cleDEntreprise(nom: string): string {
  return nom
    .split(",")[0]
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    // « S.A.R.L. » est « SARL » : les points d'un sigle ne séparent pas des mots.
    .replace(/\./g, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((mot) => !FORME_JURIDIQUE.test(mot))
    .join(" ");
}

export interface Classement {
  /** Les entreprises le plus souvent retenues, la plus récente d'abord à égalité. */
  gagnants: Gagnant[];
  /** Combien de résultats nomment au moins une entreprise retenue. */
  nommes: number;
  /** Combien n'en nomment aucune (sans suite, texte libre, ou avis muet). */
  muets: number;
}

/**
 * Qui a été retenu, et combien de fois, sur ces résultats.
 *
 * Une entreprise est comptée UNE fois par résultat, quel que soit le nombre de
 * lots qu'elle y emporte : « quatre marchés » veut dire quatre consultations,
 * pas quatre lots de la même.
 */
export function classement(resultats: readonly ResultatDeMarche[], combien = 10): Classement {
  const parCle = new Map<string, Gagnant>();
  let nommes = 0;
  for (const r of resultats) {
    const cles = new Map<string, string>();
    for (const nom of r.lots.flatMap((l) => l.titulaires)) {
      const cle = cleDEntreprise(nom);
      if (cle && !cles.has(cle)) cles.set(cle, propre(nom.split(",")[0]));
    }
    if (cles.size > 0) nommes += 1;
    for (const [cle, nom] of cles) {
      const connu = parCle.get(cle);
      if (connu) {
        connu.marches += 1;
        if (r.date > connu.dernier) connu.dernier = r.date;
      } else parCle.set(cle, { nom, marches: 1, dernier: r.date });
    }
  }
  const gagnants = [...parCle.values()].sort((a, b) => b.marches - a.marches || b.dernier.localeCompare(a.dernier) || a.nom.localeCompare(b.nom, "fr")).slice(0, Math.max(0, combien));
  return { gagnants, nommes, muets: resultats.length - nommes };
}
