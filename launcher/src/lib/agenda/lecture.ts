import { RELANCE_A_FAIRE } from "@/config/crm";
import type { SourceAgendaId } from "@/config/connecteurs";
import { instantFrappe } from "@/lib/pointage/horloge";
import type { ElementAgenda } from "@/lib/agenda/ics";

/**
 * Ce qui entre dans l'agenda d'une personne.
 *
 * ── Les échéances de CETTE personne, lues par le compte de service ──────────
 *
 * Un agenda relit le lien sans session : il n'y a pas de cookie dont hériter
 * les droits. La lecture se fait donc avec la clé de l'espace, et c'est le
 * FILTRE qui fait la frontière — la relance « assignée à », la tâche dont la
 * personne est responsable, le congé de sa fiche salarié.
 *
 * ⚠️  Chaque lecture ci-dessous porte donc un filtre sur la personne, et les
 *     tests le vérifient un par un. Une source ajoutée sans ce filtre mettrait
 *     les échéances de toute l'entreprise dans l'agenda de chacun. La seule
 *     exception est « absences », réservée au Dirigeant et écartée en amont
 *     (`sourcesOuvertes`).
 *
 * ── Ce qui n'y entre jamais ─────────────────────────────────────────────────
 *
 * Ni montant, ni nom de client, ni motif de congé. Un agenda se partage, se
 * projette en réunion, se synchronise sur un téléphone personnel : il ne reçoit
 * que ce qu'il faut pour savoir QUOI faire et QUAND, et le lien pour le reste.
 */

/** La lecture d'un doctype, telle que la fait `listDocsOnTarget` — injectée pour être testée sans Frappe. */
export type Lire = <T>(
  doctype: string,
  params: { fields: string[]; filters?: unknown; limit?: number; orderBy?: string },
) => Promise<T[]>;

export interface LigneRelance {
  /** ⚠️  Un NOMBRE chez Frappe : les relances du CRM sont numérotées (1, 2, 3…), pas nommées. */
  name: string | number;
  title?: string | null;
  priority?: string | null;
  due_date?: string | null;
  modified: string;
}

export interface LigneTache {
  name: string;
  subject?: string | null;
  priority?: string | null;
  exp_end_date?: string | null;
  project?: string | null;
  modified: string;
}

export interface LigneConge {
  name: string;
  employee?: string | null;
  employee_name?: string | null;
  from_date?: string | null;
  to_date?: string | null;
  half_day?: number | null;
  modified: string;
}

export interface Contexte {
  /** Le domaine de l'espace : il rend chaque identifiant unique d'une entreprise à l'autre. */
  domaine: string;
  /** Construit l'adresse d'un écran de l'espace. */
  lienDe: (chemin: string) => string;
}

const jour = (valeur: string) => valeur.slice(0, 10);

function modifie(horodatage: string): Date {
  const t = instantFrappe(horodatage);
  // Jamais l'heure courante en repli : le fichier ne serait plus le même d'une
  // lecture à l'autre, et l'agenda le retéléchargerait à chaque fois.
  return new Date(Number.isNaN(t) ? 0 : t);
}

/**
 * La ligne de description : ce qu'il faut savoir, puis où le retrouver.
 *
 * ⚠️  Le lien est RÉPÉTÉ dans la description, et ce n'est pas un doublon :
 *     Google Agenda n'affiche pas la propriété `URL` d'un événement. Sans cette
 *     ligne, l'échéance n'aurait aucun chemin de retour vers NØDE OS.
 */
export function description(lignes: Array<string | null | undefined>, lien: string): string {
  return [...lignes.filter(Boolean), `Ouvrir dans NØDE OS : ${lien}`].join("\n");
}

/** Une relance : à l'heure dite, ou sur la journée quand aucune heure n'a été donnée. */
export function relanceEnElement(l: LigneRelance, c: Contexte): ElementAgenda | null {
  const echeance = (l.due_date ?? "").trim();
  if (!echeance) return null;

  const nom = String(l.name);
  const lien = c.lienDe(`/crm/relances/${encodeURIComponent(nom)}`);
  const commun = {
    uid: `relance-${nom}@${c.domaine}`,
    titre: `Relance : ${(l.title ?? "").trim() || "sans intitulé"}`,
    detail: description([l.priority === "High" ? "Priorité haute" : null], lien),
    lien,
    categorie: "Relance",
    modifie: modifie(l.modified),
  };

  // ⚠️  Le champ est une date-heure chez Frappe, mais notre formulaire ne
  //     demande qu'un JOUR : l'heure vaut alors minuit. Un rendez-vous à 0 h 00
  //     dans l'agenda serait une fausse précision — c'est une journée.
  const heure = echeance.slice(11, 19);
  if (!heure || heure === "00:00:00") {
    return { ...commun, jourEntier: true, premierJour: jour(echeance), dernierJour: jour(echeance) };
  }

  const debut = instantFrappe(echeance);
  if (Number.isNaN(debut)) return null;
  return { ...commun, jourEntier: false, debut: new Date(debut), fin: new Date(debut + 30 * 60_000) };
}

/** Une tâche : le jour où elle doit être rendue. */
export function tacheEnElement(l: LigneTache, c: Contexte, projets: ReadonlyMap<string, string>): ElementAgenda | null {
  const echeance = (l.exp_end_date ?? "").trim();
  if (!echeance) return null;

  const lien = c.lienDe(`/gantt/taches/${encodeURIComponent(l.name)}`);
  const projet = l.project ? (projets.get(l.project) ?? null) : null;
  return {
    uid: `tache-${l.name}@${c.domaine}`,
    titre: `Échéance : ${(l.subject ?? "").trim() || "tâche sans intitulé"}`,
    detail: description(
      [projet ? `Projet : ${projet}` : null, l.priority === "High" || l.priority === "Urgent" ? "Priorité haute" : null],
      lien,
    ),
    lien,
    categorie: "Tâche",
    modifie: modifie(l.modified),
    jourEntier: true,
    premierJour: jour(echeance),
    dernierJour: jour(echeance),
  };
}

/**
 * Un congé validé.
 *
 * ⚠️  Le MOTIF n'est pas lu — le champ `leave_type` n'est même pas demandé à
 *     Frappe. « Congé maladie » dans un agenda partagé avec l'équipe serait une
 *     donnée de santé rendue publique par un réglage que personne n'a vu.
 *
 * @param deSoi Vrai pour le congé de la personne elle-même ; faux pour l'absence d'un collègue.
 */
export function congeEnElement(l: LigneConge, c: Contexte, deSoi: boolean): ElementAgenda | null {
  const du = (l.from_date ?? "").trim();
  const au = (l.to_date ?? "").trim() || du;
  if (!du) return null;

  const demi = Boolean(l.half_day) && jour(du) === jour(au);
  const qui = (l.employee_name ?? "").trim() || "un salarié";
  const lien = c.lienDe(`/rh/conges/${encodeURIComponent(l.name)}`);
  return {
    uid: `${deSoi ? "conge" : "absence"}-${l.name}@${c.domaine}`,
    titre: `${deSoi ? "Congé" : `Absent : ${qui}`}${demi ? " (demi-journée)" : ""}`,
    detail: description([], lien),
    lien,
    categorie: deSoi ? "Congé" : "Absence",
    modifie: modifie(l.modified),
    // Son propre congé rend la personne indisponible ; l'absence d'un collègue, non.
    occupe: deSoi,
    jourEntier: true,
    premierJour: jour(du),
    dernierJour: jour(au),
  };
}

/** Le jour situé `n` jours après (ou avant) celui-ci, « AAAA-MM-JJ ». */
export function decaler(jourIso: string, n: number): string {
  const [a, m, j] = jourIso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
}

/** `%` et `_` sont des jokers pour `like` : une adresse en contient souvent un. */
const sansJoker = (v: string) => v.replace(/[\\%_]/g, "\\$&");

/**
 * Vrai si Frappe refuse CETTE source en particulier : le doctype n'est pas
 * installé sur ce site (404), ou le compte de service n'a pas le droit de le
 * lire (403).
 *
 * ⚠️  Rien d'autre. Une clé refusée (401) ou une requête jugée fausse (400,
 *     417) ne concernent pas une source : elles toucheraient toutes les
 *     lectures, et « écarter » chacune reviendrait à servir un agenda vide.
 */
function refusDurable(err: unknown): boolean {
  const statut = (err as { status?: number } | null)?.status;
  return statut === 403 || statut === 404;
}

export interface ResultatLecture {
  elements: ElementAgenda[];
  /** Les sources que Frappe a refusées durablement — écartées, sans faire échouer les autres. */
  ecartees: SourceAgendaId[];
}

/**
 * Lit les sources demandées.
 *
 * ── Une panne n'est PAS un agenda vide ──────────────────────────────────────
 *
 * ⚠️  Rendre « aucun événement » quand Frappe ne répond pas viderait l'agenda de
 *     la personne : Google et Apple remplacent leur copie par ce qu'ils lisent.
 *     Une erreur passagère est donc RELANCÉE, la route répond 503, et l'agenda
 *     garde sa dernière copie jusqu'à la prochaine lecture.
 *
 *     Seul un refus durable (doctype absent, droit manquant) écarte une source
 *     sans emporter les autres : il ne se réparera pas à la lecture suivante.
 *
 * @param o.aujourdhui Le jour courant du site, « AAAA-MM-JJ ».
 */
export async function lireAgenda(o: {
  lire: Lire;
  courriel: string;
  sources: readonly SourceAgendaId[];
  contexte: Contexte;
  aujourdhui: string;
  /**
   * Les rendez-vous ENREGISTRÉS de la personne entre deux jours — lus dans
   * notre base, pas chez Frappe (`lib/agenda/enregistres-depot.ts`). Absent :
   * la source « Mes rendez-vous » ne rend rien.
   */
  enregistres?: (du: string, au: string) => Promise<ElementAgenda[]>;
  /**
   * Les créneaux du PLANNING D'ÉQUIPE posés sur ces fiches salarié, entre deux
   * jours — lus dans notre base (`lib/planning/depot.ts`). Les fiches sont celles
   * de la personne (`Employee.user_id`), lues ici. Absent : « Mon planning » ne
   * rend rien.
   */
  planning?: (fiches: string[], du: string, au: string) => Promise<ElementAgenda[]>;
}): Promise<ResultatLecture> {
  const { lire, courriel, contexte } = o;
  // Un mois en arrière : une relance en retard reste visible le temps qu'on s'en
  // occupe. Treize mois en avant : au-delà, personne ne planifie.
  const depuis = decaler(o.aujourdhui, -31);
  const jusqua = decaler(o.aujourdhui, 400);
  const voulues = new Set(o.sources);

  const elements: ElementAgenda[] = [];
  const ecartees: SourceAgendaId[] = [];
  let lues = 0;
  let premierRefus: unknown = null;

  const source = async (cle: SourceAgendaId, travail: () => Promise<Array<ElementAgenda | null>>) => {
    if (!voulues.has(cle)) return;
    try {
      for (const e of await travail()) if (e) elements.push(e);
      lues += 1;
    } catch (err) {
      if (!refusDurable(err)) throw err;
      premierRefus ??= err;
      ecartees.push(cle);
    }
  };

  // ⚠️  Lus dans NOTRE base : une panne y est une panne (relancée, l'agenda garde
  //     sa copie), jamais un « refus durable » — `refusDurable` ne regarde que
  //     les statuts HTTP de Frappe.
  await source("rendezvous", async () => (o.enregistres ? o.enregistres(depuis, jusqua) : []));

  await source("relances", async () => {
    const lignes = await lire<LigneRelance>("CRM Task", {
      fields: ["name", "title", "priority", "due_date", "modified"],
      filters: [
        ["assigned_to", "=", courriel],
        ["status", "in", RELANCE_A_FAIRE],
        ["due_date", ">=", depuis],
        ["due_date", "<=", `${jusqua} 23:59:59`],
      ],
      orderBy: "due_date asc",
      limit: 500,
    });
    return lignes.map((l) => relanceEnElement(l, contexte));
  });

  await source("taches", async () => {
    const lignes = await lire<LigneTache>("Task", {
      fields: ["name", "subject", "priority", "exp_end_date", "project", "modified"],
      filters: [
        // ⚠️  `_assign` est une LISTE JSON (`["a@x.fr", "b@x.fr"]`). On cherche
        //     l'adresse ENTRE GUILLEMETS : sans eux, « ann@x.fr » trouverait
        //     aussi les tâches de « joann@x.fr ».
        ["_assign", "like", `%"${sansJoker(courriel)}"%`],
        ["status", "not in", ["Completed", "Cancelled", "Template"]],
        ["is_template", "=", 0],
        ["exp_end_date", ">=", depuis],
        ["exp_end_date", "<=", jusqua],
      ],
      orderBy: "exp_end_date asc",
      limit: 500,
    });
    const references = [...new Set(lignes.map((l) => l.project).filter((p): p is string => Boolean(p)))];
    const projets = new Map<string, string>();
    if (references.length > 0) {
      const fiches = await lire<{ name: string; project_name?: string | null }>("Project", {
        fields: ["name", "project_name"],
        filters: [["name", "in", references]],
        limit: references.length,
      });
      for (const f of fiches) if (f.project_name) projets.set(f.name, f.project_name);
    }
    return lignes.map((l) => tacheEnElement(l, contexte, projets));
  });

  // La fiche salarié de la personne : c'est elle qui relie une adresse à des
  // congés. Lue une fois pour les deux sources qui en ont besoin.
  let fiches: string[] | null = null;
  const mesFiches = async () => {
    fiches ??= (
      await lire<{ name: string }>("Employee", {
        fields: ["name"],
        filters: [["user_id", "=", courriel]],
        limit: 5,
      })
    ).map((f) => f.name);
    return fiches;
  };

  // ⚠️  Les fiches viennent de Frappe (refus durable possible : sans RH, pas de
  //     fiche, pas de planning) ; les créneaux de notre base (une panne y est une
  //     panne). Aucune fiche : rien — jamais une lecture sans filtre.
  await source("planning", async () => {
    if (!o.planning) return [];
    const miennes = await mesFiches();
    return miennes.length === 0 ? [] : o.planning(miennes, depuis, jusqua);
  });

  const congesValides = [
    ["status", "=", "Approved"],
    ["docstatus", "=", 1],
    ["to_date", ">=", depuis],
    ["from_date", "<=", jusqua],
  ];
  const champsConge = ["name", "employee", "employee_name", "from_date", "to_date", "half_day", "modified"];

  await source("conges", async () => {
    const miennes = await mesFiches();
    // Pas de fiche salarié : pas de congé à montrer. Et surtout pas de lecture
    // sans filtre — un `in []` que Frappe ignorerait rendrait ceux de tous.
    if (miennes.length === 0) return [];
    const lignes = await lire<LigneConge>("Leave Application", {
      fields: champsConge,
      filters: [["employee", "in", miennes], ...congesValides],
      orderBy: "from_date asc",
      limit: 300,
    });
    return lignes.map((l) => congeEnElement(l, contexte, true));
  });

  await source("absences", async () => {
    const miennes = await mesFiches();
    const lignes = await lire<LigneConge>("Leave Application", {
      fields: champsConge,
      // Ses propres congés sont déjà dans « Mes congés » : pas deux fois.
      filters: [...(miennes.length > 0 ? [["employee", "not in", miennes]] : []), ...congesValides],
      orderBy: "from_date asc",
      limit: 500,
    });
    return lignes.map((l) => congeEnElement(l, contexte, false));
  });

  // ⚠️  TOUTES les sources refusées, ce n'est plus « une source fermée » : c'est
  //     le site introuvable ou le compte de service sans droits — une panne. La
  //     dire comme telle, pour que l'agenda garde sa copie au lieu de se vider.
  if (lues === 0 && premierRefus !== null) throw premierRefus;

  return { elements, ecartees };
}
