import { champ, chemin as suivre, enListe, enMots, estArbre, estCochee, monnaieEnClair, nue, propre, sansDecalage, texteDe, valeurDe } from "@/lib/marches/arbre";
import { INTITULES_EUROPEENS, formulaireDe, intituleDe, nonUtile, phraseDeCase, phraseDeCode, phraseDIndicateur, questionDe, type Formulaire } from "@/lib/marches/formulaires";

/**
 * Le corps d'un avis du BOAMP, mis à plat pour être lu par un modèle.
 *
 * ── Ce que c'est ────────────────────────────────────────────────────────────
 *
 * Un avis arrive comme un arbre (`donnees`) dont la forme dépend de son
 * formulaire. Relevé sur 300 avis ouverts le 12/10/2026 : européen (« EFORMS »,
 * 241, jusqu'à 84 000 caractères d'étiquettes `cbc:` et `cac:`), national
 * (« FNSimple », 47) et adapté (« MAPA », 12). Le modèle n'a pas besoin de
 * l'arbre : il a besoin des phrases. On descend donc jusqu'aux feuilles et on
 * écrit « étiquette : valeur », une ligne par feuille.
 *
 * ── Ce qu'une mise à plat naïve PERD, et qu'on garde ────────────────────────
 *
 *   • l'UNITÉ d'une durée et la MONNAIE d'un montant : un avis européen les
 *     écrit en attribut (`{ "@unitCode": "MONTH", "#text": "12" }`). Sans elles
 *     « 12 » devient des mois ou des jours au gré du lecteur ;
 *   • le POIDS d'un critère : il est rangé à part de son libellé. Deux critères
 *     à 40 donneraient deux lignes identiques, dont une seule survivrait. Chaque
 *     critère est donc écrit en UNE ligne, libellé et poids ensemble ;
 *   • à quel LOT une ligne appartient : ce qui vaut pour tous les lots est dit
 *     une fois, ce qui est propre à un lot reste sous son titre ;
 *   • les CASES COCHÉES des formulaires nationaux : « justifications › DC1 » ou
 *     « variantes › non » sont des éléments vides — c'est leur présence qui
 *     parle. Elles sont écrites avec la PHRASE du formulaire officiel
 *     (`formulaires.ts`) : la même case ne veut pas dire la même chose d'un
 *     formulaire à l'autre ;
 *   • le sens d'un CODE européen : « required » ne dit rien sans sa liste
 *     (`esubmission`). Les codes vus sur boamp.fr sont écrits comme il les
 *     écrit ; les autres gardent le nom de leur liste.
 *
 * ── Ce qui ne part PAS ──────────────────────────────────────────────────────
 *
 * ⚠️  L'agent public qui suit le marché — son nom, sa fonction, son adresse
 *     e-mail, son téléphone. Toute rubrique dont l'étiquette désigne une
 *     personne ou un moyen de la joindre est écartée ICI, avant le bouclier du
 *     point de sortie (`callLlm`), qui masque encore les e-mails et les
 *     téléphones restés dans une phrase.
 *
 * ⚠️  Ce que ce filtre ne peut PAS faire : retirer un nom écrit en toutes
 *     lettres dans une phrase libre (« renseignements auprès de Mme … »).
 *     Relevé : 3 avis sur 300. La consigne interdit au modèle de le recopier.
 *
 * ⚠️  PUR : partagé par le serveur et les essais.
 */

/**
 * Au-delà, on coupe — et on le DIT (`coupe`).
 *
 * Relevé sur 300 avis : le texte préparé fait 6 000 caractères en moyenne, cinq
 * dépassent 18 000, un seul 30 000 (40 659). À 30 000 la moyenne envoyée ne
 * bouge pas de 2 % — et un avis à vingt lots est lu jusqu'au dernier.
 */
export const LONGUEUR_MAX = 30_000;
export const MARQUE_DE_COUPE = "[… la suite de l'avis n'a pas été lue : il est trop long]";

// Une étiquette qui désigne une personne, ou un moyen de la joindre. `coord`, `mel`, `poste`, `fonc`, `pren` : les
// abréviations des formulaires nationaux (coordonnées, mél, poste occupé, fonction, prénom).
export const PERSONNELLE = /contact|mail|telephone|telefax|^tel|fax$|person|signataire|correspondant|interlocuteur|^coord$|^mel$|^poste$|^civilite$|^pren(om)?$|^fonc(tion)?$/i;
// Ce qui n'apprend rien à un lecteur : identifiants techniques, versions, codes de liste.
// `typeIdentificationNational`, `codeIdentificationNational` : le SIRET de l'ACHETEUR. Laissés, le vrai modèle en a
// fait une pièce à fournir (« SIRET de l'entreprise »).
// `classificationOrganisme` : le numéro de la catégorie de l'acheteur dans une liste du formulaire (« 1 ») — un code sans sa liste.
const TECHNIQUE = /^(id|uuid|ublversionid|customizationid|versionid|schemename|listname|languageid|noticelanguagecode|identificationcode|typeidentificationnational|codeidentificationnational|classificationorganisme)$/i;

/**
 * Les listes de codes d'un avis européen qui n'apprennent rien à qui décide de
 * répondre : nomenclatures, pays, langue, nature de l'acheteur. Relevé sur 241
 * avis : 1 706 codes « cpv » et 1 746 « nuts » — autant de lignes que le modèle
 * ne sait pas lire, et qu'il se met à interpréter.
 */
const LISTES_MUETTES = new Set([
  "cpv",
  "nuts",
  "nuts-lvl3",
  "country",
  "language",
  "eu-official-language",
  "linguistic-status",
  "notice-subtype",
  "organisation-role",
  "buyer-legal-type",
  "buyer-contracting-type",
  "authority-activity",
  "entity-activity",
  // Où sont écrits les motifs d'exclusion, et lesquels : la loi, pas le marché. Le vrai modèle en tirait « justificatifs d'exclusion ».
  "exclusion-grounds-source",
  "exclusion-ground",
]);

/**
 * Une valeur qui n'est qu'un renvoi interne au formulaire : un identifiant
 * unique, un numéro d'organisation (« ORG-0001 »).
 *
 * ⚠️  Les NOMBRES restent : une durée, un montant, un poids sont des nombres
 *     seuls sous leur étiquette. Les écarter aurait rendu des résumés sans
 *     aucun chiffre.
 *
 * ⚠️  Les mots courts en MAJUSCULES restent aussi. Une règle « deux ou trois
 *     majuscules = un code de pays » a existé : sur 300 avis réels elle
 *     n'écartait aucun code que son étiquette n'écartait déjà (`TECHNIQUE`),
 *     mais elle supprimait la ville de PAU, et le critère « RSE » d'un avis —
 *     dont le poids se retrouvait accolé au critère voisin.
 */
const estUnCode = (v: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v) || /^(ORG|TPO|LOT|RES|TEN|CON|GLO)-\d+$/.test(v);

// ── Les critères de jugement ────────────────────────────────────────────────

const TYPES_DE_CRITERE: Record<string, string> = { price: "prix", cost: "coût", quality: "qualité" };
export const DEBUT_DE_CRITERE = "Critère d'attribution : ";

export interface Critere {
  /** Le nom du critère et, s'il en diffère, sa description : ce qui part au modèle. */
  libelle: string;
  /** Le nom seul (« Valeur technique »), pour l'écran. */
  nom: string;
  /** Ce que l'acheteur ajoute sous le nom : sous-critères, mode de calcul. Vide si l'avis n'en dit pas plus. */
  detail: string;
  /** « prix », « qualité », « coût » — vide quand l'avis ne le dit pas. */
  type: string;
  /** « 40 % », « 30 points » — vide quand l'avis ne pondère pas. */
  poids: string;
  calcul: string;
}

/**
 * Un critère pondéré d'un avis adapté (« MAPA ») : le formulaire écrit le poids
 * AVANT le libellé (`{ criterePCT: "50", critere: "Valeur technique" }`), et
 * deux lignes séparées se liraient à l'envers. Relevé : la somme des
 * `criterePCT` fait 100.
 */
export function lireCriterePondere(brut: unknown): Critere | null {
  if (!estArbre(brut)) return null;
  const libelle = valeurDe(brut.critere);
  const poids = valeurDe(brut.criterePCT);
  if (!libelle && !poids) return null;
  return { libelle: libelle || "sans libellé", nom: libelle || "sans libellé", detail: "", type: "", poids: poids ? `${poids} %` : "", calcul: "" };
}

/**
 * Un critère d'attribution d'un avis européen.
 *
 * Le poids est rangé à part du libellé, sous `AwardCriterionParameter`. Son
 * code dit ce qu'il mesure — relevé le 12/10/2026 : `per-exa` (un pourcentage ;
 * la somme fait 100 dans les 165 jeux de critères lus), `poi-exa` (des points),
 * plus rarement `fix-unit` et `fix-tot`, laissés tels quels.
 */
export function lireCritere(brut: unknown): Critere | null {
  if (!estArbre(brut)) return null;
  const nom = valeurDe(champ(brut, "Name"));
  const description = valeurDe(champ(brut, "Description"));
  const libelle = nom && description && nom !== description ? `${nom} — ${description}` : nom || description;
  const type = valeurDe(champ(brut, "AwardingCriterionTypeCode"));

  const poids: string[] = [];
  const chercher = (noeud: unknown) => {
    if (Array.isArray(noeud)) return noeud.forEach(chercher);
    if (!estArbre(noeud)) return;
    for (const [cle, valeur] of Object.entries(noeud)) {
      if (nue(cle) !== "AwardCriterionParameter") {
        chercher(valeur);
        continue;
      }
      for (const parametre of enListe(valeur)) {
        if (!estArbre(parametre)) continue;
        const nombre = valeurDe(champ(parametre, "ParameterNumeric"));
        const code = valeurDe(champ(parametre, "ParameterCode"));
        if (nombre) poids.push(code.startsWith("per-") ? `${nombre} %` : code.startsWith("poi-") ? `${nombre} points` : code ? `${nombre} (${code})` : nombre);
      }
    }
  };
  chercher(brut);

  if (!libelle && poids.length === 0) return null;
  return {
    libelle: libelle || "sans libellé",
    nom: nom || description || "sans libellé",
    detail: nom && description && nom !== description ? description : "",
    type: type ? (TYPES_DE_CRITERE[type] ?? type) : "",
    poids: poids.join(", "),
    calcul: valeurDe(champ(brut, "CalculationExpression")),
  };
}

/** Un critère en UNE ligne, libellé et poids ensemble : deux critères à 40 % ne se confondent plus. */
const ligneDuCritere = (c: Critere | null): string =>
  c ? `${DEBUT_DE_CRITERE}${c.libelle}${c.type ? ` [${c.type}]` : ""}${c.poids ? ` — pondération : ${c.poids}` : ""}${c.calcul ? ` — calcul : ${c.calcul}` : ""}` : "";

// ── L'arbre → des lignes ────────────────────────────────────────────────────

/**
 * Un sous-arbre → ses lignes « étiquette : valeur », dans l'ordre du formulaire.
 *
 * L'étiquette est l'intitulé officiel du champ quand on le connaît ; sinon ses
 * deux derniers niveaux (« Lot › Titre ») : assez pour comprendre, assez court
 * pour ne pas noyer la valeur.
 *
 * `lots` reçoit les lots d'un avis européen au lieu de les écrire : ils sont
 * assemblés à part (`preparerLeCorps`). `null` quand on est déjà dans un lot.
 */
function lignesDe(racine: unknown, formulaire: Formulaire, lots: unknown[] | null): string[] {
  const national = formulaire !== "EFORMS";
  const lignes: string[] = [];

  const poser = (chemin: string[], valeur: string) => {
    const v = sansDecalage(propre(valeur));
    if (!v || estUnCode(v)) return;
    const cle = chemin.at(-1) ?? "";
    const etiquette = (national ? intituleDe(formulaire, cle, chemin.at(-2) ?? "") : INTITULES_EUROPEENS[cle]) ?? chemin.slice(-2).join(" › ");
    lignes.push(etiquette ? `${etiquette} : ${v}` : v);
  };

  // `devise` : la monnaie annoncée par un parent national (`{ "@devise": "EUR", valeur: … }`), rendue aux montants du dessous.
  const descendre = (noeud: unknown, chemin: string[], devise: string) => {
    if (noeud === null || noeud === undefined) return;
    if (typeof noeud === "string" || typeof noeud === "number" || typeof noeud === "boolean") {
      const v = String(noeud);
      const indicateur = national ? null : phraseDIndicateur(chemin.at(-1) ?? "", v);
      if (indicateur) lignes.push(indicateur);
      else poser(chemin, devise && /^valeur/i.test(chemin.at(-1) ?? "") && /^\s*\d[\d\s.,]*$/.test(v) ? `${v} ${monnaieEnClair(devise)}` : v);
      return;
    }
    if (Array.isArray(noeud)) {
      for (const n of noeud) descendre(n, chemin, devise);
      return;
    }
    if (!estArbre(noeud)) return;

    // « #text » est la valeur de l'étiquette du dessus, pas un niveau de plus — avec son unité ou sa monnaie.
    if ("#text" in noeud) {
      const liste = noeud["@listName"];
      const cle = chemin.at(-1) ?? "";
      if (typeof liste !== "string" || !liste) poser(chemin, valeurDe(noeud));
      else if (!LISTES_MUETTES.has(liste)) {
        // ⚠️  Un code ne dit rien sans le nom de sa liste. « required » : le dépôt en ligne (`esubmission`) ou la
        //     facture électronique (`einvoicing`) ? Sans lui, le vrai modèle a écrit « remise physique obligatoire »
        //     pour un avis qui exigeait le dépôt en ligne (relevé le 12/10/2026). Un code vu sur boamp.fr est écrit
        //     comme il l'écrit ; un autre garde le nom de sa liste.
        const phrase = phraseDeCode(cle, liste, texteDe(noeud));
        if (phrase) lignes.push(phrase);
        else poser([...chemin.slice(0, -1), `${cle} (${liste})`], valeurDe(noeud));
      }
    }
    const laDevise = typeof noeud["@devise"] === "string" && noeud["@devise"] ? (noeud["@devise"] as string) : devise;

    for (const [cle, valeur] of Object.entries(noeud)) {
      if (cle === "#text" || cle.startsWith("@")) continue;
      const etiquette = nue(cle);
      if (TECHNIQUE.test(etiquette) || PERSONNELLE.test(etiquette)) continue;
      if (etiquette === "SubordinateAwardingCriterion") {
        for (const critere of enListe(valeur)) {
          const ligne = ligneDuCritere(lireCritere(critere));
          if (ligne) lignes.push(ligne);
        }
        continue;
      }
      if (etiquette === "criterePondere") {
        for (const critere of enListe(valeur)) {
          const ligne = ligneDuCritere(lireCriterePondere(critere));
          if (ligne) lignes.push(ligne);
        }
        continue;
      }
      if (etiquette === "ProcurementProjectLot" && lots) {
        lots.push(...enListe(valeur));
        continue;
      }
      if (national) {
        const parent = chemin.at(-1) ?? "";
        // La réponse, par oui ou par non, à une question du formulaire — avec parfois un détail dessous
        // (« Visite obligatoire : Oui », puis le détail de la visite).
        const question = etiquette === "oui" || etiquette === "non" ? questionDe(formulaire, parent) : null;
        if (question) {
          // Un « Non » qui ne dit qu'une absence ne part pas : le modèle en ferait une phrase (`nonUtile`).
          if (etiquette === "non" && !nonUtile(formulaire, parent)) continue;
          lignes.push(`${question} : ${etiquette === "oui" ? "Oui" : "Non"}`);
          if (!estCochee(valeur)) descendre(valeur, [...chemin, etiquette], laDevise);
          continue;
        }
        // Une case cochée : l'élément est vide, c'est sa présence qui parle.
        if (estCochee(valeur)) {
          const phrase = phraseDeCase(formulaire, parent, etiquette);
          if (phrase === null) poser(parent ? [enMots(parent)] : [], enMots(etiquette));
          else if (phrase) lignes.push(phrase);
          continue;
        }
      }
      descendre(valeur, [...chemin, etiquette], laDevise);
    }
  };

  descendre(racine, [], "");
  return lignes;
}

const sansRedite = (lignes: readonly string[]): string[] => [...new Set(lignes)];

/**
 * Le numéro d'un lot : celui de l'ACHETEUR quand il en donne un (« Identifiant
 * interne : 5 »), sinon celui du formulaire (« LOT-0003 » → 3), sinon son rang.
 */
function numeroDuLot(lot: unknown, rang: number): string {
  const interne = texteDe(suivre(lot, "ProcurementProject", "ID"));
  if (/^\d{1,3}$/.test(interne) && Number(interne) > 0) return String(Number(interne));
  const technique = Number(/(\d+)$/.exec(texteDe(champ(lot, "ID")))?.[1] ?? "0");
  return String(technique > 0 ? technique : rang + 1);
}

/**
 * Ce qui ouvre un lot dans le texte, et le nomme à l'écran : son numéro et son
 * titre.
 *
 * ⚠️  Le numéro du formulaire n'est pas toujours celui de l'acheteur. Relevé
 *     sur un avis réel : « LOT-0001 » y porte le titre « Lot n°5 - Viandes
 *     fraîches… ». Écrire « Lot 1 » au-dessus faisait deux numérotations, et
 *     le résumé parlait d'un « lot 14 » introuvable. Quand le titre se numérote
 *     lui-même, c'est lui qui nomme le lot.
 */
export function titreDuLot(lot: unknown, rang: number): string {
  const nom = valeurDe(suivre(lot, "ProcurementProject", "Name"));
  if (/^lot\b/i.test(nom)) return nom;
  const numero = numeroDuLot(lot, rang);
  return nom ? `Lot ${numero} : ${nom}` : `Lot ${numero}`;
}

/**
 * La date limite de réponse telle que l'avis l'ÉCRIT : le jour, et l'heure que
 * l'acheteur a saisie (son heure locale) — celle que boamp.fr affiche.
 *
 * C'est elle, et non `datelimitereponse`, que le résumé et le dossier
 * annoncent : le champ de la liste est faux d'une heure ou plus pour un avis
 * européen sur trois (`echeanceDe`, dans `annonce.ts`). Plusieurs lots,
 * plusieurs dates : on rend la première à tomber. `null` quand l'avis n'en
 * écrit aucune.
 */
export function echeanceEcrite(corps: unknown): { jour: string; heure: string | null } | null {
  const trouvees: { jour: string; heure: string | null }[] = [];
  const chercher = (noeud: unknown) => {
    if (Array.isArray(noeud)) return noeud.forEach(chercher);
    if (!estArbre(noeud)) return;
    for (const [cle, valeur] of Object.entries(noeud)) {
      const etiquette = nue(cle);
      if (etiquette === "TenderSubmissionDeadlinePeriod") {
        for (const periode of enListe(valeur)) {
          if (!estArbre(periode)) continue;
          const jour = /^\d{4}-\d{2}-\d{2}/.exec(valeurDe(champ(periode, "EndDate")))?.[0];
          if (jour) trouvees.push({ jour, heure: /^\d{2}:\d{2}/.exec(valeurDe(champ(periode, "EndTime")))?.[0] ?? null });
        }
      } else if (etiquette === "dateReceptionOffres" || etiquette === "receptionOffres") {
        const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(valeurDe(valeur));
        if (m) trouvees.push({ jour: m[1], heure: m[2] ?? null });
      } else chercher(valeur);
    }
  };
  chercher(corps);
  const rang = (e: { jour: string; heure: string | null }) => `${e.jour} ${e.heure ?? "99:99"}`;
  return trouvees.sort((a, b) => rang(a).localeCompare(rang(b)))[0] ?? null;
}

export interface CorpsPrepare {
  texte: string;
  /** Vrai quand l'avis dépassait `LONGUEUR_MAX` : la fin n'est pas partie, et le résumé doit le dire. */
  coupe: boolean;
}

/**
 * L'arbre → le texte qui part au modèle.
 *
 * ── Les lots ────────────────────────────────────────────────────────────────
 *
 * Un avis européen répète pour chaque lot les mêmes conditions (relevé : un
 * avis à douze lots pèse 84 000 caractères, dont 9 000 de phrases distinctes).
 * Ce qui figure dans TOUS les lots est écrit une fois, sous « Commun à tous les
 * lots » ; le reste demeure sous son lot — y compris une durée ou un montant
 * identiques à ceux d'un autre lot, qu'un simple « sans redite » ferait
 * disparaître du second.
 */
export function preparerLeCorps(corps: unknown): CorpsPrepare {
  const formulaire = formulaireDe(corps);
  const national = formulaire !== "EFORMS";
  const lots: unknown[] = [];
  // Un avis national est court et ne se répète pas : tout y reste, dans l'ordre. Y retirer les « redites » ôterait
  // au lot 4 un montant égal à celui du lot 2 (relevé sur un avis réel à cinq lots).
  const horsLots = national ? lignesDe(corps, formulaire, lots) : sansRedite(lignesDe(corps, formulaire, lots));
  const blocs = lots.map((lot, i) => ({ titre: titreDuLot(lot, i), lignes: sansRedite(lignesDe(lot, formulaire, null)) }));

  let lignes: string[];
  if (blocs.length <= 1) {
    // Un seul lot, c'est un marché qui n'est pas alloti : rien à séparer.
    lignes = national ? horsLots : sansRedite([...horsLots, ...(blocs[0]?.lignes ?? [])]);
  } else {
    const dites = new Set(horsLots);
    const partout = blocs.map((b) => new Set(b.lignes));
    // Les critères restent dans CHAQUE lot, même identiques : mis en commun, le vrai modèle les a attribués à
    // cinq lots sur six. Un lot se lit avec tous ses critères, dont la somme fait cent.
    const communes = blocs[0].lignes.filter((l) => !l.startsWith(DEBUT_DE_CRITERE) && !dites.has(l) && partout.every((p) => p.has(l)));
    lignes = [...horsLots];
    if (communes.length > 0) lignes.push("— Commun à tous les lots —", ...communes);
    for (const l of communes) dites.add(l);
    for (const bloc of blocs) {
      const propres = bloc.lignes.filter((l) => !dites.has(l));
      if (propres.length > 0) lignes.push(`— ${bloc.titre} —`, ...propres);
    }
  }

  const entier = lignes.join("\n");
  if (entier.length <= LONGUEUR_MAX) return { texte: entier, coupe: false };

  // On coupe à une fin de ligne, et on l'écrit : un lecteur doit savoir qu'il n'a pas tout lu.
  const place = LONGUEUR_MAX - MARQUE_DE_COUPE.length - 1;
  const gardees: string[] = [];
  let taille = 0;
  for (const ligne of lignes) {
    if (taille + ligne.length + 1 > place) {
      // Une seule ligne plus longue que la place : on en garde le début plutôt que rien.
      if (gardees.length === 0) gardees.push(ligne.slice(0, place - 1));
      break;
    }
    gardees.push(ligne);
    taille += ligne.length + 1;
  }
  return { texte: [...gardees, MARQUE_DE_COUPE].join("\n"), coupe: true };
}

/** Le texte seul — pour ce qui n'a pas à savoir s'il a été coupé. */
export const texteDuCorps = (corps: unknown): string => preparerLeCorps(corps).texte;
