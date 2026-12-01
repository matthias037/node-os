import { champ, chemin, enListe, estArbre, estCochee, nombreEnClair, propre, sansDecalage, texteDe, tous, valeurDe } from "@/lib/marches/arbre";
import { JUSTIFICATIONS, formulaireDe, phraseDeCase, phraseDeCode, type Formulaire } from "@/lib/marches/formulaires";
import { echeanceEcrite, lireCritere, lireCriterePondere, titreDuLot, type Critere } from "@/lib/marches/texte-annonce";

/**
 * Le DOSSIER d'un marché : ce que l'avis dit, rangé pour quelqu'un qui doit
 * décider d'y répondre — puis y répondre.
 *
 * ── Pourquoi ────────────────────────────────────────────────────────────────
 *
 * La liste ne montre qu'un titre, un acheteur et une date. Le propriétaire l'a
 * dit le 12/10/2026 : « là j'ai que le nom et la description ». Tout le reste
 * est pourtant dans l'avis — les lots et leurs montants, les critères et leurs
 * poids, les pièces à remettre, où télécharger le dossier de consultation, où
 * déposer l'offre, s'il faut visiter. Ce module le lit, sans modèle : c'est
 * gratuit, immédiat, et ce qu'il affiche est ce que l'avis écrit.
 *
 * ── Trois formulaires, une seule forme ──────────────────────────────────────
 *
 * Européen (`EFORMS`), national (`FNSimple`), adapté (`MAPA`) : trois arbres
 * sans rien de commun. Chacun a sa lecture ; les trois rendent le même
 * `Dossier`. Les champs sont ceux relevés sur 300 avis réels le 12/10/2026, et
 * leurs libellés ceux de boamp.fr (`formulaires.ts`).
 *
 * ⚠️  UN CHAMP VIDE EST UN CHAMP QUE L'AVIS N'ÉCRIT PAS. Rien n'est déduit ni
 *     complété : un avis qui renvoie au règlement de la consultation donne un
 *     dossier pauvre, et l'écran le dit en menant au règlement.
 *
 * ⚠️  LE CONTACT est celui que l'acheteur publie dans l'avis pour ce marché. Il
 *     est lu à la demande et rendu à la personne connectée — jamais gardé chez
 *     nous, jamais envoyé à un modèle (`texte-annonce.ts` l'écarte).
 *
 * ⚠️  PUR : partagé par le serveur, l'écran et les essais.
 */

export interface CritereDuDossier {
  nom: string;
  /** « 40 % », « 30 points » — vide quand l'avis ne pondère pas. */
  poids: string;
  /** Sous-critères, mode de calcul : ce que l'acheteur écrit sous le nom. */
  detail: string;
  /**
   * « prix », « qualité », « coût » : le genre qu'un avis européen donne à son critère. Absent des autres avis. Il
   * nomme le critère quand l'acheteur a écrit sa définition à la place de son nom (tableau de bord, `tableau.ts`).
   */
  type?: string;
}

export interface LotDuDossier {
  titre: string;
  description: string;
  montant: string;
  duree: string;
  lieu: string;
  /** Vide quand les critères sont les mêmes pour tous les lots : ils sont alors dans `Dossier.criteres`. */
  criteres: CritereDuDossier[];
}

export interface ContactDuDossier {
  nom: string;
  fonction: string;
  courriel: string;
  telephone: string;
}

export interface PieceDuDossier {
  libelle: string;
  /** Avec la candidature, ou seulement si l'on est retenu. */
  quand: "candidature" | "attribution";
}

export interface Dossier {
  formulaire: Formulaire;
  /** La référence que l'acheteur donne à sa consultation. */
  reference: string;
  /**
   * L'intitulé que l'avis se donne, ENTIER. La liste du BOAMP n'en garde qu'environ deux cents caractères, coupés en
   * plein mot (`Annonce.objet`) : c'est ici qu'on lit la suite. Vide quand l'avis n'en écrit pas.
   */
  intitule: string;
  description: string;
  /** `siret` : quatorze chiffres (SIRET) ou neuf (SIREN) ; vide quand l'avis n'écrit ni l'un ni l'autre. */
  acheteur: { nom: string; siret: string; adresse: string; site: string };
  contact: ContactDuDossier | null;
  /** Le jour et l'heure limites, tels que l'avis les écrit. */
  echeance: { jour: string; heure: string | null } | null;
  montant: string;
  duree: string;
  lieu: string;
  lots: LotDuDossier[];
  criteres: CritereDuDossier[];
  pieces: PieceDuDossier[];
  /** Les règles du jeu, en phrases : dépôt en ligne, variantes, validité de l'offre… */
  conditions: string[];
  /** Ce que l'avis dit de la visite quand elle est obligatoire ; vide sinon. */
  visite: string;
  dates: { libelle: string; quand: string }[];
  liens: { documents: string; depot: string; profil: string };
  /** Les textes libres de l'avis qui comptent : renseignements complémentaires, renouvellement, options. */
  aSavoir: string[];
}

export const DOSSIER_VIDE: Dossier = {
  formulaire: "inconnu",
  reference: "",
  intitule: "",
  description: "",
  acheteur: { nom: "", siret: "", adresse: "", site: "" },
  contact: null,
  echeance: null,
  montant: "",
  duree: "",
  lieu: "",
  lots: [],
  criteres: [],
  pieces: [],
  conditions: [],
  visite: "",
  dates: [],
  liens: { documents: "", depot: "", profil: "" },
  aSavoir: [],
};

/**
 * Un montant pour une TUILE : le nombre en grand, sa précision en petit.
 * « 2 800 000 € estimés, 4 000 000 € au plus » → « 2 800 000 € », puis
 * « estimés · 4 000 000 € au plus ». Une fourchette reste entière : elle n'a
 * pas UN nombre à mettre en avant.
 */
export function montantEnTuile(montant: string): { valeur: string; precision: string } {
  const m = /^(\d[\d ]*(?:,\d+)? (?:€|[A-Z]{3})) (.+)$/.exec(montant);
  return m ? { valeur: m[1], precision: m[2].replace(", ", " · ") } : { valeur: montant, precision: "" };
}

// ── Les petites aides ───────────────────────────────────────────────────────

const le = (noeud: unknown, cle: string): unknown => tous(noeud, cle)[0];
const t = (noeud: unknown, cle: string): string => valeurDe(le(noeud, cle));
const sansDouble = <T,>(liste: readonly T[]): T[] => [...new Set(liste)];
const ensemble = (...morceaux: (string | undefined | null)[]): string => morceaux.map((m) => propre(m ?? "")).filter(Boolean).join(", ");
/** Un texte libre d'avis peut faire trois mille caractères : on en montre le début, et l'avis officiel a la suite. */
const court = (texte: string, max = 900): string => (texte.length > max ? `${texte.slice(0, max).replace(/\s+\S*$/, "")}… (suite dans l'avis)` : texte);
const adresseWeb = (v: string): string => (/^https?:\/\/\S+$/i.test(v) ? v : "");

/**
 * Le SIRET (14 chiffres) ou le SIREN (9) d'un acheteur, ou rien.
 *
 * ⚠️  La case d'où on le lit ne porte pas toujours un SIRET. Relevé sur 222 avis
 *     européens : 83 y rangent le numéro INTERNE que la plateforme de l'acheteur
 *     lui donne (« 8011 », quatre ou cinq chiffres). Affiché, il se lisait
 *     « SIRET 8011 ». Ce qui n'a pas la forme d'un identifiant d'entreprise
 *     n'en est pas un.
 */
function siretDe(v: string): string {
  const chiffres = v.replace(/[\s.]/g, "");
  return /^\d{14}$/.test(chiffres) || /^\d{9}$/.test(chiffres) ? chiffres : "";
}

/** « 2800000 » + « EUR » → « 2 800 000 € ». */
function montantDe(noeud: unknown): string {
  const nombre = texteDe(noeud);
  if (!nombre || !/^\d/.test(nombre)) return "";
  const monnaie = estArbre(noeud) && typeof noeud["@currencyID"] === "string" ? noeud["@currencyID"] : "EUR";
  return `${nombreEnClair(nombre)} ${monnaie === "EUR" ? "€" : monnaie}`;
}

const euros = (nombre: string): string => (/^\d/.test(nombre) ? `${nombreEnClair(nombre)} €` : "");

/**
 * Le montant d'un marché ou d'un lot européen : ce que l'acheteur ESTIME, et —
 * pour un accord-cadre — le PLAFOND qu'il s'interdit de dépasser. Ce ne sont
 * pas le même nombre, et l'avis écrit l'un, l'autre ou les deux (relevé sur 222
 * avis : 322 estimations, 114 plafonds, dont 30 pour le marché entier).
 */
function montantEuropeen(projet: unknown): string {
  const total = champ(projet, "RequestedTenderTotal");
  const estime = montantDe(champ(total, "EstimatedOverallContractAmount"));
  const maximum = montantDe(le(total, "FrameworkMaximumAmount"));
  // Le même nombre aux deux endroits : c'est le plafond qu'on dit — lui engage, l'estimation non.
  return estime && maximum && estime !== maximum ? `${estime} estimés, ${maximum} au plus` : maximum ? `${maximum} au plus` : estime ? `${estime} estimés` : "";
}

/** « 2026-11-19+01:00 » → « 19/11/2026 » ; une date illisible est rendue telle quelle. */
function jourEnClair(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(sansDecalage(v));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}

const critereDe = (c: Critere | null): CritereDuDossier | null =>
  c ? { nom: court(c.nom, 200), poids: c.poids, detail: court([c.detail, c.calcul].filter(Boolean).join(" — "), 600), ...(c.type ? { type: c.type } : {}) } : null;
const estUnCritere = (c: CritereDuDossier | null): c is CritereDuDossier => c !== null;
const memes = (a: readonly CritereDuDossier[], b: readonly CritereDuDossier[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * « FRD22 - Seine-Maritime, Le Havre » → « Seine-Maritime, Le Havre ».
 *
 * Un avis national écrit son lieu d'exécution derrière le code européen de la zone (NUTS) : « FR », un caractère
 * pour la grande région, puis un ou deux chiffres. Ce code ne dit rien à personne ; le nom qui le suit suffit. Un lieu
 * qui n'est QUE ce code est gardé tel quel — mieux vaut un code qu'une ligne vide.
 *
 * ⚠️  La forme du code, pas « des capitales devant un tiret » : « CHU - Rouen » ou « ZA - Les Hauts » sont des lieux.
 */
export const sansCodeDeZone = (lieu: string): string => lieu.replace(/^FR[A-Z0-9][0-9]{0,2}\s*[-–—:]\s*(?=\S)/, "");

/**
 * Le titre d'un lot tient en une ligne. Un acheteur y écrit parfois tout son
 * cahier des charges (relevé : 300 caractères) : on en garde le début, et le
 * texte entier descend dans la description.
 */
function titreEtDescription(titre: string, description: string): { titre: string; description: string } {
  if (titre.length <= 140) return { titre, description };
  return { titre: `${titre.slice(0, 137).replace(/\s+\S*$/, "")}…`, description: description || titre };
}

// ── Avis européen ───────────────────────────────────────────────────────────

interface LotBrut extends LotDuDossier {
  pieces: string[];
  conditions: string[];
  documents: string;
  depot: string;
  ouverture: string;
  debut: string;
  aSavoir: string[];
}

function lotEuropeen(lot: unknown, rang: number): LotBrut {
  const projet = champ(lot, "ProcurementProject");
  const nom = valeurDe(champ(projet, "Name"));
  const description = valeurDe(champ(projet, "Description"));

  const montant = montantEuropeen(projet);

  const periode = champ(projet, "PlannedPeriod");
  const debut = valeurDe(champ(periode, "StartDate"));
  const fin = valeurDe(champ(periode, "EndDate"));
  const duree = valeurDe(champ(periode, "DurationMeasure")) || (debut && fin ? `du ${jourEnClair(debut)} au ${jourEnClair(fin)}` : "");

  const adresse = chemin(projet, "RealizedLocation", "Address");
  const lieu = ensemble(valeurDe(champ(adresse, "StreetName")), ensemble(valeurDe(champ(adresse, "PostalZone")), valeurDe(champ(adresse, "CityName"))).replace(", ", " ")) || valeurDe(chemin(projet, "RealizedLocation", "Description"));

  const conditions: string[] = [];
  const code = (etiquette: string, liste: string) => {
    for (const noeud of tous(lot, etiquette)) {
      if (!estArbre(noeud) || noeud["@listName"] !== liste) continue;
      const phrase = phraseDeCode(etiquette, liste, texteDe(noeud));
      if (phrase) conditions.push(phrase);
    }
  };
  code("SubmissionMethodCode", "esubmission");
  code("VariantConstraintCode", "permission");
  code("ContractingSystemTypeCode", "framework-agreement");
  const validite = valeurDe(chemin(lot, "TenderingTerms", "TenderValidityPeriod", "DurationMeasure"));
  if (validite) conditions.push(`Validité de l'offre : ${validite}`);
  if (texteDe(champ(projet, "SMESuitableIndicator")) === "true") conditions.push("Le marché convient aussi aux petites et moyennes entreprises (PME)");

  const aSavoir: string[] = [];
  const renouvellements = texteDe(chemin(projet, "ContractExtension", "MaximumNumberNumeric"));
  const renouvellement = valeurDe(chemin(projet, "ContractExtension", "Renewal", "Period", "Description"));
  if (renouvellements || renouvellement) aSavoir.push(ensemble(renouvellements ? `Renouvellement : ${renouvellements} fois au plus` : "", renouvellement).replace(", ", ". "));
  const options = valeurDe(chemin(projet, "ContractExtension", "OptionsDescription"));
  if (options) aSavoir.push(`Options : ${options}`);

  const ouverture = le(lot, "OpenTenderEvent");
  return {
    ...titreEtDescription(titreDuLot(lot, rang), description && description !== nom ? court(description, 600) : ""),
    montant,
    duree,
    lieu,
    criteres: tous(lot, "SubordinateAwardingCriterion").map((c) => critereDe(lireCritere(c))).filter(estUnCritere),
    pieces: sansDouble(tous(lot, "SelectionCriteria").map((s) => valeurDe(champ(s, "Description"))).filter(Boolean)),
    conditions,
    documents: adresseWeb(texteDe(chemin(le(lot, "CallForTendersDocumentReference"), "Attachment", "ExternalReference", "URI"))),
    depot: adresseWeb(texteDe(chemin(lot, "TenderingTerms", "TenderRecipientParty", "EndpointID"))),
    ouverture: ensemble(jourEnClair(valeurDe(champ(ouverture, "OccurrenceDate"))), sansDecalage(valeurDe(champ(ouverture, "OccurrenceTime")))).replace(", ", " à "),
    debut: debut ? jourEnClair(debut) : "",
    aSavoir,
  };
}

function dossierEuropeen(corps: unknown): Partial<Dossier> {
  const avis = estArbre(corps) ? Object.values(corps as Record<string, unknown>).map((v) => (estArbre(v) ? Object.values(v)[0] : undefined))[0] : undefined;
  if (!estArbre(avis)) return {};

  // L'acheteur est l'organisation que « ContractingParty » désigne ; les autres sont la plateforme et le tribunal.
  const organisations = tous(avis, "Organization").map((o) => champ(o, "Company")).filter(estArbre);
  const idAcheteur = texteDe(chemin(avis, "ContractingParty", "Party", "PartyIdentification", "ID"));
  const acheteur = organisations.find((o) => texteDe(chemin(o, "PartyIdentification", "ID")) === idAcheteur) ?? organisations[0];
  const adresse = champ(acheteur, "PostalAddress");
  const contact = champ(acheteur, "Contact");

  const lots = enListe(champ(avis, "ProcurementProjectLot")).map(lotEuropeen);
  const partout = (lire: (l: LotBrut) => string): string => (lots.length > 0 && lots.every((l) => lire(l) === lire(lots[0])) ? lire(lots[0]) : "");
  const memesCriteres = lots.length > 0 && lots.every((l) => memes(l.criteres, lots[0].criteres));
  const alloti = lots.length > 1;

  const projet = champ(avis, "ProcurementProject");
  const repartition = chemin(avis, "TenderingTerms", "LotDistribution");
  const conditions = sansDouble(lots.flatMap((l) => l.conditions));
  const offres = texteDe(champ(repartition, "MaximumLotsSubmittedNumeric"));
  const attribues = texteDe(champ(repartition, "MaximumLotsAwardedNumeric"));
  if (alloti && offres) conditions.push(`Offre possible sur ${offres} lot${Number(offres) > 1 ? "s" : ""} au plus`);
  if (alloti && attribues) conditions.push(`${attribues} lot${Number(attribues) > 1 ? "s" : ""} au plus attribué${Number(attribues) > 1 ? "s" : ""} à une même entreprise`);

  const note = valeurDe(champ(projet, "Note"));
  const lieuGlobal = chemin(projet, "RealizedLocation", "Address");
  const dates = [
    { libelle: "Ouverture des offres", quand: partout((l) => l.ouverture) },
    { libelle: "Début prévu", quand: partout((l) => l.debut) },
    { libelle: "Envoi de l'avis", quand: jourEnClair(valeurDe(champ(avis, "IssueDate"))) },
  ].filter((d) => d.quand);

  return {
    reference: texteDe(champ(projet, "ID")),
    intitule: court(valeurDe(champ(projet, "Name")), 1_200),
    description: valeurDe(champ(projet, "Description")),
    acheteur: {
      nom: valeurDe(chemin(acheteur, "PartyName", "Name")),
      siret: siretDe(texteDe(chemin(acheteur, "PartyLegalEntity", "CompanyID"))),
      adresse: ensemble(valeurDe(champ(adresse, "StreetName")), ensemble(valeurDe(champ(adresse, "PostalZone")), valeurDe(champ(adresse, "CityName"))).replace(", ", " ")),
      site: adresseWeb(texteDe(champ(acheteur, "WebsiteURI"))),
    },
    contact: estArbre(contact)
      ? { nom: valeurDe(champ(contact, "Name")), fonction: valeurDe(champ(contact, "JobTitle")), courriel: valeurDe(champ(contact, "ElectronicMail")), telephone: valeurDe(champ(contact, "Telephone")) }
      : null,
    montant: montantEuropeen(projet) || (alloti ? "" : (lots[0]?.montant ?? "")),
    duree: partout((l) => l.duree),
    lieu: partout((l) => l.lieu) || ensemble(valeurDe(champ(lieuGlobal, "PostalZone")), valeurDe(champ(lieuGlobal, "CityName"))).replace(", ", " "),
    // Un seul lot, c'est un marché qui n'est pas alloti : tout ce qu'il porte vaut pour le marché.
    lots: alloti ? lots.map((l) => ({ titre: l.titre, description: l.description, montant: l.montant, duree: partout((x) => x.duree) ? "" : l.duree, lieu: partout((x) => x.lieu) ? "" : l.lieu, criteres: memesCriteres ? [] : l.criteres })) : [],
    criteres: memesCriteres ? (lots[0]?.criteres ?? []) : [],
    pieces: sansDouble(lots.flatMap((l) => l.pieces)).map((libelle) => ({ libelle, quand: "candidature" as const })),
    conditions,
    liens: {
      documents: lots.map((l) => l.documents).find(Boolean) ?? "",
      depot: lots.map((l) => l.depot).find(Boolean) ?? "",
      profil: adresseWeb(texteDe(chemin(avis, "ContractingParty", "BuyerProfileURI"))),
    },
    dates,
    aSavoir: sansDouble([note, ...lots.flatMap((l) => l.aSavoir)].filter(Boolean)).map((x) => court(x)),
  };
}

// ── Avis national (« FNSimple ») ────────────────────────────────────────────

/** Les réponses par oui ou par non qui changent la décision de répondre — et seulement elles. */
const QUESTIONS_NATIONALES = ["variantes", "attributionSansNegociation", "tranches", "reservationMarche", "nbCandidatReduit"] as const;

function dossierNational(corps: unknown): Partial<Dossier> {
  const racine = estArbre(corps) ? Object.values(corps)[0] : undefined;
  const organisme = champ(racine, "organisme");
  const communication = le(racine, "communication");
  const procedure = le(racine, "procedure");
  const marche = le(racine, "natureMarche");
  const complement = le(racine, "informComplementaire");

  const valeur = le(marche, "valeurEstimee");
  const basse = t(valeur, "valeurBasse");
  const haute = t(valeur, "valeurHaute");
  const montant = estArbre(valeur) && texteDe(champ(valeur, "valeur")) ? `${euros(texteDe(champ(valeur, "valeur")))} estimés` : basse && haute ? `entre ${euros(basse)} et ${euros(haute)}` : haute ? `${euros(haute)} au plus` : "";

  const conditions: string[] = [];
  for (const question of QUESTIONS_NATIONALES) {
    const reponse = le(racine, question);
    if (!estArbre(reponse)) continue;
    const cle = "oui" in reponse ? "oui" : "non" in reponse ? "non" : null;
    // « Non » à une question fermée n'apprend rien, sauf pour la négociation et les variantes.
    if (cle && (cle === "oui" || question === "attributionSansNegociation" || question === "variantes")) {
      const phrase = phraseDeCase("FNSimple", question, cle);
      if (phrase) conditions.push(phrase);
    }
  }
  for (const [parent, cles] of [["presOffres", ["exigee", "autorisee", "interdite"]], ["techAchat", ["accordCadre"]]] as const) {
    const noeud = le(racine, parent);
    for (const cle of cles) if (estArbre(noeud) && cle in noeud) conditions.push(phraseDeCase("FNSimple", parent, cle) ?? "");
  }

  const visiteObligatoire = estArbre(complement) && "oui" in complement;
  const lots = tous(racine, "lot").filter(estArbre).map((lot) => {
    const description = valeurDe(champ(lot, "description"));
    const estime = euros(texteDe(chemin(lot, "estimationValeur", "valeur")));
    return { ...titreEtDescription(description, ""), montant: estime ? `${estime} estimés` : "", duree: "", lieu: valeurDe(champ(lot, "lieuExecutionLivraison")), criteres: [] as CritereDuDossier[] };
  });

  const pieces: PieceDuDossier[] = [
    ["Aptitude à exercer l'activité professionnelle", "capaciteExercice"],
    ["Capacité économique et financière", "capaciteEcoFin"],
    ["Capacités techniques et professionnelles", "capaciteTech"],
  ]
    .map(([libelle, cle]) => ({ libelle, texte: valeurDe(champ(procedure, cle)) }))
    .filter((p) => p.texte)
    .map((p) => ({ libelle: `${p.libelle} : ${court(p.texte, 400)}`, quand: "candidature" as const }));

  const intitule = valeurDe(champ(marche, "intitule"));
  const description = valeurDe(champ(marche, "description"));
  const criteres = valeurDe(champ(procedure, "criteresAttrib"));
  const duree = texteDe(champ(marche, "dureeMois"));
  return {
    reference: valeurDe(champ(communication, "identifiantInterne")),
    intitule: court(intitule, 1_200),
    description: description && description !== intitule ? description : "",
    acheteur: {
      nom: valeurDe(champ(organisme, "nomOfficiel")),
      siret: siretDe(texteDe(champ(organisme, "codeIdentificationNational"))),
      adresse: ensemble(valeurDe(champ(organisme, "cp")), valeurDe(champ(organisme, "ville"))).replace(", ", " "),
      site: "",
    },
    contact: estArbre(communication)
      ? { nom: valeurDe(champ(communication, "nomContact")), fonction: "", courriel: valeurDe(champ(communication, "adresseMailContact")), telephone: valeurDe(champ(communication, "telContact")) }
      : null,
    montant,
    duree: duree ? `${duree} mois` : "",
    lieu: sansCodeDeZone(valeurDe(champ(marche, "lieuExecution"))),
    lots,
    // Un avis national écrit ses critères en une phrase libre : elle est rendue telle quelle, sans la découper.
    criteres: criteres ? [{ nom: court(criteres, 900), poids: "", detail: "" }] : [],
    pieces,
    conditions: conditions.filter(Boolean),
    visite: visiteObligatoire ? ensemble("Visite obligatoire", court(t(complement, "visiteDetail"), 500)).replace(", ", " — ") : "",
    liens: { documents: adresseWeb(valeurDe(champ(communication, "urlDocConsul"))), depot: "", profil: adresseWeb(valeurDe(champ(communication, "urlProfilAch"))) },
    aSavoir: [valeurDe(champ(complement, "autresInformComplementaire")), valeurDe(champ(procedure, "categorieAcheteur"))].filter(Boolean).map((x) => court(x)),
  };
}

// ── Avis adapté (« MAPA ») ──────────────────────────────────────────────────

function dossierAdapte(corps: unknown): Partial<Dossier> {
  const racine = estArbre(corps) ? Object.values(corps)[0] : undefined;
  const organisme = champ(racine, "organisme");
  const initial = champ(racine, "initial") ?? racine;
  const correspondant = champ(organisme, "correspondantPRM");
  const coordonnees = champ(organisme, "coord");
  const voie = (adresse: unknown) => ensemble(ensemble(t(adresse, "num"), t(adresse, "typevoie"), t(adresse, "nomvoie")).replace(/, /g, " "), ensemble(valeurDe(champ(adresse, "cp")), valeurDe(champ(adresse, "ville"))).replace(", ", " "));

  const duree = champ(initial, "duree");
  const mois = texteDe(champ(duree, "nbMois"));
  const jours = texteDe(champ(duree, "nbJours"));
  const du = valeurDe(champ(duree, "dateACompterDu"));
  const au = valeurDe(champ(duree, "dateJusquau"));
  const dureeEnClair = mois ? `${mois} mois` : jours ? `${jours} jour${Number(jours) > 1 ? "s" : ""}` : du && au ? `du ${jourEnClair(du)} au ${jourEnClair(au)}` : court(valeurDe(champ(duree, "txtLibre")), 200);

  // Les critères : pondérés, ou renvoyés au cahier des charges.
  const criteres = champ(initial, "criteres");
  const ponderes = enListe(champ(criteres, "criterePondere")).map((c) => critereDe(lireCriterePondere(c))).filter(estUnCritere);
  const autresCriteres = estArbre(criteres)
    ? Object.entries(criteres)
        .filter(([cle]) => cle !== "criterePondere" && !cle.startsWith("@"))
        .map(([cle, v]) => (estCochee(v) ? (phraseDeCase("MAPA", "criteres", cle) ?? "").replace(/^Critères d'attribution : /, "") : valeurDe(v)))
        .filter(Boolean)
        .map((nom) => ({ nom: court(nom, 400), poids: "", detail: "" }))
    : [];

  // Les justifications : les cases du formulaire, puis ce que l'acheteur a ajouté de sa main.
  const justifications = champ(initial, "justifications");
  const pieces: PieceDuDossier[] = [];
  if (estArbre(justifications)) {
    for (const [cle, v] of Object.entries(justifications)) {
      if (cle.startsWith("@")) continue;
      if (JUSTIFICATIONS[cle]) pieces.push(JUSTIFICATIONS[cle]);
      else for (const texte of enListe(v)) if (valeurDe(texte)) pieces.push({ libelle: court(valeurDe(texte), 400), quand: "candidature" });
    }
  }

  const conditions: string[] = [];
  const variantes = le(initial, "variantes");
  if (estArbre(variantes)) conditions.push(phraseDeCase("MAPA", "variantes", "oui" in variantes ? "oui" : "non") ?? "");
  const lotsDuMarche = champ(initial, "lots");
  for (const cle of ["unLot", "plusieursLot", "tousLots"]) if (estArbre(lotsDuMarche) && cle in lotsDuMarche) conditions.push(phraseDeCase("MAPA", "lots", cle) ?? "");
  const validite = le(initial, "validite");
  const validiteEnClair = texteDe(champ(validite, "nbMois")) ? `${texteDe(champ(validite, "nbMois"))} mois` : texteDe(champ(validite, "nbJours")) ? `${texteDe(champ(validite, "nbJours"))} jours` : "";
  if (validiteEnClair) conditions.push(`Validité de l'offre : ${validiteEnClair}`);

  const conditionsDuMarche = champ(initial, "conditions");
  const aSavoir = [
    t(initial, "rensgComplt"),
    t(racine, "conditionsRemise") ? `Remise des offres : ${t(racine, "conditionsRemise")}` : "",
    valeurDe(champ(conditionsDuMarche, "formeJuridique")) ? `Groupement : ${valeurDe(champ(conditionsDuMarche, "formeJuridique"))}` : "",
    valeurDe(champ(conditionsDuMarche, "garanties")) ? `Garanties : ${valeurDe(champ(conditionsDuMarche, "garanties"))}` : "",
    valeurDe(champ(conditionsDuMarche, "modFinancement")) ? `Financement et paiement : ${valeurDe(champ(conditionsDuMarche, "modFinancement"))}` : "",
  ].filter(Boolean);

  const caracteristiques = champ(initial, "caracteristiques");
  const candidatures = valeurDe(le(initial, "receptCandidatures"));
  const debut = valeurDe(champ(duree, "dateDebutTravaux")) || valeurDe(champ(duree, "dateDebutPrestation"));
  const nomDuCorrespondant = ensemble(t(correspondant, "civilite"), t(correspondant, "pren"), t(correspondant, "nom")).replace(/, /g, " ");
  return {
    reference: t(initial, "idMarche"),
    intitule: court(valeurDe(le(champ(initial, "description"), "objet")), 1_200),
    description: court(ensemble(valeurDe(champ(caracteristiques, "principales")), valeurDe(champ(caracteristiques, "quantites"))), 1_200),
    acheteur: { nom: valeurDe(champ(organisme, "acheteurPublic")), siret: "", adresse: voie(champ(organisme, "adr")), site: adresseWeb(valeurDe(champ(coordonnees, "url"))) },
    contact:
      estArbre(correspondant) || estArbre(coordonnees)
        ? { nom: nomDuCorrespondant, fonction: t(correspondant, "fonc"), courriel: valeurDe(champ(coordonnees, "mel")), telephone: valeurDe(champ(coordonnees, "tel")) }
        : null,
    duree: dureeEnClair,
    lieu: voie(le(champ(initial, "description"), "lieuExecutionLivraison") ?? le(initial, "lieuExecution") ?? le(initial, "lieuLivraison")),
    lots: tous(lotsDuMarche, "lot").filter(estArbre).map((lot) => ({
      ...titreEtDescription(`Lot ${texteDe(champ(lot, "numLot")) || "?"} : ${valeurDe(champ(lot, "intitule")) || valeurDe(champ(lot, "description"))}`.replace(/ : $/, ""), ""),
      montant: "",
      duree: "",
      lieu: "",
      criteres: [],
    })),
    criteres: [...ponderes, ...autresCriteres],
    pieces,
    conditions: conditions.filter(Boolean),
    liens: { documents: "", depot: "", profil: adresseWeb(valeurDe(champ(organisme, "urlProfilAcheteur"))) },
    dates: [
      { libelle: "Réception des candidatures", quand: candidatures ? sansDecalage(candidatures).replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3/$2/$1") : "" },
      { libelle: "Début prévu", quand: debut ? jourEnClair(debut) : "" },
    ].filter((d) => d.quand),
    aSavoir: aSavoir.map((x) => court(x)),
  };
}

/** Le corps d'un avis → son dossier. Un corps illisible rend un dossier vide, jamais une erreur. */
export function lireDossier(corps: unknown): Dossier {
  let formulaire: Formulaire = "inconnu";
  try {
    formulaire = formulaireDe(corps);
    const lu: Partial<Dossier> = formulaire === "EFORMS" ? dossierEuropeen(corps) : formulaire === "FNSimple" ? dossierNational(corps) : formulaire === "MAPA" ? dossierAdapte(corps) : {};
    const contact = lu.contact && (lu.contact.nom || lu.contact.courriel || lu.contact.telephone) ? lu.contact : null;
    return { ...DOSSIER_VIDE, ...lu, formulaire, contact, echeance: echeanceEcrite(corps) };
  } catch {
    // Un avis d'une forme jamais vue : la page s'ouvre quand même, avec ce que la liste en sait et le lien vers l'avis.
    return { ...DOSSIER_VIDE, formulaire };
  }
}
