import { jourIcs, type ElementAgenda } from "@/lib/agenda/ics";
import { description, type Contexte } from "@/lib/agenda/lecture";
import { lienDeVisio } from "@/lib/mail/rendez-vous-propose";
import { instantFrappe } from "@/lib/pointage/horloge";

/**
 * Les rendez-vous ENREGISTRÉS dans NØDE OS — ce qu'une personne a choisi de
 * garder, depuis la carte « Ajouter à l'agenda » de NØDE Mail.
 *
 * Ils vivent dans notre base (`rendez_vous`, migration 081, qui dit pourquoi pas
 * chez Frappe), s'affichent dans le calendrier de Projets, et partent dans
 * l'agenda « NØDE OS » de la personne — miroir Google ou Outlook, lien
 * d'abonnement — comme ses relances, ses tâches et ses congés : c'est la source
 * « Mes rendez-vous » (`config/connecteurs.ts`).
 *
 * ⚠️  PUR : la saisie relue, et l'événement que l'agenda en reçoit. La base est
 *     dans `enregistres-depot.ts`.
 */

/** Ce qu'une personne enregistre — relu ici, champ par champ, avant d'entrer en base. */
export interface SaisieRendezVous {
  titre: string;
  /** « AAAA-MM-JJ », à Paris. */
  jour: string;
  /** Le dernier jour d'un événement sur plusieurs jours (sans heure), ou `null`. */
  dernierJour: string | null;
  /** « HH:MM », heure murale de Paris ; `null` : la journée entière. */
  debut: string | null;
  fin: string | null;
  lieu: string;
  /** Un lien de visioconférence d'un service reconnu, ou `null`. */
  visio: string | null;
  /** D'où il vient : « D'après l'e-mail … ». */
  note: string;
  /** L'identifiant du message d'origine, s'il y en a un. */
  origine: string | null;
}

export interface RendezVousEnregistre extends SaisieRendezVous {
  id: string;
  modifieLe: Date;
}

/**
 * Le préfixe de l'`origine` d'un rendez-vous IMPORTÉ d'un fichier d'agenda
 * (`import-ics.ts`). Sans lui, l'origine est l'identifiant d'un e-mail.
 *
 * ⚠️  Un rendez-vous importé n'a pas d'e-mail : « Voir l'e-mail » et le lien de
 *     retour de l'agenda ne doivent pas mener à `/mail?message=ics-…`, qui
 *     n'existe pas.
 */
export const PREFIXE_IMPORT = "ics-";

/** Vrai si l'origine est un e-mail de NØDE Mail (et non un fichier importé ou une saisie à la main). */
export const origineMail = (origine: string | null | undefined): boolean =>
  Boolean(origine) && !origine!.startsWith(PREFIXE_IMPORT);

/** Au plus deux semaines pour un événement sur plusieurs jours — la même borne que la relecture de l'IA. */
const JOURS_MAX = 14;

const estJour = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && jourIcs(v) !== null;
const estHeure = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const ecart = (de: string, a: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

/** Une chaîne, sans ses blancs en trop, ou `""`. */
function texte(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
}

/**
 * La saisie relue, ou `null` si elle ne tient pas.
 *
 * ⚠️  Volontairement STRICTE : elle arrive du navigateur. Un champ de trop est
 *     ignoré ; un champ faux fait tout refuser plutôt que d'enregistrer un
 *     rendez-vous à moitié juste. Un lien de visio doit être celui d'un service
 *     reconnu, à son nom d'hôte exact (`lienDeVisio`) : il partira dans
 *     l'agenda de la personne, avec notre caution.
 */
export function saisieValide(brut: unknown): SaisieRendezVous | null {
  if (!brut || typeof brut !== "object") return null;
  const x = brut as Record<string, unknown>;

  const titre = texte(x.titre);
  const jour = texte(x.jour);
  if (!titre || titre.length > 200 || !estJour(jour)) return null;

  const dernierJour = texte(x.dernierJour) || null;
  const debut = texte(x.debut) || null;
  const fin = texte(x.fin) || null;
  if (dernierJour && (!estJour(dernierJour) || ecart(jour, dernierJour) < 1 || ecart(jour, dernierJour) > JOURS_MAX || debut)) return null;
  if (debut && !estHeure(debut)) return null;
  if (fin && (!debut || !estHeure(fin) || fin <= debut)) return null;

  const lieu = texte(x.lieu);
  const note = texte(x.note);
  if (lieu.length > 200 || note.length > 600) return null;

  const visioBrute = texte(x.visio);
  const visio = visioBrute ? (lienDeVisio(visioBrute)?.url ?? null) : null;
  if (visioBrute && visio !== visioBrute) return null;

  const origine = texte(x.origine) || null;
  if (origine && !/^[\w.-]{1,140}$/.test(origine)) return null;

  return { titre, jour, dernierJour, debut, fin, lieu, visio, note, origine };
}

/**
 * L'événement que l'agenda reçoit pour ce rendez-vous.
 *
 * Un rendez-vous à heure dite OCCUPE la personne (on ne lui propose pas autre
 * chose à cette heure-là) ; une journée sans heure — un salon, une livraison —
 * ne bloque pas l'agenda. Le lieu et le lien de visio vont dans la
 * description : le format commun des échéances n'a pas de champ « lieu ».
 *
 * Le lien de retour mène au MESSAGE d'où vient le rendez-vous, quand il y en a
 * un : c'est là qu'on retrouve le contexte. Sinon, au calendrier de Projets.
 */
export function enregistreEnElement(r: RendezVousEnregistre, c: Contexte): ElementAgenda {
  const lien = c.lienDe(origineMail(r.origine) ? `/mail?message=${encodeURIComponent(r.origine!)}` : "/gantt?vue=semaine");
  const commun = {
    uid: `rendez-vous-${r.id}@${c.domaine}`,
    titre: r.titre,
    detail: description([r.lieu ? `Lieu : ${r.lieu}` : null, r.visio ? `Visio : ${r.visio}` : null, r.note || null], lien),
    lien,
    categorie: "Rendez-vous",
    modifie: r.modifieLe,
  };
  if (!r.debut) {
    return { ...commun, occupe: false, jourEntier: true, premierJour: r.jour, dernierJour: r.dernierJour ?? r.jour };
  }
  const debut = new Date(instantFrappe(`${r.jour} ${r.debut}:00`));
  const fin = r.fin ? new Date(instantFrappe(`${r.jour} ${r.fin}:00`)) : new Date(debut.getTime() + 3_600_000);
  return { ...commun, occupe: true, jourEntier: false, debut, fin };
}

/** Le dernier jour qu'il occupe — pour savoir s'il touche une période. */
export const finDuRendezVous = (r: Pick<SaisieRendezVous, "jour" | "dernierJour">) => r.dernierJour ?? r.jour;
