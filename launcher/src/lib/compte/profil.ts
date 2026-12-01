/**
 * Le profil d'une personne — les règles, hors de tout composant.
 *
 * ── Ce qu'une personne règle elle-même ──────────────────────────────────────
 *
 * Son nom d'affichage et son mot de passe. Pas son adresse (c'est son
 * identifiant de connexion, et celui que ses collègues connaissent), pas son
 * rôle (c'est le Dirigeant qui le donne), pas son entreprise.
 */

export const NOM_MIN = 2;
export const NOM_MAX = 100;
export const MOT_DE_PASSE_MIN = 8;

/** Espaces normalisés, longueur bornée ; `null` si le nom ne tient pas. */
export function nettoyerNom(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const nom = brut.replace(/\s+/g, " ").trim();
  if (nom.length < NOM_MIN || nom.length > NOM_MAX) return null;
  return nom;
}

/** « Jean Dupont » → prénom « Jean », nom « Dupont » ; « Anne » → prénom seul. */
export function separerNom(nom: string): { prenom: string; nomDeFamille: string } {
  const [prenom, ...reste] = nom.trim().split(/\s+/);
  return { prenom: prenom ?? "", nomDeFamille: reste.join(" ") };
}

/** « Jean Dupont » → « JD », « anne » → « A », une adresse → sa première lettre. */
export function initiales(nom: string | null, repli = ""): string {
  const base = (nom ?? "").trim() || repli.trim();
  if (!base) return "?";
  const mots = base.split(/\s+/).filter(Boolean);
  if (mots.length >= 2) return (mots[0][0] + mots[mots.length - 1][0]).toUpperCase();
  return base[0].toUpperCase();
}

/**
 * Ce qu'on vérifie AVANT d'envoyer un nouveau mot de passe — Frappe applique
 * ensuite sa propre politique de robustesse, et son refus est affiché tel quel.
 */
export function controlerNouveauMotDePasse(
  nouveau: string,
  confirmation: string,
  ancien: string,
): string | null {
  if (nouveau.length < MOT_DE_PASSE_MIN) {
    return `Au moins ${MOT_DE_PASSE_MIN} caractères.`;
  }
  if (nouveau !== confirmation) return "La confirmation ne correspond pas.";
  if (nouveau === ancien) return "Le nouveau mot de passe est identique à l'ancien.";
  return null;
}
