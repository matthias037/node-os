import type { Etude } from "@/lib/marketseek/types";

/**
 * Une étude terminée, mise en texte pour devenir un document de suivi
 * (26/10/2026). Le verdict d'abord, puis la synthèse, les actions, chaque
 * section, ce que l'étude n'a pas pu établir, et la liste numérotée des sources
 * — les références [n] du texte y renvoient.
 *
 * Module PUR : testé tel quel.
 */

/** L'objectif tel qu'il se lit : sans l'exigence de forme ajoutée pour le moteur. */
export function objectifAffiche(objectif: string): string {
  return objectif.replace(/\s*Termine par un verdict clair[\s\S]*$/, "").trim();
}

export function etudeEnTexte(e: Etude): string {
  const s = e.synthese;
  const lignes: string[] = [];
  if (s?.verdict) lignes.push("## Verdict", "", s.verdict, "");
  if (s?.resume) lignes.push("## Synthèse", "", s.resume, "");
  if (s?.recommandations.length) {
    lignes.push("## Ce qu'il faut faire", "");
    s.recommandations.forEach((r, i) => lignes.push(`${i + 1}. **${r.titre}** — ${r.detail}`));
    lignes.push("");
  }
  if (s?.position) lignes.push("## Votre position", "", s.position, "");
  for (const sec of e.sections) lignes.push(`## ${sec.titre}`, "", sec.contenu, "");
  if (s?.limites.length) {
    lignes.push("## Ce que l'étude n'a pas pu établir", "");
    for (const l of s.limites) lignes.push(`- ${l}`);
    lignes.push("");
  }
  if (e.sources.length) {
    lignes.push("## Sources", "");
    for (const src of e.sources) lignes.push(`${src.n}. ${src.titre} — ${src.url}`);
  }
  return lignes.join("\n").trim();
}

/** La phrase qui nomme le document : la question posée. */
export function demandeDeLEtude(e: Etude): string {
  const objectif = objectifAffiche(e.objectif);
  return objectif || `Étude de marché : ${e.sujet}${e.perimetre ? ` (${e.perimetre})` : ""}`;
}
