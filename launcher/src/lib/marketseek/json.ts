/**
 * Lire l'objet JSON d'une réponse de modèle — y compris quand il est abîmé.
 *
 * ── Ce que la recette a montré ──────────────────────────────────────────────
 *
 * Même en mode « objet JSON », un modèle qui écrit plusieurs milliers de
 * caractères de Markdown dans un champ finit par y laisser un retour à la
 * ligne brut, ou un guillemet non échappé (« le segment "premium" »). Un
 * `JSON.parse` sec échouait, l'étape était retentée à l'aveugle, et au
 * troisième échec l'étude entière tombait. On répare ce qui se répare, dans
 * l'ordre du plus sûr au plus hardi, et l'on ne renonce qu'après.
 *
 * Sans `server-only` ni import : testé tel quel.
 */

export function extraireJson<T>(texte: string): T | null {
  let t = texte.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  }
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  const candidats = [t];
  if (debut !== -1 && fin > debut) candidats.push(t.slice(debut, fin + 1));
  for (const c of candidats) {
    const retours = echapperRetoursDansChaines(c);
    for (const variante of [c, retours, echapperGuillemetsInterieurs(retours)]) {
      try {
        return JSON.parse(variante) as T;
      } catch {
        // variante suivante
      }
    }
  }
  return null;
}

/**
 * Échappe les retours à la ligne et tabulations laissés BRUTS à l'intérieur
 * des chaînes. Hors des chaînes, rien n'est touché.
 */
export function echapperRetoursDansChaines(t: string): string {
  let sortie = "";
  let dansChaine = false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (dansChaine) {
      if (ch === "\\" && i + 1 < t.length) {
        sortie += ch + t[i + 1];
        i += 1;
        continue;
      }
      if (ch === '"') dansChaine = false;
      else if (ch === "\n") { sortie += "\\n"; continue; }
      else if (ch === "\r") { sortie += "\\r"; continue; }
      else if (ch === "\t") { sortie += "\\t"; continue; }
    } else if (ch === '"') {
      dansChaine = true;
    }
    sortie += ch;
  }
  return sortie;
}

/**
 * Échappe un guillemet non échappé À L'INTÉRIEUR d'une chaîne.
 *
 * Heuristique : un guillemet ferme la chaîne s'il est suivi — après des
 * blancs — d'une virgule, d'une accolade, d'un crochet, de deux-points ou de
 * la fin ; sinon c'est un guillemet du texte. « il a dit "oui", puis » serait
 * mal lu : c'est le prix d'une réparation sans grammaire, et la variante
 * n'est essayée qu'après les autres.
 */
export function echapperGuillemetsInterieurs(t: string): string {
  let sortie = "";
  let dansChaine = false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (!dansChaine) {
      if (ch === '"') dansChaine = true;
      sortie += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < t.length) {
      sortie += ch + t[i + 1];
      i += 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < t.length && /\s/.test(t[j])) j += 1;
      const suivant = t[j];
      if (suivant === undefined || suivant === "," || suivant === "}" || suivant === "]" || suivant === ":") {
        dansChaine = false;
        sortie += ch;
      } else {
        sortie += '\\"';
      }
      continue;
    }
    sortie += ch;
  }
  return sortie;
}
