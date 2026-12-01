/**
 * Les dirigeants d'une entreprise, tels que le registre de l'État les publie.
 *
 * ── Pourquoi on lit des personnes, ici et nulle part ailleurs ───────────────
 *
 * `fiche.ts` ne touche à aucune personne. Ce module-ci existe pour UN usage,
 * demandé par le propriétaire le 12/10/2026 : « Compléter » la fiche d'une
 * entreprise de son CRM — savoir à qui s'adresser quand on la démarche. Ce sont
 * les mandataires d'une société, publiés au registre national des entreprises.
 *
 * ── Ce qu'on en garde ───────────────────────────────────────────────────────
 *
 * Un prénom, un nom, une qualité (« Gérant », « Président de SAS »). Le registre
 * rend aussi l'année et le mois de naissance, et la nationalité : ils ne sont
 * PAS lus. Trois dirigeants au plus : au-delà, c'est un conseil
 * d'administration, pas un interlocuteur.
 *
 * ── Qui passe devant ────────────────────────────────────────────────────────
 *
 * Relevé le 12/10/2026 sur 38 entreprises : le registre range sous
 * « dirigeants » des gérants et des présidents, mais aussi des administrateurs
 * (16), des représentants des salariés (8) et des commissaires aux comptes (9).
 * Ceux qui MÈNENT l'entreprise passent devant ; un commissaire aux comptes la
 * contrôle, il ne la dirige pas : il n'est jamais rendu.
 *
 * ⚠️  Une entreprise qui s'est opposée à la diffusion de ses données
 *     (`statut_diffusion` autre que « O ») n'a pas de dirigeant pour nous, même
 *     si le registre en rend un.
 *
 * ⚠️  Jamais les ÉLUS d'une collectivité (`complements › collectivite_territoriale
 *     › elus`) : l'appel ne les demande même pas (`registre.ts`, `minimal=true`).
 *     Et un organisme de droit public (commune, département, chambre
 *     consulaire…) n'a pas de dirigeant pour nous : le registre n'en rend
 *     aucun aujourd'hui (vérifié sur douze d'entre eux le 12/10/2026) ; s'il en
 *     rendait demain, ce seraient ses élus.
 *
 * ⚠️  PUR.
 */

export interface Dirigeant {
  /** « Camille DUPONT », ou la dénomination d'une société dirigeante. */
  nom: string;
  /** « Gérant », « Président de SAS » — vide quand le registre ne le dit pas. */
  qualite: string;
}

export const DIRIGEANTS_LUS = 3;

const texte = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const nonDiffusible = (v: string): boolean => /non[\s-]*diffusible/i.test(v);

/** Les formes juridiques « 7… » : l'État, les collectivités, les établissements publics administratifs. */
const DROIT_PUBLIC = /^7\d{3}$/;
/** Un commissaire aux comptes contrôle l'entreprise : ce n'est pas à lui qu'on s'adresse. */
const CONTROLE = /commissaire aux comptes/i;
/** Ceux qui la mènent — et le liquidateur : il dit, à lui seul, où en est l'entreprise. */
const MENE = /g[ée]rant|pr[ée]sident|direct(?:eur|rice)|dirigeant|exploitant|entrepreneur|liquidateur/i;

/** « CAMILLE MARIE » → « Camille » : le premier prénom, écrit comme un prénom. */
function premierPrenom(prenoms: string): string {
  const premier = prenoms.split(/[\s,]+/)[0] ?? "";
  return premier.toLowerCase().replace(/(^|-)(\p{L})/gu, (_tout, avant: string, lettre: string) => `${avant}${lettre.toUpperCase()}`);
}

/** Un résultat du registre → ses dirigeants : ceux qui mènent d'abord, puis les autres, dans l'ordre du registre. */
export function lireDirigeants(resultat: unknown): Dirigeant[] {
  if (typeof resultat !== "object" || resultat === null) return [];
  const r = resultat as Record<string, unknown>;
  if (r.statut_diffusion !== "O" || !Array.isArray(r.dirigeants)) return [];
  // Le code d'une forme juridique est un texte au registre ; rendu en nombre, il reste le même code.
  if (DROIT_PUBLIC.test(typeof r.nature_juridique === "number" ? String(r.nature_juridique) : texte(r.nature_juridique))) return [];

  const lus: Dirigeant[] = [];
  for (const brut of r.dirigeants) {
    if (typeof brut !== "object" || brut === null) continue;
    const d = brut as Record<string, unknown>;
    const qualite = texte(d.qualite);
    if (CONTROLE.test(qualite)) continue;
    const nom = texte(d.type_dirigeant) === "personne morale" ? texte(d.denomination) : [premierPrenom(texte(d.prenoms)), texte(d.nom).toUpperCase()].filter(Boolean).join(" ");
    if (!nom || nonDiffusible(nom)) continue;
    // Une personne à deux mandats (président ET directeur général) n'est dite qu'une fois, sous le premier.
    if (!lus.some((l) => l.nom === nom)) lus.push({ nom, qualite: nonDiffusible(qualite) ? "" : qualite });
  }
  // Un tri stable : à rang égal, l'ordre du registre.
  const rang = (d: Dirigeant): number => (MENE.test(d.qualite) ? 0 : 1);
  return lus.sort((a, b) => rang(a) - rang(b)).slice(0, DIRIGEANTS_LUS);
}
