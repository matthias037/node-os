/**
 * Les filtres qu'écrit un modèle, ramenés à ce que le site comprend.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE DÉFAUT QUE CE MODULE FERME
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Frappe attend `{"due_date": ["<", "2026-10-01"]}`. Le banc d'essai du
 * 01/10/2026 a vu le modèle écrire, pour la même intention :
 *
 *     {"due_date": {"<": "2026-10-01"}, "outstanding_amount": {">": 0}}
 *
 * — la forme des bases de documents, qu'il connaît mieux. Le site ne la refuse
 * pas : il la lit comme une égalité avec un objet, ne trouve rien, et l'agent
 * répond « aucune facture n'est en retard » à quelqu'un qui en a trois. Aucune
 * erreur nulle part : le pire défaut qu'un filtre puisse avoir.
 *
 * Plutôt que d'espérer que la consigne suffise, on ACCEPTE les formes qu'un
 * modèle écrit, et on les traduit. Ce qui ne se traduit pas est REFUSÉ avec un
 * message qui montre la bonne forme — jamais transmis tel quel.
 *
 * ⚠️  PUR : partagé par les outils de lecture et par le banc d'essai, qui
 *     rejoue ainsi la même traduction.
 */

export type Condition = [champ: string, operateur: string, valeur: unknown];

export class FiltreIllisibleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FiltreIllisibleError";
  }
}

/** Les opérateurs que Frappe connaît. */
const OPERATEURS = new Set([
  "=", "!=", "<", ">", "<=", ">=", "like", "not like", "in", "not in", "between", "is",
]);

/** Ce qu'un modèle écrit à la place. */
const ALIAS: Record<string, string> = {
  "==": "=", eq: "=", $eq: "=",
  "<>": "!=", ne: "!=", $ne: "!=", neq: "!=",
  lt: "<", $lt: "<", gt: ">", $gt: ">",
  lte: "<=", $lte: "<=", le: "<=", gte: ">=", $gte: ">=", ge: ">=",
  $in: "in", nin: "not in", $nin: "not in", notin: "not in", "not_in": "not in",
  $like: "like", contains: "like", "not_like": "not like",
  $between: "between",
  // Les façons d'écrire « vide » et « rempli » : traduites par `versFrappe`,
  // jamais transmises telles quelles.
  "is not": "is not", is_not: "is not", isnot: "is not", "not is": "is not",
  "is null": "is null", is_null: "is null", isnull: "is null",
  // {"email": {"$exists": false}} : la forme des bases de documents.
  $exists: "is", exists: "is",
  "is not null": "is not null", is_not_null: "is not null", notnull: "is not null", "not null": "is not null",
};

/** Ce qu'un modèle écrit pour dire « vide »… */
const MOTS_VIDE = new Set(["", "null", "none", "nil", "vide", "empty", "not set", "notset", "non renseigné", "absent"]);
/** …et pour dire « rempli ». */
const MOTS_PLEIN = new Set(["set", "not null", "notnull", "not empty", "non vide", "renseigné", "rempli", "présent", "present"]);

const CHAMP = /^[a-z][a-z0-9_]{0,60}$/;

/**
 * Un nom de champ tel qu'un modèle l'écrit parfois, ramené au nom.
 *
 * Relevé le 14/10/2026 sur la vraie liste de l'assistant du CRM : Mistral a
 * envoyé `{"city\":": ["like", "%Bayeux%"]}` — le nom suivi d'un guillemet et
 * des deux-points qu'il croyait fermer. Refusée, la lecture a coûté trois tours
 * et la personne n'a rien eu. Ce qui ENTOURE un nom (guillemets, deux-points,
 * blancs) n'en fait jamais partie : retiré, puis le nom est vérifié comme avant
 * — un nom qui reste illisible est toujours refusé.
 */
export function nomDeChamp(brut: string): string {
  return brut.trim().replace(/^["'`\s]+/, "").replace(/["'`:\s]+$/, "");
}

/**
 * Les champs demandés, tels qu'un modèle les écrit — ramenés à des noms.
 *
 * Relevé le 14/10/2026 dans sa vraie conversation : `["name', 'contact_email',
 * 'customer_name"]` — trois noms dans UNE chaîne, à la façon d'une liste
 * Python. Transmise telle quelle, le site a répondu « L'utilisation de la
 * sous-requête ou de la fonction est restreinte » : il y voyait une injection.
 * Chaque morceau devient un nom ; ce qui n'en est pas un est écarté.
 */
export function nomsDeChamps(brut: unknown): string[] {
  const liste = Array.isArray(brut) ? brut : typeof brut === "string" ? [brut] : [];
  return [
    ...new Set(
      liste
        .flatMap((c) => String(c ?? "").split(/[,;\s]+/))
        .map(nomDeChamp)
        .filter((c) => CHAMP.test(c)),
    ),
  ];
}

/**
 * Une clé de filtre qui porte AUSSI sa valeur : `customer_name': "EURL JULIEN
 * ANDRE"` (relevé le 14/10/2026, six fois de suite — le modèle a fermé la clé
 * trop tard, et le filtre « = "" » qui suivait ne voulait plus rien dire).
 */
const VALEUR_DANS_LA_CLE = /^\s*["'`]?([a-z][a-z0-9_]{0,60})["'`]?\s*:\s*["'`](.+?)["'`]?\s*$/;

/** La valeur donnée ne dit rien : vide, ou une égalité avec rien. */
function sansValeur(valeur: unknown): boolean {
  if (valeur === null || valeur === undefined || valeur === "") return true;
  return Array.isArray(valeur) && valeur.length === 2 && valeur[0] === "=" && (valeur[1] === "" || valeur[1] === null);
}

const AIDE =
  'Forme attendue : {"status":"Open"} pour une égalité, {"due_date":["<","2026-10-01"]} pour une ' +
  'comparaison, {"status":["in",["Open","Replied"]]} pour une liste, ' +
  '{"posting_date":["between",["2026-09-01","2026-09-30"]]} pour une période.';

function operateur(brut: unknown): string | null {
  const o = String(brut ?? "").trim().toLowerCase();
  if (OPERATEURS.has(o)) return o;
  return ALIAS[o] ?? null;
}

/**
 * Un filtre sur la VACUITÉ, ramené à la seule forme que Frappe comprend.
 *
 * Relevé le 14/10/2026 : « les pistes sans adresse e-mail » — le modèle a écrit
 * `{"email": ["is", ""]}`, puis `["is", null]`. Avec « is », Frappe n'accepte
 * que `"set"` ou `"not set"` ; le reste fabrique une requête SQL invalide
 * (erreur 500, trois tours perdus, rien rendu). `["is", "not set"]` couvre la
 * valeur nulle ET la chaîne vide : exactement ce que « vide » veut dire.
 *
 * L'égalité avec rien (`{"email": null}`, `["=", ""]`) est traduite de même :
 * `= NULL` ne rend jamais aucune ligne, et sans erreur.
 */
function versFrappe([champ, op, valeur]: Condition): Condition {
  const mot = typeof valeur === "string" ? valeur.trim().toLowerCase() : null;
  const rien = valeur === null || valeur === undefined || mot === "";
  const vide = rien || valeur === false || (mot !== null && MOTS_VIDE.has(mot));
  const plein = valeur === true || (mot !== null && MOTS_PLEIN.has(mot));
  if (op === "is null") return [champ, "is", "not set"];
  if (op === "is not null") return [champ, "is", "set"];
  if (op === "is" || op === "is not") {
    const veutVide = op === "is" ? vide : plein;
    const veutPlein = op === "is" ? plein : vide;
    if (veutVide) return [champ, "is", "not set"];
    if (veutPlein) return [champ, "is", "set"];
    throw new FiltreIllisibleError(
      `Avec « is », seules les valeurs "set" (rempli) et "not set" (vide) existent — sur « ${champ} ». ${AIDE}`,
    );
  }
  if (op === "=" && rien) return [champ, "is", "not set"];
  if (op === "!=" && rien) return [champ, "is", "set"];
  return [champ, op, valeur];
}

function condition(brut: string, valeur: unknown): Condition[] {
  return conditionBrute(brut, valeur).map(versFrappe);
}

function conditionBrute(brut: string, valeur: unknown): Condition[] {
  // La valeur écrite dans la clé, quand celle qui suit ne dit rien.
  const dansLaCle = VALEUR_DANS_LA_CLE.exec(brut);
  if (dansLaCle && sansValeur(valeur)) return [[dansLaCle[1], "=", dansLaCle[2]]];
  const champ = dansLaCle ? dansLaCle[1] : nomDeChamp(brut);
  if (!CHAMP.test(champ)) {
    throw new FiltreIllisibleError(`« ${brut} » n'est pas un nom de champ. ${AIDE}`);
  }

  // {"due_date": ["<", "2026-10-01"]} — la forme de Frappe.
  if (Array.isArray(valeur)) {
    const op = operateur(valeur[0]);
    if (valeur.length === 2 && op) return [[champ, op, valeur[1]]];
    // {"status": ["Open", "Replied"]} : une liste de valeurs veut dire « parmi ».
    if (valeur.every((v) => typeof v === "string" || typeof v === "number")) return [[champ, "in", valeur]];
    throw new FiltreIllisibleError(`Le filtre sur « ${champ} » est illisible. ${AIDE}`);
  }

  // {"due_date": {"<": "2026-10-01"}} — la forme qu'un modèle écrit volontiers.
  if (valeur !== null && typeof valeur === "object") {
    const entrees = Object.entries(valeur as Record<string, unknown>);
    if (entrees.length === 0) throw new FiltreIllisibleError(`Le filtre sur « ${champ} » est vide. ${AIDE}`);
    return entrees.map(([o, v]) => {
      const op = operateur(o);
      if (!op) throw new FiltreIllisibleError(`« ${o} » n'est pas un opérateur de filtre. ${AIDE}`);
      return [champ, op, v] as Condition;
    });
  }

  return [[champ, "=", valeur]];
}

/**
 * Les conditions d'un filtre, en ET, dans la forme de Frappe.
 *
 * Accepte un objet `{champ: …}` ou une liste de triplets `[champ, opérateur,
 * valeur]` — avec ou sans le type de document en tête, que Frappe tolère.
 */
export function normaliserFiltres(filtres: unknown): Condition[] {
  if (filtres === undefined || filtres === null || filtres === "") return [];

  if (Array.isArray(filtres)) {
    return filtres.map((f) => {
      if (!Array.isArray(f) || f.length < 3) {
        throw new FiltreIllisibleError(`Une condition de filtre est illisible. ${AIDE}`);
      }
      // [doctype, champ, opérateur, valeur] : on écarte le type de document.
      const [brut, o, v] = f.length >= 4 ? [f[1], f[2], f[3]] : [f[0], f[1], f[2]];
      const op = operateur(o);
      const champ = typeof brut === "string" ? nomDeChamp(brut) : "";
      if (!CHAMP.test(champ) || !op) {
        throw new FiltreIllisibleError(`Une condition de filtre est illisible. ${AIDE}`);
      }
      return versFrappe([champ, op, v]);
    });
  }

  if (typeof filtres === "object") {
    return Object.entries(filtres as Record<string, unknown>).flatMap(([champ, valeur]) => condition(champ, valeur));
  }

  throw new FiltreIllisibleError(`Les filtres doivent être un objet. ${AIDE}`);
}

/** La description du paramètre « filtres », la même pour tous les outils qui filtrent. */
export const DESCRIPTION_DES_FILTRES =
  "Filtres, en ET. Égalité : {\"status\":\"Open\"}. Comparaison : {\"due_date\":[\"<\",\"2026-10-01\"]}. " +
  "Liste : {\"status\":[\"in\",[\"Open\",\"Replied\"]]} ou [\"not in\",[…]]. " +
  "Période : {\"posting_date\":[\"between\",[\"2026-09-01\",\"2026-09-30\"]]}. " +
  "Texte : {\"customer_name\":[\"like\",\"%Durand%\"]}. " +
  "Vide : {\"email\":[\"is\",\"not set\"]} ; rempli : {\"email\":[\"is\",\"set\"]}.";
