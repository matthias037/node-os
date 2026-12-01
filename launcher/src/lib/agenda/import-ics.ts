import { PREFIXE_IMPORT, saisieValide, type SaisieRendezVous } from "@/lib/agenda/enregistres";
import { horodatageFrappe } from "@/lib/pointage/horloge";

/**
 * Lire un fichier d'agenda (.ics) pour en faire des rendez-vous NØDE OS.
 *
 * « Mets ça directement dans mon emploi du temps, celui de mon espace » — le
 * propriétaire, 18/10/2026. Le calendrier de Projets ne recevait des rendez-vous
 * que depuis la carte de NØDE Mail. Google Agenda, Outlook et le Calendrier
 * d'Apple exportent tous ce format : un fichier, et l'agenda de la semaine entre
 * dans NØDE OS.
 *
 * ── Ce qui entre, ce qui reste dehors ───────────────────────────────────────
 *
 *   • un événement à heure dite, ou sur la journée, ou sur plusieurs jours
 *     (quatorze au plus, la borne de `saisieValide`) ;
 *   • PAS les événements répétés (RRULE) : en importer la première occurrence
 *     ferait croire que les suivantes sont là. Ils sont comptés, et l'écran le dit ;
 *   • PAS les événements annulés (STATUS:CANCELLED).
 *
 * ⚠️  L'HEURE EST CELLE DE PARIS, comme partout dans les rendez-vous enregistrés.
 *     Un événement écrit en temps universel (« …T064500Z ») ou dans un autre
 *     fuseau (TZID=America/New_York) est ramené à l'heure murale de Paris. Un
 *     événement « flottant » (sans fuseau) est lu tel quel.
 *
 * ⚠️  Chaque événement passe ENSUITE par `saisieValide`, la même relecture que
 *     la route applique : ce que l'écran propose est exactement ce que la base
 *     acceptera.
 *
 * ⚠️  L'identité du rendez-vous (`origine`) vient de l'UID de l'événement :
 *     importer deux fois le même fichier ne double rien (la base reconnaît le
 *     même événement au même jour et à la même heure).
 *
 * PUR : un texte en entrée, des saisies en sortie.
 */

/** Au-delà, le fichier n'est pas un agenda de semaine mais un export d'années : on s'arrête. */
export const MAX_IMPORT = 300;

export interface ResultatImport {
  rendezVous: SaisieRendezVous[];
  /** Ce qui n'est pas proposé, et pourquoi — l'écran le dit en clair. */
  ecartes: { repetes: number; annules: number; illisibles: number; tropLongs: number; auDela: number };
}

export interface Propriete {
  nom: string;
  params: Record<string, string>;
  valeur: string;
}

/** Recolle les lignes repliées (une ligne qui commence par une espace ou une tabulation continue la précédente). */
function deplier(texte: string): string[] {
  return texte.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function lirePropriete(ligne: string): Propriete | null {
  // Le nom et ses paramètres s'arrêtent au premier « : » hors guillemets.
  let i = 0;
  let guillemets = false;
  for (; i < ligne.length; i += 1) {
    const c = ligne[i];
    if (c === '"') guillemets = !guillemets;
    else if (c === ":" && !guillemets) break;
  }
  if (i >= ligne.length) return null;
  const [nom, ...brut] = ligne.slice(0, i).split(";");
  const params: Record<string, string> = {};
  for (const p of brut) {
    const egal = p.indexOf("=");
    if (egal > 0) params[p.slice(0, egal).toUpperCase()] = p.slice(egal + 1).replace(/^"|"$/g, "");
  }
  return { nom: nom.toUpperCase(), params, valeur: ligne.slice(i + 1) };
}

/** Un texte iCalendar : `\n`, `\,`, `\;` et `\\` retrouvent leur sens. */
export function desechapper(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

/** Le décalage du fuseau `fuseau` à cet instant, en millisecondes ; `null` si le fuseau est inconnu. */
function decalage(instant: number, fuseau: string): number | null {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("sv-SE", { timeZone: fuseau, dateStyle: "short", timeStyle: "medium" });
  } catch {
    return null;
  }
  const [date = "", heure = "00:00:00"] = format.format(new Date(instant)).replace("T", " ").split(" ");
  const [a, m, j] = date.split("-").map(Number);
  const [h, min, s] = heure.split(":").map(Number);
  return Date.UTC(a, m - 1, j, h, min, s) - instant;
}

interface Moment {
  jour: string;
  /** « HH:MM » à Paris, ou `null` pour une date sans heure. */
  heure: string | null;
}

/**
 * Lit une valeur DTSTART / DTEND.
 *
 * @returns le jour et l'heure à Paris, ou `null` si la valeur ne se lit pas.
 */
export function lireMoment(p: Propriete): Moment | null {
  const v = p.valeur.trim();
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (date || p.params.VALUE === "DATE") {
    if (!date) return null;
    return { jour: `${date[1]}-${date[2]}-${date[3]}`, heure: null };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!dt) return null;
  const [, a, m, j, h, min, s = "00", z] = dt;
  const mural = Date.UTC(Number(a), Number(m) - 1, Number(j), Number(h), Number(min), Number(s));
  if (Number.isNaN(mural)) return null;

  let instant: number;
  if (z) {
    instant = mural;
  } else {
    const fuseau = p.params.TZID;
    // Flottant, ou déjà Paris : l'heure murale est celle qu'on garde.
    if (!fuseau || fuseau === "Europe/Paris") return { jour: `${a}-${m}-${j}`, heure: `${h}:${min}` };
    const d1 = decalage(mural, fuseau);
    // Un fuseau qu'on ne connaît pas (« Romance Standard Time » d'Outlook) : on lit l'heure telle quelle.
    if (d1 === null) return { jour: `${a}-${m}-${j}`, heure: `${h}:${min}` };
    const approche = mural - d1;
    instant = mural - (decalage(approche, fuseau) ?? d1);
  }
  const paris = horodatageFrappe(new Date(instant));
  return { jour: paris.slice(0, 10), heure: paris.slice(11, 16) };
}

const ecartJours = (de: string, a: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

const veille = (jourIso: string) => new Date(Date.parse(`${jourIso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Une empreinte courte et stable d'un texte : l'UID d'un événement peut faire 200 caractères et porter des « @ ». */
function empreinte(texte: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < texte.length; i += 1) {
    const c = texte.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** Coupe un texte à `n` caractères, en le disant. */
const couper = (t: string, n: number) => (t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`);

/**
 * Les rendez-vous d'un fichier .ics, prêts à être enregistrés, et ce qui en est écarté.
 */
export function lireFichierIcs(texte: string): ResultatImport {
  const ecartes = { repetes: 0, annules: 0, illisibles: 0, tropLongs: 0, auDela: 0 };
  const rendezVous: SaisieRendezVous[] = [];
  const vus = new Set<string>();

  let courant: Propriete[] | null = null;
  let profondeur = 0; // un VALARM à l'intérieur d'un VEVENT ne doit pas fermer l'événement

  const traiter = (props: Propriete[]) => {
    const une = (nom: string) => props.find((p) => p.nom === nom);
    if (une("RRULE") || une("RECURRENCE-ID")) {
      ecartes.repetes += 1;
      return;
    }
    if ((une("STATUS")?.valeur ?? "").trim().toUpperCase() === "CANCELLED") {
      ecartes.annules += 1;
      return;
    }
    const dtstart = une("DTSTART");
    const debut = dtstart ? lireMoment(dtstart) : null;
    const titre = desechapper(une("SUMMARY")?.valeur ?? "").replace(/\s+/g, " ").trim();
    if (!debut || !titre) {
      ecartes.illisibles += 1;
      return;
    }
    const dtend = une("DTEND");
    const fin = dtend ? lireMoment(dtend) : null;

    let dernierJour: string | null = null;
    const heureDebut: string | null = debut.heure;
    let heureFin: string | null = null;
    if (debut.heure === null) {
      // La fin d'une journée entière est EXCLUE : « du 12 au 17 » couvre le 12 au 16.
      if (fin && fin.heure === null) {
        const dernier = veille(fin.jour);
        if (ecartJours(debut.jour, dernier) > 14) {
          ecartes.tropLongs += 1;
          return;
        }
        if (dernier > debut.jour) dernierJour = dernier;
      }
    } else if (fin && fin.heure !== null) {
      if (fin.jour === debut.jour) {
        heureFin = fin.heure > debut.heure ? fin.heure : null;
      } else if (ecartJours(debut.jour, fin.jour) > 14) {
        ecartes.tropLongs += 1;
        return;
      }
      // Un événement qui passe minuit garde son début ; sa fin n'a pas de place dans un seul jour.
    }

    const uid = (une("UID")?.valeur ?? "").trim();
    const origine = `${PREFIXE_IMPORT}${empreinte(uid || `${titre}|${dtstart?.valeur ?? ""}`)}`;
    const cle = `${origine}|${debut.jour}|${heureDebut ?? ""}`;
    if (vus.has(cle)) return;

    const description = desechapper(une("DESCRIPTION")?.valeur ?? "").trim();
    const lieu = desechapper(une("LOCATION")?.valeur ?? "").replace(/\s+/g, " ").trim();

    const saisie = saisieValide({
      titre: couper(titre, 200),
      jour: debut.jour,
      dernierJour,
      debut: heureDebut,
      fin: heureFin,
      lieu: couper(lieu, 200),
      visio: null,
      note: couper(description, 600),
      origine,
    });
    if (!saisie) {
      ecartes.illisibles += 1;
      return;
    }
    if (rendezVous.length >= MAX_IMPORT) {
      ecartes.auDela += 1;
      return;
    }
    vus.add(cle);
    rendezVous.push(saisie);
  };

  for (const ligne of deplier(texte)) {
    const p = lirePropriete(ligne);
    if (!p) continue;
    if (p.nom === "BEGIN") {
      const quoi = p.valeur.trim().toUpperCase();
      if (quoi === "VEVENT" && courant === null) {
        courant = [];
        profondeur = 0;
      } else if (courant !== null) {
        profondeur += 1;
      }
      continue;
    }
    if (p.nom === "END") {
      const quoi = p.valeur.trim().toUpperCase();
      if (courant !== null) {
        if (quoi === "VEVENT" && profondeur === 0) {
          traiter(courant);
          courant = null;
        } else if (profondeur > 0) {
          profondeur -= 1;
        }
      }
      continue;
    }
    if (courant !== null && profondeur === 0) courant.push(p);
  }

  rendezVous.sort((a, b) => (a.jour + (a.debut ?? "")).localeCompare(b.jour + (b.debut ?? "")));
  return { rendezVous, ecartes };
}

/** « 3 événements répétés et 1 annulé ne sont pas proposés. » — ou `null` s'il n'y a rien à dire. */
export function phraseDesEcartes(e: ResultatImport["ecartes"]): string | null {
  const morceaux = [
    e.repetes ? `${e.repetes} événement${e.repetes > 1 ? "s" : ""} répété${e.repetes > 1 ? "s" : ""}` : null,
    e.annules ? `${e.annules} annulé${e.annules > 1 ? "s" : ""}` : null,
    e.tropLongs ? `${e.tropLongs} de plus de deux semaines` : null,
    e.illisibles ? `${e.illisibles} illisible${e.illisibles > 1 ? "s" : ""}` : null,
    e.auDela ? `${e.auDela} au-delà des ${MAX_IMPORT} premiers` : null,
  ].filter(Boolean) as string[];
  if (morceaux.length === 0) return null;
  const total = e.repetes + e.annules + e.tropLongs + e.illisibles + e.auDela;
  const liste = morceaux.length === 1 ? morceaux[0] : `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}`;
  return `${liste} ${total > 1 ? "ne sont pas proposés" : "n'est pas proposé"}.`;
}
