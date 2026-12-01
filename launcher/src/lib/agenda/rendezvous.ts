import { ErreurDeFournisseur, RefusDeJeton } from "@/lib/comptes-relies/erreurs";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { horodatageFrappe, instantFrappe } from "@/lib/pointage/horloge";

/**
 * Les rendez-vous de la personne, LUS dans son agenda (Google Agenda, Outlook)
 * pour les lui montrer sur son accueil : aujourd'hui et demain.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE SENS INVERSE DU MIROIR — ET CE QUE CELA CHANGE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le miroir d'agenda écrit NOS échéances chez la personne : tout ce qu'il
 * manipule vient de NØDE OS. Ici, tout vient d'ailleurs. Un rendez-vous est
 * souvent une INVITATION : son intitulé et son lieu ont été écrits par un
 * tiers — un client, un fournisseur, n'importe qui connaissant l'adresse de la
 * personne. Trois règles en découlent, et il ne faut pas les défaire :
 *
 *   • rien n'est GARDÉ : lu chez le fournisseur à l'ouverture de l'accueil,
 *     affiché, oublié. Ni table, ni cache, ni sauvegarde ne contient un
 *     rendez-vous ;
 *   • rien n'est transmis à un ASSISTANT : un intitulé écrit par un tiers est
 *     exactement ce qu'il ne faut pas glisser dans une conversation avec un
 *     modèle qui a des outils en main ;
 *   • rien de ce que le fournisseur rend n'est cru sur parole : les textes sont
 *     ramenés à une ligne, les dates relues contre la fenêtre demandée, les
 *     liens refusés s'ils ne mènent pas à l'agenda du fournisseur.
 *
 * ── On ne lit que ce qu'on affiche ──────────────────────────────────────────
 *
 * La demande nomme ses champs : l'intitulé, les heures, le lieu, de quoi savoir
 * si la personne a refusé l'invitation. Ni le texte du rendez-vous, ni les
 * pièces jointes, ni les adresses des autres participants ne sont demandés —
 * ce qui n'arrive pas chez nous ne peut pas en fuir.
 *
 * ── L'agenda PRINCIPAL, et lui seul ─────────────────────────────────────────
 *
 * C'est là que sont les rendez-vous — et le calendrier « NØDE OS » que le
 * miroir écrit n'y est pas : les échéances de la personne ne reviennent donc
 * pas ici en double.
 *
 * ⚠️  Ce module ne touche ni au réseau ni à la base : tout lui est injecté
 *     (`MoyensDeLecture`). C'est ce qui permet de l'éprouver sans compte.
 */

/** Le fuseau du site : celui de `lib/pointage/horloge.ts`, et de tout le produit. */
export const FUSEAU = "Europe/Paris";

/** Combien de rendez-vous sont demandés à un agenda, au plus. Au-delà, l'écran le dit. */
export const MAX_PAR_AGENDA = 50;

/** Combien de temps on attend un agenda avant de dire qu'il ne répond pas : l'accueil ne doit pas rester en suspens. */
export const DELAI_DE_LECTURE_MS = 8_000;

// ─────────────────────────────────────────────────────────────────────────────
// La fenêtre : aujourd'hui et demain, à l'heure du site
// ─────────────────────────────────────────────────────────────────────────────

export interface Fenetre {
  /** Aujourd'hui, puis demain : AAAA-MM-JJ, à l'heure du site. */
  jours: readonly [string, string];
  /** Le premier instant d'aujourd'hui, de demain, et d'après-demain. */
  bornes: readonly [number, number, number];
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** Le jour qui suit de `n` jours — un calcul de CALENDRIER, sans heure ni fuseau. */
function jourPlus(jour: string, n: number): string {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
}

/**
 * ⚠️  Les jours sont ceux du SITE, pas ceux du serveur (qui tourne en temps
 *     universel) : à 0 h 30 à Paris, le serveur est encore la veille, et
 *     « aujourd'hui » y montrerait les rendez-vous d'hier.
 *
 * ⚠️  Les bornes sont des minuits de Paris, relus un par un : le jour du
 *     changement d'heure dure 23 ou 25 heures, et « minuit + 24 h » y tomberait
 *     une heure à côté.
 */
export function fenetreDesRendezVous(maintenant: Date): Fenetre {
  const aujourdhui = horodatageFrappe(maintenant).slice(0, 10);
  const demain = jourPlus(aujourdhui, 1);
  const minuit = (jour: string) => instantFrappe(`${jour} 00:00:00`);
  return { jours: [aujourdhui, demain], bornes: [minuit(aujourdhui), minuit(demain), minuit(jourPlus(aujourdhui, 2))] };
}

// ─────────────────────────────────────────────────────────────────────────────
// Les demandes
// ─────────────────────────────────────────────────────────────────────────────

const iso = (instant: number) => new Date(instant).toISOString();

/**
 * La demande à Google Agenda : l'agenda principal, entre les deux bornes, les
 * répétitions dépliées.
 *
 * `fields` nomme ce qui revient — et rien d'autre ne revient. `maxAttendees=1`
 * fait que, d'une réunion à trente, Google ne rend que la personne elle-même :
 * on y lit si elle a refusé, et aucune adresse de tiers n'arrive chez nous.
 */
export function cheminGoogle(f: Fenetre): string {
  const q = new URLSearchParams({
    timeMin: iso(f.bornes[0]),
    timeMax: iso(f.bornes[2]),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(MAX_PAR_AGENDA),
    maxAttendees: "1",
    timeZone: FUSEAU,
    fields: "nextPageToken,items(status,summary,location,start,end,htmlLink,eventType,visibility,attendees(self,responseStatus))",
  });
  return `/calendars/primary/events?${q.toString()}`;
}

/** Les champs demandés à Microsoft — ni `body`, ni `attendees`, ni `attachments`. */
export const CHAMPS_GRAPH = "subject,start,end,isAllDay,isCancelled,location,sensitivity,responseStatus,webLink";

/**
 * La demande à Outlook : la vue du calendrier par défaut, entre les deux
 * bornes — elle déplie les répétitions d'elle-même.
 *
 * Sans préférence de fuseau, Microsoft rend les heures en temps universel
 * (relevé dans sa documentation le 07/10/2026) : c'est ce que `lireGraph`
 * attend, et il écarte ce qui ne le dirait pas.
 */
export function cheminGraph(f: Fenetre): string {
  return (
    `/me/calendarView?startDateTime=${encodeURIComponent(iso(f.bornes[0]))}&endDateTime=${encodeURIComponent(iso(f.bornes[2]))}` +
    `&$select=${CHAMPS_GRAPH}&$orderby=start/dateTime&$top=${MAX_PAR_AGENDA}`
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Ce que rend un agenda, ramené à une seule forme
// ─────────────────────────────────────────────────────────────────────────────

/** Un rendez-vous tel qu'un agenda le rend, avant d'être réparti sur les jours affichés. */
export type Brut = {
  /** `null` : sans intitulé — ou privé, et alors on ne l'a pas gardé. */
  titre: string | null;
  lieu: string | null;
  /** La personne l'a marqué privé : il s'affiche sans intitulé ni lieu. */
  prive: boolean;
  lien: string | null;
} & (
  | { journee: true; /** Premier jour, inclus. */ du: string; /** Dernier jour, EXCLU. */ au: string }
  | { journee: false; debut: number; fin: number }
);

export interface Lecture {
  bruts: Brut[];
  /** Rendus par l'agenda, mais dont la date n'a pas pu être lue : comptés, jamais devinés. */
  illisibles: number;
  /** L'agenda en avait davantage que ce qu'on demande. */
  tronque: boolean;
}

/**
 * Un texte venu d'un agenda, ramené à UNE ligne.
 *
 * ⚠️  L'intitulé d'une invitation est écrit par celui qui invite. Les
 *     caractères de commande n'ont rien à y faire, et ceux qui renversent le
 *     sens d'écriture (U+202A…U+202E, U+2066…U+2069) servent à faire lire un
 *     texte pour un autre : tous sont retirés avant l'affichage.
 */
export function texteDAgenda(valeur: unknown, max: number): string | null {
  if (typeof valeur !== "string") return null;
  const net = valeur
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return net ? [...net].slice(0, max).join("") : null;
}

const TITRE_MAX = 140;
const LIEU_MAX = 120;

/**
 * Le lien qui ouvre le rendez-vous chez le fournisseur — ou rien.
 *
 * Il vient d'une RÉPONSE, et finit dans un `href` : il n'est gardé que s'il
 * mène, en https, à l'agenda du fournisseur. Tout le reste est jeté, et la
 * ligne n'est simplement pas cliquable.
 */
export function lienDAgenda(valeur: unknown, hotes: readonly string[], chemins: readonly string[]): string | null {
  if (typeof valeur !== "string" || valeur.length > 800) return null;
  try {
    const u = new URL(valeur);
    const sur = u.protocol === "https:" && !u.username && !u.password && u.port === "" && hotes.includes(u.hostname);
    return sur && chemins.some((c) => u.pathname.startsWith(c)) ? u.toString() : null;
  } catch {
    return null;
  }
}

const HOTES_GOOGLE = ["www.google.com", "calendar.google.com"] as const;
const HOTES_MICROSOFT = ["outlook.office365.com", "outlook.office.com", "outlook.live.com", "outlook.cloud.microsoft"] as const;

const objet = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/** Ce que Google range dans l'agenda sans que ce soit un rendez-vous. */
const HORS_SUJET_GOOGLE = new Set(["workingLocation", "birthday"]);
const PRIVES = new Set(["private", "confidential"]);

/** Un instant écrit AVEC son décalage (« …+02:00 », « …Z ») : sans lui, on ne sait pas de quelle heure il s'agit. */
function instantAvecDecalage(valeur: unknown): number {
  if (typeof valeur !== "string" || !/(Z|[+-]\d{2}:\d{2})$/.test(valeur)) return NaN;
  return Date.parse(valeur);
}

/**
 * La réponse de Google Agenda (`events.list`).
 *
 * Ce qui n'est PAS un rendez-vous à montrer est écarté sans être compté :
 * l'événement annulé, l'invitation que la personne a refusée, son lieu de
 * travail du jour, un anniversaire de son carnet.
 */
export function lireGoogle(corps: unknown): Lecture {
  const c = objet(corps);
  const items = Array.isArray(c.items) ? c.items : [];
  const bruts: Brut[] = [];
  let illisibles = 0;

  for (const item of items.slice(0, MAX_PAR_AGENDA)) {
    const e = objet(item);
    if (e.status === "cancelled") continue;
    if (typeof e.eventType === "string" && HORS_SUJET_GOOGLE.has(e.eventType)) continue;
    const moi = (Array.isArray(e.attendees) ? e.attendees : []).map(objet).find((p) => p.self === true);
    if (moi?.responseStatus === "declined") continue;

    const prive = typeof e.visibility === "string" && PRIVES.has(e.visibility);
    const commun = {
      // ⚠️  Privé : ni l'intitulé ni le lieu ne quittent cette fonction. L'accueil
      //     est un écran de travail, que d'autres voient par-dessus l'épaule.
      titre: prive ? null : texteDAgenda(e.summary, TITRE_MAX),
      lieu: prive ? null : texteDAgenda(e.location, LIEU_MAX),
      prive,
      lien: lienDAgenda(e.htmlLink, HOTES_GOOGLE, ["/calendar/"]),
    };

    const debut = objet(e.start);
    const fin = objet(e.end);
    if (typeof debut.date === "string" && JOUR.test(debut.date)) {
      const au = typeof fin.date === "string" && JOUR.test(fin.date) && fin.date > debut.date ? fin.date : jourPlus(debut.date, 1);
      bruts.push({ ...commun, journee: true, du: debut.date, au });
      continue;
    }
    const d = instantAvecDecalage(debut.dateTime);
    if (!Number.isFinite(d)) {
      illisibles++;
      continue;
    }
    const f = instantAvecDecalage(fin.dateTime);
    bruts.push({ ...commun, journee: false, debut: d, fin: Number.isFinite(f) && f >= d ? f : d });
  }

  return { bruts, illisibles, tronque: typeof c.nextPageToken === "string" && c.nextPageToken !== "" };
}

/** « 2026-10-08T07:30:00.0000000 », lu comme du temps universel — jusqu'à la seconde, le reste est ignoré. */
function instantUniversel(valeur: unknown): { instant: number; jour: string; minuit: boolean } | null {
  if (typeof valeur !== "string") return null;
  const lu = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(valeur);
  if (!lu) return null;
  const [a, m, j, h, min, s] = lu.slice(1).map(Number);
  const instant = Date.UTC(a, m - 1, j, h, min, s);
  if (!Number.isFinite(instant)) return null;
  return { instant, jour: `${lu[1]}-${lu[2]}-${lu[3]}`, minuit: h === 0 && min === 0 && s === 0 };
}

/**
 * Le jour d'une journée entière, chez Microsoft.
 *
 * Une journée entière y est rendue à minuit — le plus souvent minuit « tout
 * court », dont la date est alors le jour lui-même. Si elle revenait à l'heure
 * universelle du minuit de son fuseau (22 h la veille, pour Paris), c'est le
 * jour du SITE à cet instant qui compte : les deux cas donnent le même jour.
 */
const jourDeJournee = (d: { instant: number; jour: string; minuit: boolean }) => (d.minuit ? d.jour : horodatageFrappe(new Date(d.instant)).slice(0, 10));

/** La réponse de Microsoft Graph (`calendarView`). */
export function lireGraph(corps: unknown): Lecture {
  const c = objet(corps);
  const lignes = Array.isArray(c.value) ? c.value : [];
  const bruts: Brut[] = [];
  let illisibles = 0;

  for (const ligne of lignes.slice(0, MAX_PAR_AGENDA)) {
    const e = objet(ligne);
    if (e.isCancelled === true) continue;
    if (objet(e.responseStatus).response === "declined") continue;

    const prive = typeof e.sensitivity === "string" && PRIVES.has(e.sensitivity);
    const commun = {
      titre: prive ? null : texteDAgenda(e.subject, TITRE_MAX),
      lieu: prive ? null : texteDAgenda(objet(e.location).displayName, LIEU_MAX),
      prive,
      lien: lienDAgenda(e.webLink, HOTES_MICROSOFT, ["/owa/", "/calendar/"]),
    };

    const debut = objet(e.start);
    const fin = objet(e.end);
    // ⚠️  Une heure dont on ne connaît pas le fuseau ne s'affiche pas : mieux
    //     vaut un rendez-vous compté « illisible » qu'un rendez-vous à la
    //     mauvaise heure. Sans préférence envoyée, Microsoft répond en temps
    //     universel ; tout autre fuseau voudrait dire que la demande a changé.
    const universel = (o: Record<string, unknown>) => typeof o.timeZone === "string" && o.timeZone.toUpperCase() === "UTC";
    const d = universel(debut) ? instantUniversel(debut.dateTime) : null;
    if (!d) {
      illisibles++;
      continue;
    }
    const f = universel(fin) ? instantUniversel(fin.dateTime) : null;

    if (e.isAllDay === true) {
      const du = jourDeJournee(d);
      const au = f ? jourDeJournee(f) : "";
      bruts.push({ ...commun, journee: true, du, au: au > du ? au : jourPlus(du, 1) });
      continue;
    }
    bruts.push({ ...commun, journee: false, debut: d.instant, fin: f && f.instant >= d.instant ? f.instant : d.instant });
  }

  return { bruts, illisibles, tronque: typeof c["@odata.nextLink"] === "string" && c["@odata.nextLink"] !== "" };
}

// ─────────────────────────────────────────────────────────────────────────────
// Ce que l'accueil affiche
// ─────────────────────────────────────────────────────────────────────────────

/** Une ligne de l'accueil : un rendez-vous, tel qu'il se présente CE jour-là. */
export interface RendezVous {
  fournisseur: Fournisseur;
  /** 0 : aujourd'hui. 1 : demain. */
  jour: 0 | 1;
  titre: string | null;
  prive: boolean;
  lieu: string | null;
  /** Il occupe toute la journée — journée entière, ou rendez-vous qui la déborde des deux côtés. */
  journee: boolean;
  /** « 09:30 », à l'heure du site. `null` : il a commencé avant ce jour. */
  de: string | null;
  /** « 10:15 ». `null` : il se termine après ce jour. */
  a: string | null;
  /** Il est terminé au moment de la lecture : l'accueil l'estompe, pour que l'œil aille au suivant. */
  passe: boolean;
  lien: string | null;
}

const heure = (instant: number) => horodatageFrappe(new Date(instant)).slice(11, 16);

/**
 * Répartit des rendez-vous sur les deux jours affichés, et les met en ordre.
 *
 * ⚠️  Chaque rendez-vous est RELU contre la fenêtre, quoi qu'ait répondu
 *     l'agenda : selon le fuseau où il range une journée entière, celle d'hier
 *     peut revenir avec ceux d'aujourd'hui. L'afficher serait montrer un
 *     rendez-vous passé comme s'il était à venir.
 *
 * Un rendez-vous qui couvre les deux jours donne deux lignes, une par jour.
 *
 * @param maintenant l'instant de la lecture : ce qui est terminé à cet instant est marqué « passé ».
 */
export function rangerLesRendezVous(
  parAgenda: ReadonlyArray<{ fournisseur: Fournisseur; bruts: readonly Brut[] }>,
  fenetre: Fenetre,
  maintenant: number,
): RendezVous[] {
  const lignes: Array<RendezVous & { ordre: number; fin: number }> = [];

  for (const { fournisseur, bruts } of parAgenda) {
    for (const b of bruts) {
      const commun = { fournisseur, titre: b.titre, prive: b.prive, lieu: b.lieu, lien: b.lien };
      for (const jour of [0, 1] as const) {
        const [debutDuJour, finDuJour] = [fenetre.bornes[jour], fenetre.bornes[jour + 1]];
        if (b.journee) {
          if (b.du <= fenetre.jours[jour] && fenetre.jours[jour] < b.au) {
            // Une journée entière n'est « passée » qu'une fois le jour fini — donc jamais dans cette fenêtre.
            lignes.push({ ...commun, jour, journee: true, de: null, a: null, passe: false, ordre: debutDuJour - 1, fin: finDuJour });
          }
          continue;
        }
        // Un rendez-vous sans durée (un rappel) appartient au jour où il tombe.
        const dedans = b.fin === b.debut ? b.debut >= debutDuJour && b.debut < finDuJour : b.debut < finDuJour && b.fin > debutDuJour;
        if (!dedans) continue;
        const de = b.debut >= debutDuJour ? heure(b.debut) : null;
        const a = b.fin <= finDuJour ? heure(b.fin) : null;
        const journee = de === null && a === null;
        lignes.push({
          ...commun,
          jour,
          journee,
          de,
          a,
          // Terminé : sa fin est derrière nous. Un rappel sans durée l'est dès que son heure est passée.
          passe: b.fin === b.debut ? b.debut < maintenant : b.fin <= maintenant,
          ordre: journee ? debutDuJour - 1 : Math.max(b.debut, debutDuJour),
          fin: b.fin,
        });
      }
    }
  }

  return lignes
    .sort(
      (x, y) =>
        x.jour - y.jour ||
        x.ordre - y.ordre ||
        x.fin - y.fin ||
        (x.titre ?? "").localeCompare(y.titre ?? "", "fr") ||
        x.fournisseur.localeCompare(y.fournisseur),
    )
    .map(
      (l): RendezVous => ({
        fournisseur: l.fournisseur,
        jour: l.jour,
        titre: l.titre,
        prive: l.prive,
        lieu: l.lieu,
        journee: l.journee,
        de: l.de,
        a: l.a,
        passe: l.passe,
        lien: l.lien,
      }),
    );
}

/** Combien de rendez-vous d'un agenda tombent dans la fenêtre — chacun compté une fois, même s'il couvre les deux jours. */
export function nombreDansLaFenetre(bruts: readonly Brut[], fenetre: Fenetre): number {
  return bruts.filter((b) => rangerLesRendezVous([{ fournisseur: "google", bruts: [b] }], fenetre, fenetre.bornes[0]).length > 0).length;
}

// ─────────────────────────────────────────────────────────────────────────────
// La lecture, agenda par agenda
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pourquoi un agenda n'a pas pu être lu — un mot de NOTRE liste, jamais le
 * texte d'un fournisseur. C'est ce mot que la base garde, et que l'écran
 * traduit en phrase.
 */
export type RefusDeLecture =
  /** La liaison ne vaut plus : relier de nouveau. */
  | "a_relier"
  /** Le compte relié n'a pas — ou plus — de quoi lire l'agenda. */
  | "autorisation"
  /** Ce compte n'a pas d'agenda (Microsoft : pas de boîte Exchange). */
  | "sans_agenda"
  /** L'agenda n'a pas répondu, ou demande d'attendre : rien à faire qu'y revenir. */
  | "indisponible"
  /** C'est chez NOUS que cela ne va pas — service non activé, identifiants : la personne n'y peut rien. */
  | "reglage";

export const REFUS_DE_LECTURE: readonly RefusDeLecture[] = ["a_relier", "autorisation", "sans_agenda", "indisponible", "reglage"];

/** Ceux qui demandent un geste à la PERSONNE : c'est d'eux, et d'eux seuls, que la tuile fait un « À vérifier ». */
export const REFUS_A_REGLER: ReadonlySet<RefusDeLecture> = new Set(["a_relier", "autorisation", "sans_agenda"]);

/** La liaison ne permet pas de lire — dit par qui fournit le jeton (`MoyensDeLecture.jeton`). */
export class LectureImpossible extends Error {
  readonly refus: RefusDeLecture | "absente";

  constructor(refus: RefusDeLecture | "absente") {
    super(`Lecture des rendez-vous impossible (${refus}).`);
    this.name = "LectureImpossible";
    this.refus = refus;
  }
}

export interface MoyensDeLecture {
  /**
   * Un jeton pour le compte de la personne chez ce fournisseur, et ce qu'il
   * porte d'autorisations. `forcer` : en obtenir un neuf.
   * @throws LectureImpossible quand la liaison ne vaut plus.
   */
  jeton: (fournisseur: Fournisseur, forcer: boolean) => Promise<{ jeton: string; portees: readonly string[] }>;
  /** Ces autorisations permettent-elles de lire les rendez-vous ? */
  permise: (fournisseur: Fournisseur, portees: readonly string[]) => boolean;
  /** L'appel. Rend le corps décodé ; lève `ErreurDeFournisseur` sur tout refus. */
  lire: (fournisseur: Fournisseur, jeton: string, chemin: string) => Promise<unknown>;
  /** Combien de temps attendre un agenda. Par défaut : `DELAI_DE_LECTURE_MS`. */
  delaiMs?: number;
}

/** Range une erreur dans nos mots. `null` : le compte n'est plus là, il n'y a rien à dire. */
export function refusDe(err: unknown): RefusDeLecture | null {
  if (err instanceof LectureImpossible) return err.refus === "absente" ? null : err.refus;
  if (err instanceof ErreurDeFournisseur) {
    switch (err.nature) {
      case "droit":
        return "autorisation";
      case "boite":
      case "absent":
        return "sans_agenda";
      case "requete":
        return "reglage";
      // Un jeton refusé APRÈS avoir été renouvelé : rien que la personne puisse
      // régler d'un geste. On y reviendra.
      default:
        return "indisponible";
    }
  }
  if (err instanceof RefusDeJeton) return err.nature === "application" ? "reglage" : "indisponible";
  return "indisponible";
}

export interface AgendaLu {
  fournisseur: Fournisseur;
  /** `null` : la lecture a abouti. */
  refus: RefusDeLecture | null;
  /** Combien de rendez-vous cet agenda a rendus pour les deux jours. */
  nombre: number;
  illisibles: number;
  tronque: boolean;
}

export interface VosRendezVous {
  jours: readonly [string, string];
  rendezVous: RendezVous[];
  /** Un par agenda lu, dans l'ordre demandé. Vide : la personne n'a rien demandé à lire. */
  agendas: AgendaLu[];
}

type Issue = { lecture: Lecture } | { refus: RefusDeLecture } | null;

async function lireUnAgenda(fournisseur: Fournisseur, moyens: MoyensDeLecture, fenetre: Fenetre): Promise<Issue> {
  const tenter = async (forcer: boolean): Promise<Lecture> => {
    const { jeton, portees } = await moyens.jeton(fournisseur, forcer);
    // ⚠️  Vérifié AVANT l'appel : on ne présente pas à un agenda un jeton dont
    //     on sait qu'il n'a pas de quoi le lire.
    if (!moyens.permise(fournisseur, portees)) throw new LectureImpossible("autorisation");
    const corps = await moyens.lire(fournisseur, jeton, fournisseur === "google" ? cheminGoogle(fenetre) : cheminGraph(fenetre));
    return fournisseur === "google" ? lireGoogle(corps) : lireGraph(corps);
  };

  try {
    try {
      return { lecture: await tenter(false) };
    } catch (err) {
      // Le jeton que nous tenions pour bon a été refusé : un seul nouvel essai,
      // avec un jeton neuf. Pas davantage — une boucle ici frapperait l'agenda
      // à chaque ouverture de l'accueil.
      if (err instanceof ErreurDeFournisseur && err.nature === "jeton") return { lecture: await tenter(true) };
      throw err;
    }
  } catch (err) {
    const refus = refusDe(err);
    return refus ? { refus } : null;
  }
}

/**
 * Lit les rendez-vous de la personne dans chacun des agendas donnés.
 *
 * ⚠️  Un agenda qui échoue n'empêche pas l'autre : chacun rend son issue, et
 *     l'accueil montre ce qui a été lu en disant ce qui ne l'a pas été.
 *
 * ⚠️  Rien n'est écrit ici, nulle part. Ce qui est rendu part au navigateur de
 *     la personne, et n'existe plus chez nous une fois la réponse envoyée.
 */
export async function lireLesRendezVous(fournisseurs: readonly Fournisseur[], moyens: MoyensDeLecture, maintenant: Date): Promise<VosRendezVous> {
  const fenetre = fenetreDesRendezVous(maintenant);
  const delai = moyens.delaiMs ?? DELAI_DE_LECTURE_MS;

  const issues = await Promise.all(
    fournisseurs.map(async (fournisseur) => {
      let minuteur: ReturnType<typeof setTimeout> | undefined;
      const tropLong = new Promise<Issue>((resoudre) => {
        minuteur = setTimeout(() => resoudre({ refus: "indisponible" }), delai);
      });
      try {
        return { fournisseur, issue: await Promise.race([lireUnAgenda(fournisseur, moyens, fenetre), tropLong]) };
      } finally {
        clearTimeout(minuteur);
      }
    }),
  );

  const lus: Array<{ fournisseur: Fournisseur; bruts: readonly Brut[] }> = [];
  const agendas: AgendaLu[] = [];
  for (const { fournisseur, issue } of issues) {
    // Le compte n'est plus relié : la personne n'a plus rien demandé chez lui.
    if (issue === null) continue;
    if ("refus" in issue) {
      agendas.push({ fournisseur, refus: issue.refus, nombre: 0, illisibles: 0, tronque: false });
      continue;
    }
    lus.push({ fournisseur, bruts: issue.lecture.bruts });
    agendas.push({
      fournisseur,
      refus: null,
      nombre: nombreDansLaFenetre(issue.lecture.bruts, fenetre),
      illisibles: issue.lecture.illisibles,
      tronque: issue.lecture.tronque,
    });
  }

  return { jours: fenetre.jours, rendezVous: rangerLesRendezVous(lus, fenetre, maintenant.getTime()), agendas };
}
