/**
 * Un calendrier au format iCalendar (RFC 5545), tel que Google Agenda, Outlook
 * et le Calendrier d'Apple savent s'y abonner.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE FORMAT, ET PAS L'API DE GOOGLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Écrire dans un compte Google demande que l'application soit validée par
 * Google, et le connecteur d'origine de Frappe — celui qu'affichait l'écran —
 * ne pouvait de toute façon pas tenir sa connexion. Un abonnement, lui, ne
 * demande rien à personne : l'agenda vient relire une adresse, et c'est tout.
 * Il marche avec les trois grands agendas, et avec tous les autres.
 *
 * Ce qu'on y perd, et qu'il faut dire à l'écran : c'est à sens unique (de
 * NØDE OS vers l'agenda), et c'est l'AGENDA qui décide quand il relit —
 * plusieurs fois par heure chez Apple, quelques fois par jour chez Google.
 *
 * ── Les quatre règles du format qui cassent un abonnement en silence ────────
 *
 * ⚠️  Un agenda qui ne comprend pas un fichier ne dit RIEN : il affiche un
 *     calendrier vide, ou garde sa dernière copie. Chacune de ces règles est
 *     donc tenue par un test (`tests/agenda-ics.test.mts`) :
 *
 *   1. les lignes finissent par CR LF, jamais par LF seul ;
 *   2. une ligne ne dépasse pas 75 OCTETS (pas 75 caractères : « é » en compte
 *      deux) ; la suite se replie sur la ligne d'après, précédée d'une espace —
 *      et jamais au milieu d'un caractère ;
 *   3. dans un texte, `\`, `;` et `,` s'échappent, et un retour à la ligne
 *      s'écrit `\n` en toutes lettres ;
 *   4. la fin d'un événement d'un jour entier est EXCLUE : un congé du 12 au 16
 *      s'écrit « du 12 au 17 ». Écrire le 16 raccourcit chaque congé d'un jour.
 *
 * ⚠️  PUR : des éléments en entrée, un texte en sortie. Aucune heure courante
 *     n'entre ici — deux lectures du même état rendent le même texte à l'octet
 *     près, et c'est ce qui permet de répondre « rien n'a changé » à l'agenda.
 */

interface ElementCommun {
  /** Identité STABLE de l'élément : c'est elle qui permet à l'agenda de le mettre à jour au lieu de le doubler. */
  uid: string;
  titre: string;
  detail?: string;
  /** L'écran de NØDE OS où l'on retrouve l'élément. */
  lien?: string;
  categorie?: string;
  /** Dernière modification du document, à l'instant réel. */
  modifie: Date;
  /** Vrai si la personne est indisponible (un congé) ; faux pour une échéance, qui ne bloque pas la journée. */
  occupe?: boolean;
}

export type ElementAgenda =
  | (ElementCommun & { jourEntier: true; premierJour: string; dernierJour: string })
  | (ElementCommun & { jourEntier: false; debut: Date; fin: Date });

const CRLF = "\r\n";
const LARGEUR = 75;

/** Échappe un texte libre (titre, description). */
export function echapper(texte: string): string {
  return texte
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Replie une ligne à 75 octets.
 *
 * ⚠️  On avance caractère par caractère (`for…of` rend les paires de substitution
 *     entières) : couper un « é » ou un emoji en deux produit deux moitiés que
 *     l'agenda affiche comme des losanges, ou refuse.
 */
export function plier(ligne: string): string {
  const morceaux: string[] = [];
  let courant = "";
  let octets = 0;
  // La première ligne a droit à 75 octets ; les suivantes commencent par une
  // espace, qui compte : il en reste 74 pour le contenu.
  let limite = LARGEUR;

  for (const caractere of ligne) {
    const poids = Buffer.byteLength(caractere, "utf8");
    if (octets + poids > limite) {
      morceaux.push(courant);
      courant = "";
      octets = 0;
      limite = LARGEUR - 1;
    }
    courant += caractere;
    octets += poids;
  }
  morceaux.push(courant);
  return morceaux.join(`${CRLF} `);
}

const deux = (n: number) => String(n).padStart(2, "0");

/** « 20261007T070000Z » — un instant, en temps universel : aucun agenda ne peut le mal lire. */
export function instantIcs(d: Date): string {
  return (
    `${d.getUTCFullYear()}${deux(d.getUTCMonth() + 1)}${deux(d.getUTCDate())}` +
    `T${deux(d.getUTCHours())}${deux(d.getUTCMinutes())}${deux(d.getUTCSeconds())}Z`
  );
}

/** « 2026-10-07 » → « 20261007 ». Rend `null` si ce n'est pas un jour. */
export function jourIcs(jour: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(jour.trim());
  if (!m) return null;
  const [, a, mo, j] = m;
  const d = new Date(Date.UTC(Number(a), Number(mo) - 1, Number(j)));
  // « 2026-02-30 » a la forme d'un jour sans en être un.
  if (d.getUTCMonth() !== Number(mo) - 1 || d.getUTCDate() !== Number(j)) return null;
  return `${a}${mo}${j}`;
}

/** Le jour suivant, au même format « AAAA-MM-JJ ». */
export function lendemain(jour: string): string {
  const [a, m, j] = jour.slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + 1));
  return `${d.getUTCFullYear()}-${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`;
}

/** Un identifiant sans rien qui puisse gêner un agenda. */
function uidSur(uid: string): string {
  return uid.replace(/[^A-Za-z0-9@._-]+/g, "-");
}

function debutDe(e: ElementAgenda): string {
  return e.jourEntier ? e.premierJour : e.debut.toISOString();
}

function evenement(e: ElementAgenda): string[] | null {
  const lignes: string[] = ["BEGIN:VEVENT", `UID:${uidSur(e.uid)}`, `DTSTAMP:${instantIcs(e.modifie)}`];

  if (e.jourEntier) {
    const premier = jourIcs(e.premierJour);
    // Une fin antérieure au début (saisie fautive) est ramenée au début : un
    // événement à durée négative est refusé par Outlook, et il emporterait le
    // fichier entier.
    const dernierJour = e.dernierJour >= e.premierJour ? e.dernierJour : e.premierJour;
    const fin = jourIcs(lendemain(dernierJour));
    if (!premier || !fin) return null;
    lignes.push(`DTSTART;VALUE=DATE:${premier}`, `DTEND;VALUE=DATE:${fin}`);
  } else {
    if (Number.isNaN(e.debut.getTime())) return null;
    const fin = e.fin.getTime() > e.debut.getTime() ? e.fin : new Date(e.debut.getTime() + 30 * 60_000);
    lignes.push(`DTSTART:${instantIcs(e.debut)}`, `DTEND:${instantIcs(fin)}`);
  }

  lignes.push(`SUMMARY:${echapper(e.titre)}`);
  if (e.detail) lignes.push(`DESCRIPTION:${echapper(e.detail)}`);
  if (e.lien) lignes.push(`URL:${e.lien}`);
  if (e.categorie) lignes.push(`CATEGORIES:${echapper(e.categorie)}`);
  lignes.push(
    `LAST-MODIFIED:${instantIcs(e.modifie)}`,
    "STATUS:CONFIRMED",
    // Une échéance n'occupe pas la journée : sans cela, un agenda partagé
    // montrerait la personne « occupée » chaque jour où elle a une tâche à rendre.
    `TRANSP:${e.occupe ? "OPAQUE" : "TRANSPARENT"}`,
    "END:VEVENT",
  );
  return lignes;
}

/**
 * Le calendrier complet.
 *
 * @param o.nom Le nom que l'agenda affichera dans sa liste.
 */
export function calendrier(o: { nom: string; description?: string; elements: readonly ElementAgenda[] }): string {
  const lignes: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NODE OS//Agenda//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    // Le nom : `NAME` est la forme normalisée (RFC 7986), `X-WR-CALNAME` celle
    // que lisent réellement Google et Apple. Les deux, donc.
    `NAME:${echapper(o.nom)}`,
    `X-WR-CALNAME:${echapper(o.nom)}`,
  ];
  if (o.description) {
    lignes.push(`DESCRIPTION:${echapper(o.description)}`, `X-WR-CALDESC:${echapper(o.description)}`);
  }
  lignes.push(
    // Une suggestion de rythme, que chaque agenda suit ou non : Apple et
    // Outlook la lisent, Google l'ignore et relit quand il veut.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  );

  // Ordre fixe : deux lectures du même état doivent rendre le même texte, quel
  // que soit l'ordre dans lequel Frappe a rendu les lignes.
  const tries = [...o.elements].sort((a, b) => {
    const da = debutDe(a);
    const db = debutDe(b);
    return da === db ? a.uid.localeCompare(b.uid) : da < db ? -1 : 1;
  });
  for (const e of tries) {
    const bloc = evenement(e);
    if (bloc) lignes.push(...bloc);
  }

  lignes.push("END:VCALENDAR");
  return lignes.map(plier).join(CRLF) + CRLF;
}
