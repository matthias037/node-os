import type { SourceAgendaId } from "@/config/connecteurs";
import type { ElementAgenda } from "@/lib/agenda/ics";
import { horodatageFrappe } from "@/lib/pointage/horloge";

/**
 * Ce que les AUTRES logiciels mettent dans le calendrier de Projets.
 *
 * « Fais en sorte que cette app fonctionne comme il faut avec les autres
 *  logiciels » — le propriétaire, 18/10/2026. Les relances du CRM et les congés
 * partaient déjà dans l'agenda Google ou Outlook de la personne (`lireAgenda`),
 * mais le calendrier de NØDE OS lui-même ne les montrait pas : il fallait
 * quitter NØDE OS pour voir sa semaine entière.
 *
 * Le calendrier lit donc la MÊME source que l'agenda relié — mêmes filtres sur
 * la personne, mêmes droits (forfait, rôle, écrans retirés) — et en reçoit une
 * forme simple, en heure de Paris.
 *
 * ⚠️  Les tâches de projet n'y sont pas : le calendrier les lit déjà toutes, avec
 *     leurs dates de début et de fin. Les rendez-vous non plus : ils ont leur
 *     propre lecture (`/api/agenda/rendez-vous`), qui permet de les retirer.
 *
 * PUR.
 */

/** Les sources que le calendrier demande à `lireAgenda`. */
export const SOURCES_DU_CALENDRIER: readonly SourceAgendaId[] = ["relances", "conges", "absences"];

/** « planning » : un créneau du planning d'équipe, lu à part (`/api/planning/moi`). */
export type GenreEcheance = "relance" | "conge" | "absence" | "planning";

export interface Echeance {
  uid: string;
  genre: GenreEcheance;
  titre: string;
  /** L'écran de NØDE OS où on la retrouve, en chemin relatif (« /crm/relances/12 »). */
  lien: string | null;
  /** Premier et dernier jour, « AAAA-MM-JJ », à Paris. */
  jour: string;
  dernierJour: string;
  /** « HH:MM » à Paris ; `null` pour la journée entière. */
  debut: string | null;
  fin: string | null;
}

const GENRES: Record<string, GenreEcheance> = { Relance: "relance", Congé: "conge", Absence: "absence" };

/** L'élément de l'agenda, tel que le calendrier l'affiche — ou `null` pour une catégorie qu'il ne montre pas. */
export function versEcheance(e: ElementAgenda): Echeance | null {
  const genre = GENRES[e.categorie ?? ""];
  if (!genre) return null;
  const commun = { uid: e.uid, genre, titre: e.titre, lien: e.lien ?? null };
  if (e.jourEntier) {
    return { ...commun, jour: e.premierJour, dernierJour: e.dernierJour, debut: null, fin: null };
  }
  const debut = horodatageFrappe(e.debut);
  const fin = horodatageFrappe(e.fin);
  return {
    ...commun,
    jour: debut.slice(0, 10),
    dernierJour: debut.slice(0, 10),
    debut: debut.slice(11, 16),
    // Une fin le lendemain n'a pas de place dans la journée : l'échéance garde sa demi-heure d'affichage.
    fin: fin.slice(0, 10) === debut.slice(0, 10) && fin.slice(11, 16) > debut.slice(11, 16) ? fin.slice(11, 16) : null,
  };
}
