import "server-only";

import {
  getDocOnTarget,
  createDocOnTarget,
  updateDocOnTarget,
  listDocsOnTarget,
  callMethodOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import { heureDeChamp } from "@/lib/pointage/etat-codes";

/**
 * Des pointages à l'assiduité.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * QUI FAIT LA CONVERSION, ET POURQUOI PAS NOUS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ERPNext sait déjà transformer des pointages en journées d'assiduité : la tâche
 * planifiée `shift_type.process_auto_attendance_for_all_shifts` tourne chaque
 * nuit, et elle EXISTE bien sur le site (vérifié). L'ordonnanceur Frappe est
 * actif — 7 507 tâches journalisées.
 *
 * ⚠️  Réécrire ce calcul aurait été une faute. Il gère les heures à cheval sur
 *     minuit, les jours fériés, les congés déjà posés, les seuils de demi-
 *     journée, et il alimente la paie par les chemins qu'ERPNext attend. Une
 *     deuxième implémentation aurait divergé au premier cas de bord, et c'est le
 *     bulletin du salarié qui en aurait porté la trace.
 *
 * Notre travail est donc de POSER LA CONFIGURATION correctement, et de la rendre
 * lisible — pas de recalculer.
 *
 * ── ⚠️  CE QU'ACTIVER L'ASSIDUITÉ IMPLIQUE VRAIMENT ────────────────────────
 *
 * Les seuils « absent » et « demi-journée » restent à ZÉRO : une journée courte
 * ne devient pas une absence. Mais il faut être exact sur ce qui suit, parce
 * qu'un commentaire prétendait ici le contraire, et qu'une vérification en
 * production l'a démenti :
 *
 * ⚠️  ERPNext MARQUE « ABSENT » CHAQUE JOUR OUVRÉ SANS POINTAGE, pour tout
 *     salarié rattaché à l'horaire, et il SOUMET ces fiches. Ce n'est pas
 *     désactivable : `_process()` appelle `mark_absent_for_dates_with_no_
 *     attendance()` sans condition, et rattacher est obligatoire — le quart
 *     d'un pointage est recalculé à chaque validation depuis
 *     `Employee.default_shift`, donc le poser nous-mêmes ne sert à rien.
 *
 *     Conséquences, à dire au client plutôt qu'à masquer : ne rattacher que les
 *     personnes qui pointent réellement, et corriger une absence à la main si
 *     quelqu'un a oublié son code.
 *
 * ── ⚠️  ET LE PIÈGE QUI RENDAIT CELA INTENABLE ────────────────────────────
 *
 * Sans LISTE DE JOURS DE REPOS, ERPNext ne sait pas qu'un dimanche n'est pas un
 * jour ouvré. Le site du client n'en avait AUCUNE — ni sur la société, ni sur
 * les salariés. Chaque samedi et chaque dimanche seraient donc devenus une
 * absence soumise, pour tout le monde, jusque dans la paie.
 *
 * `assurerJoursDeRepos()` en pose donc une avant d'activer quoi que ce soit.
 *
 * ── L'accord avec la borne ────────────────────────────────────────────────
 *
 * `determine_check_in_and_check_out` vaut « Alternating entries as IN and OUT
 * during the same shift » : c'est exactement la règle de la borne, qui n'a qu'un
 * bouton et alterne. Choisir « Strictly based on Log Type » donnerait le même
 * résultat aujourd'hui, mais lierait le calcul à un champ que la borne ne laisse
 * pas choisir — et la première pointeuse tierce branchée le ferait diverger.
 */

export interface HoraireVue {
  nom: string;
  debut: string;
  fin: string;
  actif: boolean;
  /** Jusqu'où ERPNext a lu les pointages. C'est ce qui rend le silence lisible. */
  derniereConversion: string | null;
  /** Date à partir de laquelle l'assiduité est calculée. */
  depuis: string | null;
  salariesRattaches: number;
}

/** Le nom du quart posé par NØDE OS. Un seul, volontairement. */
export const NOM_HORAIRE = "Horaires de l'entreprise";

export async function lireHoraire(cible: FrappeTarget): Promise<HoraireVue | null> {
  const doc = await getDocOnTarget<{
    name: string;
    start_time?: string;
    end_time?: string;
    enable_auto_attendance?: number;
    last_sync_of_checkin?: string;
    process_attendance_after?: string;
  }>(cible, "Shift Type", NOM_HORAIRE);
  if (!doc) return null;

  let rattaches = 0;
  try {
    const liste = await listDocsOnTarget<{ name: string }>(cible, "Employee", {
      fields: ["name"],
      filters: { default_shift: NOM_HORAIRE, status: "Active" },
      limit: 500,
    });
    rattaches = liste.length;
  } catch {
    /* pas de droit sur le personnel : on rend quand même l'horaire */
  }

  return {
    nom: doc.name,
    // ⚠️  « 9:00:00 », pas « 09:00:00 » : voir `heureDeChamp`.
    debut: heureDeChamp(doc.start_time),
    fin: heureDeChamp(doc.end_time),
    actif: doc.enable_auto_attendance === 1,
    derniereConversion: doc.last_sync_of_checkin ?? null,
    depuis: doc.process_attendance_after ?? null,
    salariesRattaches: rattaches,
  };
}

/**
 * Pose ou met à jour l'horaire de l'entreprise.
 *
 * ⚠️  `process_attendance_after` est fixé au JOUR DE LA MISE EN PLACE, et n'est
 *     jamais reculé ensuite. Sans lui, ERPNext remonterait jusqu'au premier
 *     pointage connu et fabriquerait de l'assiduité pour des journées que
 *     personne n'a vérifiées — y compris avant que l'entreprise n'ait décidé de
 *     pointer.
 */
export async function poserHoraire(
  cible: FrappeTarget,
  debut: string,
  fin: string,
): Promise<void> {
  const existant = await getDocOnTarget<{ name: string }>(cible, "Shift Type", NOM_HORAIRE);

  const valeurs = {
    start_time: `${debut}:00`,
    end_time: `${fin}:00`,
    enable_auto_attendance: 1,
    // La règle de la borne : un bouton, des entrées qui alternent.
    determine_check_in_and_check_out: "Alternating entries as IN and OUT during the same shift",
    working_hours_calculation_based_on: "First Check-in and Last Check-out",
    // Une heure de battement de part et d'autre : arriver en avance ou partir en
    // retard reste du travail, et un pointage hors de la fenêtre serait ignoré
    // sans que personne ne comprenne pourquoi.
    begin_check_in_before_shift_start_time: 60,
    allow_check_out_after_shift_end_time: 60,
    // ⚠️  À ZÉRO, donc inactifs. Voir l'en-tête : déclarer une absence est un
    //     jugement, pas un calcul.
    working_hours_threshold_for_absent: 0,
    working_hours_threshold_for_half_day: 0,
    mark_auto_attendance_on_holidays: 0,
  };

  // ⚠️  AVANT d'activer : sans jours de repos, le premier week-end devient deux
  //     absences soumises pour tout le personnel rattaché.
  const repos = await assurerJoursDeRepos(cible);

  if (existant) {
    await updateDocOnTarget(cible, "Shift Type", NOM_HORAIRE, { ...valeurs, holiday_list: repos });
    return;
  }

  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  await createDocOnTarget(cible, "Shift Type", {
    __newname: NOM_HORAIRE,
    name: NOM_HORAIRE,
    ...valeurs,
    holiday_list: repos,
    process_attendance_after: aujourdhui,
  });
}

/** Le nom de la liste posée par NØDE OS. */
export const NOM_REPOS = "Jours de repos";

/**
 * Garantit une liste de jours de repos couvrant au moins l'année à venir.
 *
 * ⚠️  ON CALCULE LES DATES NOUS-MÊMES, plutôt que d'appeler `get_weekly_off_
 *     dates` d'ERPNext : cette méthode modifie le document EN MÉMOIRE et ne
 *     l'enregistre pas — `run_doc_method` ne sauvegarde rien. Il faudrait relire
 *     puis réécrire, pour un résultat identique. Savoir qu'un 5 septembre 2026
 *     est un samedi n'est pas une règle métier d'ERPNext : c'est le calendrier.
 *
 * ⚠️  ELLE NE CONTIENT QUE LES WEEK-ENDS. Les jours fériés français n'y sont pas,
 *     et c'est délibéré : ils varient (Alsace-Moselle, ponts d'entreprise,
 *     accords de branche), et une liste fausse marquerait absent tout le monde
 *     un 8 mai. Le client complète la liste depuis l'ERP s'il le souhaite.
 *
 * ⚠️  ELLE SE PROLONGE. Une liste qui s'arrête cesse d'exclure les week-ends
 *     SANS RIEN DIRE, et les absences reprennent le lendemain de sa fin.
 */
export async function assurerJoursDeRepos(cible: FrappeTarget): Promise<string> {
  const existante = await getDocOnTarget<{ name: string; to_date?: string }>(
    cible,
    "Holiday List",
    NOM_REPOS,
  );

  const aujourdhui = new Date();
  const finVoulue = new Date(Date.UTC(aujourdhui.getUTCFullYear() + 1, 11, 31));
  const finVoulueTexte = finVoulue.toISOString().slice(0, 10);

  if (existante) {
    const couvre = existante.to_date && existante.to_date >= finVoulueTexte;
    if (couvre) return existante.name;
    // On repart du 1er janvier de l'année en cours : réécrire toute la liste
    // évite d'avoir à fusionner des lignes, et le client n'y perd rien tant
    // qu'il n'y a ajouté que des week-ends.
  }

  const debut = new Date(Date.UTC(aujourdhui.getUTCFullYear(), 0, 1));
  const jours: Array<{ holiday_date: string; description: string; weekly_off: number }> = [];
  for (let t = debut.getTime(); t <= finVoulue.getTime(); t += 86_400_000) {
    const j = new Date(t);
    const jour = j.getUTCDay();
    if (jour !== 0 && jour !== 6) continue;
    jours.push({
      holiday_date: j.toISOString().slice(0, 10),
      description: jour === 0 ? "Dimanche" : "Samedi",
      weekly_off: 1,
    });
  }

  const contenu = {
    holiday_list_name: NOM_REPOS,
    from_date: debut.toISOString().slice(0, 10),
    to_date: finVoulueTexte,
    holidays: jours,
  };

  if (existante) {
    await updateDocOnTarget(cible, "Holiday List", NOM_REPOS, contenu);
    return NOM_REPOS;
  }
  await createDocOnTarget(cible, "Holiday List", { __newname: NOM_REPOS, ...contenu });
  return NOM_REPOS;
}

/**
 * Rattache un salarié à l'horaire.
 *
 * ⚠️  Par `Employee.default_shift`, et non par une `Shift Assignment`. Cette
 *     dernière porte des dates de début et de fin, donc une gestion de planning
 *     que le client n'a pas demandée : il veut savoir qui est là, pas gérer des
 *     rotations. Le quart par défaut suffit et se comprend d'un coup d'œil.
 */
export async function rattacher(cible: FrappeTarget, employe: string): Promise<void> {
  await updateDocOnTarget(cible, "Employee", employe, { default_shift: NOM_HORAIRE });
}

export async function detacher(cible: FrappeTarget, employe: string): Promise<void> {
  await updateDocOnTarget(cible, "Employee", employe, { default_shift: null });
}

/**
 * Avance le repère de lecture des pointages.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  SANS CET APPEL, LA CONVERSION NE SE PRODUIT JAMAIS — ET EN SILENCE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Trouvé en production, après avoir vérifié que TOUT le reste était correct :
 * l'horaire posé, la conversion active, les salariés rattachés, les pointages
 * enregistrés à la bonne heure, la tâche de nuit bien présente. Et zéro journée
 * d'assiduité.
 *
 * ERPNext ne lit pas tous les pointages : il ne traite QUE ceux dont le quart
 * s'est terminé AVANT `last_sync_of_checkin`. Ce champ est le repère qu'une
 * pointeuse physique avance à chaque relève. Laissé vide — et il l'était —
 * la condition « fin de quart < (vide) » n'est jamais vraie : la requête ne
 * retourne rien, la tâche de nuit tourne sans rien faire, et aucune erreur
 * n'apparaît nulle part.
 *
 * ⚠️  NØDE OS TIENT LE RÔLE DE LA POINTEUSE. Il doit donc avancer ce repère,
 *     exactement comme le fait le connecteur biométrique d'ERPNext.
 *
 * ⚠️  ON POSE L'HEURE DU POINTAGE, PAS UNE HEURE FUTURE. Le repère dit « j'ai
 *     relevé jusque-là ». L'avancer au-delà ferait clore des journées que
 *     personne n'a encore fini de travailler : une arrivée du matin deviendrait
 *     une journée complète de zéro heure. Conséquence assumée : la journée est
 *     convertie au premier pointage du lendemain — c'est aussi le comportement
 *     d'un badgeuse réelle — ou tout de suite par « Convertir maintenant ».
 */
export async function avancerSynchro(cible: FrappeTarget, horodatage: string): Promise<void> {
  await updateDocOnTarget(cible, "Shift Type", NOM_HORAIRE, {
    last_sync_of_checkin: horodatage,
  });
}

/**
 * Convertit les pointages en assiduité, tout de suite.
 *
 * ── ⚠️  POURQUOI CE BOUTON EXISTE ─────────────────────────────────────────
 *
 * La conversion est faite chaque nuit par ERPNext. Un dirigeant qui installe le
 * pointage à dix heures du matin ne verrait donc RIEN avant le lendemain — et
 * conclurait que ça ne marche pas. Il faut pouvoir le lui montrer le jour même.
 *
 * ⚠️  `run_doc_method` ET NON `run_scheduled_job`. Ce dernier rend 403 avec la
 *     clé d'un Dirigeant (vérifié) : il exige des droits d'administration du
 *     système, et déclencherait au passage TOUTES les tâches planifiées, pour
 *     tous les quarts. `run_doc_method` n'exécute que la méthode de CE
 *     document-ci.
 */
export async function convertirMaintenant(cible: FrappeTarget): Promise<void> {
  // ⚠️  Le repère d'abord, sinon le bouton ne convertit RIEN : voir
  //     `avancerSynchro`. Ici on le pose à MAINTENANT, ce que le libellé
  //     promet — tout quart déjà terminé devient une journée.
  await avancerSynchro(cible, horodatageFrappe());

  await callMethodOnTarget(cible, "run_doc_method", {
    dt: "Shift Type",
    dn: NOM_HORAIRE,
    method: "process_auto_attendance",
  });
}

export interface JourneeAssiduite {
  salarie: string;
  date: string;
  statut: string;
  heures: number | null;
  entree: string | null;
  sortie: string | null;
}

/** Les dernières journées converties, pour montrer que la chaîne aboutit. */
export async function dernieresJournees(
  cible: FrappeTarget,
  limite = 20,
): Promise<JourneeAssiduite[]> {
  const lignes = await listDocsOnTarget<{
    employee_name?: string;
    employee: string;
    attendance_date: string;
    status: string;
    working_hours?: number;
    in_time?: string;
    out_time?: string;
  }>(cible, "Attendance", {
    fields: [
      "employee",
      "employee_name",
      "attendance_date",
      "status",
      "working_hours",
      "in_time",
      "out_time",
    ],
    orderBy: "attendance_date desc",
    limit: limite,
  });

  return lignes.map((l) => ({
    salarie: l.employee_name || l.employee,
    date: l.attendance_date,
    statut: l.status,
    heures: typeof l.working_hours === "number" ? l.working_hours : null,
    entree: l.in_time?.slice(11, 16) ?? null,
    sortie: l.out_time?.slice(11, 16) ?? null,
  }));
}
