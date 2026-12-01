/**
 * Une demande de démo : la lire, la contrôler, la traduire pour le CRM.
 *
 * Module PUR — aucun accès au réseau ni à la base : la route le nourrit et
 * écrit, ces fonctions décident. C'est ce qui le rend testable de bout en bout
 * (`tests/demande-demo.test.mts`).
 *
 * ── Ce qui entre : rien que ce qui est prévu ────────────────────────────────
 *
 * La route est PUBLIQUE : n'importe qui peut y poster n'importe quoi. Chaque
 * choix est relu contre la liste de `config/demo.ts`, chaque texte est coupé à
 * sa longueur, chaque créneau doit être un jour ouvré à venir. Ce qui ne
 * passe pas est refusé avec le champ fautif ; ce qui sent le robot (le champ
 * piège rempli, un envoi en moins de quatre secondes) est ACCEPTÉ sans suite,
 * pour ne pas lui apprendre ce qui l'a trahi.
 */
import { CHAMP_CODE_POSTAL, CHAMP_VILLE } from "@/config/crm-champs";
import {
  ACTIVITES,
  BESOINS,
  CRENEAUX_MAX,
  DUREE_MINIMALE_MS,
  ECHEANCES,
  EFFECTIFS,
  JOURS_PROPOSES,
  LONGUEURS,
  MOMENTS,
  OUTILS,
  libelleDe,
  type ChoixDemo,
} from "@/config/demo";

export interface Creneau {
  /** Le jour, à Paris : « 2026-10-19 ». */
  date: string;
  moment: "matin" | "apres-midi";
}

export interface DemandeDemo {
  activite: string;
  metier: string;
  effectif: string;
  besoins: string[];
  outil: string;
  echeance: string;
  creneaux: Creneau[];
  prenom: string;
  nom: string;
  entreprise: string;
  email: string;
  telephone: string;
  codePostal: string;
  ville: string;
  message: string;
  /** D'où venait la personne (`?forfait=enterprise`, une page de logiciel…). */
  origine: string;
}

export type LectureDemande =
  | { ok: true; demande: DemandeDemo; suspecte: boolean }
  | { ok: false; erreurs: Record<string, string> };

// ── Les jours, à l'heure de Paris ───────────────────────────────────────────

/** La date du jour à Paris, « AAAA-MM-JJ » — jamais celle du serveur, réglé en UTC. */
export function aujourdhuiAParis(maintenant: Date): string {
  // « en-CA » écrit les dates à l'ISO : 2026-10-16.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(maintenant);
}

function decaler(date: string, jours: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

/** Dimanche de Pâques (algorithme de Meeus, Jones et Butcher), « AAAA-MM-JJ ». */
export function paques(annee: number): string {
  const a = annee % 19;
  const b = Math.floor(annee / 100);
  const c = annee % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return `${annee}-${String(mois).padStart(2, "0")}-${String(jour).padStart(2, "0")}`;
}

/** Les onze jours fériés de métropole, pour une année. */
export function joursFeries(annee: number): Set<string> {
  const p = paques(annee);
  return new Set([
    `${annee}-01-01`,
    decaler(p, 1), // lundi de Pâques
    `${annee}-05-01`,
    `${annee}-05-08`,
    decaler(p, 39), // Ascension
    decaler(p, 50), // lundi de Pentecôte
    `${annee}-07-14`,
    `${annee}-08-15`,
    `${annee}-11-01`,
    `${annee}-11-11`,
    `${annee}-12-25`,
  ]);
}

/** Un jour où l'on peut faire une démo : ni samedi, ni dimanche, ni férié. */
export function estOuvre(date: string): boolean {
  const jourDeSemaine = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (jourDeSemaine === 0 || jourDeSemaine === 6) return false;
  return !joursFeries(Number(date.slice(0, 4))).has(date);
}

/** Les jours proposés : les `JOURS_PROPOSES` prochains jours ouvrés, à partir de demain. */
export function joursProposes(maintenant: Date, combien = JOURS_PROPOSES): string[] {
  const jours: string[] = [];
  let d = aujourdhuiAParis(maintenant);
  while (jours.length < combien) {
    d = decaler(d, 1);
    if (estOuvre(d)) jours.push(d);
  }
  return jours;
}

/** « lundi 19 octobre » */
export function jourEnClair(date: string): string {
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

/** « lundi 19 octobre, le matin (9 h – 12 h) » */
export function creneauEnClair(c: Creneau): string {
  const m = MOMENTS.find((x) => x.valeur === c.moment);
  return `${jourEnClair(c.date)}, ${m ? `${m.libelle.toLowerCase()} (${m.heures})` : c.moment}`;
}

/**
 * Un créneau reçu est-il recevable ? Un jour ouvré, entre demain et trois
 * semaines — plus large que la liste affichée : la page a pu rester ouverte
 * pendant la nuit, et sa liste a glissé d'un jour.
 */
export function creneauRecevable(c: Creneau, maintenant: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date) || Number.isNaN(new Date(`${c.date}T12:00:00Z`).getTime())) return false;
  if (!MOMENTS.some((m) => m.valeur === c.moment)) return false;
  const aujourdhui = aujourdhuiAParis(maintenant);
  return c.date >= aujourdhui && c.date <= decaler(aujourdhui, 21) && estOuvre(c.date);
}

// ── La lecture ──────────────────────────────────────────────────────────────

function texte(valeur: unknown, max: number): string {
  if (typeof valeur !== "string") return "";
  // Une seule ligne, sans caractère de contrôle : ces textes finissent dans
  // un e-mail et dans une fiche du CRM.
  return valeur.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function texteLong(valeur: unknown, max: number): string {
  if (typeof valeur !== "string") return "";
  return valeur.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

function choix(valeur: unknown, liste: readonly ChoixDemo[]): string | null {
  return typeof valeur === "string" && liste.some((c) => c.valeur === valeur) ? valeur : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Un téléphone : chiffres, espaces, points, tirets, un « + » en tête ; au moins neuf chiffres. */
export function telephoneLisible(brut: string): string | null {
  const t = brut.trim();
  if (!/^\+?[\d\s.\-()]{9,}$/.test(t)) return null;
  const chiffres = t.replace(/\D/g, "");
  return chiffres.length >= 9 && chiffres.length <= 15 ? t : null;
}

export function lireDemande(corps: unknown, maintenant: Date): LectureDemande {
  const c = (typeof corps === "object" && corps !== null ? corps : {}) as Record<string, unknown>;
  const erreurs: Record<string, string> = {};

  const activite = choix(c.activite, ACTIVITES);
  if (!activite) erreurs.activite = "Choisissez votre activité.";
  const effectif = choix(c.effectif, EFFECTIFS);
  if (!effectif) erreurs.effectif = "Dites combien vous êtes.";
  const outil = choix(c.outil, OUTILS);
  if (!outil) erreurs.outil = "Dites ce que vous utilisez aujourd'hui.";
  const echeance = choix(c.echeance, ECHEANCES);
  if (!echeance) erreurs.echeance = "Dites pour quand.";

  const besoins = Array.isArray(c.besoins)
    ? [...new Set(c.besoins.filter((b): b is string => choix(b, BESOINS) !== null))]
    : [];
  if (besoins.length === 0) erreurs.besoins = "Choisissez au moins ce que vous voulez voir.";

  const creneauxBruts = Array.isArray(c.creneaux) ? c.creneaux.slice(0, CRENEAUX_MAX + 1) : [];
  const creneaux: Creneau[] = [];
  for (const brut of creneauxBruts) {
    const b = (typeof brut === "object" && brut !== null ? brut : {}) as Record<string, unknown>;
    const creneau = { date: String(b.date ?? ""), moment: String(b.moment ?? "") } as Creneau;
    if (creneauRecevable(creneau, maintenant) && !creneaux.some((x) => x.date === creneau.date && x.moment === creneau.moment)) {
      creneaux.push(creneau);
    }
  }
  if (creneaux.length === 0) erreurs.creneaux = "Choisissez au moins un créneau.";
  else if (creneauxBruts.length > CRENEAUX_MAX) erreurs.creneaux = `Deux créneaux au plus.`;
  // Dans l'ordre du calendrier : le premier est celui que la relance retient.
  const rangDuMoment = (m: string) => (m === "matin" ? 0 : 1);
  creneaux.sort((a, b) => a.date.localeCompare(b.date) || rangDuMoment(a.moment) - rangDuMoment(b.moment));

  const prenom = texte(c.prenom, LONGUEURS.nom);
  if (!prenom) erreurs.prenom = "Votre prénom.";
  const nom = texte(c.nom, LONGUEURS.nom);
  if (!nom) erreurs.nom = "Votre nom.";
  const entreprise = texte(c.entreprise, LONGUEURS.entreprise);
  if (!entreprise) erreurs.entreprise = "Le nom de votre entreprise.";
  const email = texte(c.email, LONGUEURS.email).toLowerCase();
  if (!EMAIL.test(email)) erreurs.email = "Une adresse e-mail valide.";
  const telephone = telephoneLisible(texte(c.telephone, LONGUEURS.telephone));
  if (!telephone) erreurs.telephone = "Un numéro de téléphone, pour confirmer le créneau.";

  const codePostal = /^\d{5}$/.test(texte(c.codePostal, 5)) ? texte(c.codePostal, 5) : "";
  const ville = texte(c.ville, LONGUEURS.ville);
  const metier = texte(c.metier, LONGUEURS.metier);
  const message = texteLong(c.message, LONGUEURS.message);
  const origine = texte(c.origine, 60);

  if (Object.keys(erreurs).length > 0) return { ok: false, erreurs };

  // ── Le robot : accepté, sans suite ───────────────────────────────────────
  const piege = typeof c.site_web === "string" && c.site_web.trim() !== "";
  const ouvertA = typeof c.ouvertA === "number" ? c.ouvertA : NaN;
  const tropVite = !Number.isFinite(ouvertA) || maintenant.getTime() - ouvertA < DUREE_MINIMALE_MS;

  return {
    ok: true,
    suspecte: piege || tropVite,
    demande: {
      activite: activite!,
      metier,
      effectif: effectif!,
      besoins,
      outil: outil!,
      echeance: echeance!,
      creneaux,
      prenom,
      nom,
      entreprise,
      email,
      telephone: telephone!,
      codePostal,
      ville,
      message,
      origine,
    },
  };
}

// ── Ce que la demande devient dans le CRM ───────────────────────────────────

/** Les réponses, en lignes « question : réponse » — pour la note et pour l'e-mail. */
export function reponsesEnLignes(d: DemandeDemo): [string, string][] {
  return [
    ["Activité", libelleDe(ACTIVITES, d.activite) + (d.metier ? ` — ${d.metier}` : "")],
    ["Taille de l'équipe", libelleDe(EFFECTIFS, d.effectif)],
    ["Veut voir", d.besoins.map((b) => libelleDe(BESOINS, b)).join(", ")],
    ["Utilise aujourd'hui", libelleDe(OUTILS, d.outil)],
    ["Échéance", libelleDe(ECHEANCES, d.echeance)],
    ["Créneaux souhaités", d.creneaux.map(creneauEnClair).join(" ; ")],
    ["Contact", `${d.prenom} ${d.nom} — ${d.email} — ${d.telephone}`],
    ...(d.codePostal || d.ville ? ([["Lieu", [d.codePostal, d.ville].filter(Boolean).join(" ")]] as [string, string][]) : []),
    ...(d.message ? ([["Message", d.message]] as [string, string][]) : []),
    ...(d.origine ? ([["Venu de", d.origine]] as [string, string][]) : []),
  ];
}

function echapper(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * La piste. Le secteur d'activité n'est PAS posé dans `industry` : c'est un
 * lien vers « CRM Industry », et une valeur absente de la liste ferait refuser
 * toute la fiche par Frappe. Il est dans la note, avec le reste.
 */
export function ficheDePiste(d: DemandeDemo): Record<string, unknown> {
  return {
    first_name: d.prenom,
    last_name: d.nom,
    organization: d.entreprise,
    email: d.email,
    mobile_no: d.telephone,
    no_of_employees: EFFECTIFS.find((e) => e.valeur === d.effectif)?.frappe ?? "1-10",
    // Champs maison des pistes : ignorés par un site qui ne les a pas.
    ...(d.codePostal ? { [CHAMP_CODE_POSTAL]: d.codePostal } : {}),
    ...(d.ville ? { [CHAMP_VILLE]: d.ville } : {}),
  };
}

/** La note de la piste : toutes les réponses, lisibles d'un coup d'œil. */
export function noteDeLaDemande(d: DemandeDemo): { title: string; content: string } {
  const lignes = reponsesEnLignes(d)
    .map(([q, r]) => `<p><strong>${echapper(q)} :</strong> ${echapper(r).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return {
    title: "Demande de démo (site node-os.fr)",
    content: `<p>Demande reçue depuis le formulaire « Réserver une démo ».</p>${lignes}`,
  };
}

/** La relance : confirmer le créneau, pour le premier jour proposé. */
export function relanceDeConfirmation(d: DemandeDemo, piste: string): Record<string, unknown> {
  return {
    title: `Confirmer la démo — ${d.entreprise}`.slice(0, 140),
    status: "Todo",
    priority: "High",
    due_date: d.creneaux[0]?.date,
    description: `Créneaux souhaités : ${d.creneaux.map(creneauEnClair).join(" ; ")}. Téléphone : ${d.telephone}.`,
    reference_doctype: "CRM Lead",
    reference_docname: piste,
  };
}
