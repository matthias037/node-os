import type { ColonneLigne } from "@/config/erp";

/**
 * Deux règles de saisie du formulaire générique, hors composant — pour être
 * éprouvées sans navigateur.
 */

/**
 * Le champ `name` d'un formulaire de MODIFICATION.
 *
 * Quelques doctypes se nomment à la création (`autoname: Prompt` — une
 * opération d'atelier) : leur formulaire porte alors un champ `name`. Le
 * renvoyer en modification demanderait à Frappe d'enregistrer le document sous
 * un autre nom, ce que ce chemin ne sait pas faire.
 */
export function nomFige(champ: string, modification: boolean): boolean {
  return modification && champ === "name";
}

/**
 * La première ligne gardée à laquelle il manque une colonne obligatoire, dite
 * en clair — ou `null` si toutes sont complètes.
 *
 * Un nombre obligatoire doit valoir plus que zéro : « 0 minute » n'est pas un
 * temps d'opération.
 */
export function ligneIncomplete(colonnes: readonly ColonneLigne[], lignes: readonly Record<string, unknown>[]): string | null {
  for (const [rang, ligne] of lignes.entries()) {
    for (const colonne of colonnes) {
      if (!colonne.requis) continue;
      const valeur = ligne[colonne.nom];
      const numerique = colonne.type === "nombre" || colonne.type === "montant";
      const manque = numerique ? !(Number(valeur) > 0) : String(valeur ?? "").trim() === "";
      if (manque) return `Ligne ${rang + 1} : ${colonne.libelle.toLowerCase()} est à renseigner.`;
    }
  }
  return null;
}
