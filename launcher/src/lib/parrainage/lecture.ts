/**
 * L'affiliation — ce qui se décide SANS base ni réseau (19/10/2026) : relire
 * le questionnaire du candidat. Pur, donc testé de bout en bout
 * (`tests/parrainage.test.mts`). Le parrainage entre clients a été retiré le
 * même jour, à la demande de Matthias.
 */

import {
  CANAUX,
  DUREE_MINIMALE_MS,
  LONGUEURS,
  METIERS_AFFILIE,
  PORTEFEUILLES,
  SECTEURS,
  libelleDe,
  type Choix,
} from "@/config/parrainage";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function texte(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function texteLong(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

function choix(v: unknown, liste: readonly Choix[]): string | null {
  return typeof v === "string" && liste.some((c) => c.valeur === v) ? v : null;
}

function plusieurs(v: unknown, liste: readonly Choix[]): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => choix(x, liste) !== null))] : [];
}

function telephoneLisible(t: string): string | null {
  if (!/^\+?[\d\s.\-()]{9,}$/.test(t)) return null;
  const chiffres = t.replace(/\D/g, "");
  return chiffres.length >= 9 && chiffres.length <= 15 ? t : null;
}

/** Un robot : champ piège rempli, ou formulaire rempli en moins de 4 s. Accepté, sans suite. */
function suspect(c: Record<string, unknown>, maintenant: Date): boolean {
  const piege = typeof c.site_web === "string" && c.site_web.trim() !== "";
  const ouvertA = typeof c.ouvertA === "number" ? c.ouvertA : NaN;
  return piege || !Number.isFinite(ouvertA) || maintenant.getTime() - ouvertA < DUREE_MINIMALE_MS;
}

// ── Devenir affilié ─────────────────────────────────────────────────────────

export interface Candidature {
  metier: string;
  precision: string;
  secteurs: string[];
  portefeuille: string;
  canaux: string[];
  prenom: string;
  nom: string;
  entreprise: string;
  siren: string;
  email: string;
  telephone: string;
  ville: string;
  message: string;
}

export type Lecture<T> = { ok: true; valeur: T; suspecte: boolean } | { ok: false; erreurs: Record<string, string> };

export function lireCandidature(corps: unknown, maintenant: Date): Lecture<Candidature> {
  const c = (typeof corps === "object" && corps !== null ? corps : {}) as Record<string, unknown>;
  const erreurs: Record<string, string> = {};

  const metier = choix(c.metier, METIERS_AFFILIE);
  if (!metier) erreurs.metier = "Dites ce que vous faites.";
  const secteurs = plusieurs(c.secteurs, SECTEURS);
  if (secteurs.length === 0) erreurs.secteurs = "Choisissez au moins un secteur.";
  const portefeuille = choix(c.portefeuille, PORTEFEUILLES);
  if (!portefeuille) erreurs.portefeuille = "Dites combien d'entreprises vous accompagnez.";
  const canaux = plusieurs(c.canaux, CANAUX);
  if (canaux.length === 0) erreurs.canaux = "Choisissez au moins une façon d'en parler.";

  const prenom = texte(c.prenom, LONGUEURS.nom);
  if (!prenom) erreurs.prenom = "Votre prénom.";
  const nom = texte(c.nom, LONGUEURS.nom);
  if (!nom) erreurs.nom = "Votre nom.";
  const entreprise = texte(c.entreprise, LONGUEURS.entreprise);
  if (!entreprise) erreurs.entreprise = "Le nom de votre entreprise.";
  const email = texte(c.email, LONGUEURS.email).toLowerCase();
  if (!EMAIL.test(email)) erreurs.email = "Une adresse e-mail valide.";
  const telephone = telephoneLisible(texte(c.telephone, LONGUEURS.telephone));
  if (!telephone) erreurs.telephone = "Un numéro de téléphone, pour vous rappeler.";
  const sirenBrut = texte(c.siren, 20).replace(/\s/g, "");
  if (sirenBrut && !/^\d{9}$/.test(sirenBrut)) erreurs.siren = "Le SIREN compte 9 chiffres.";

  if (Object.keys(erreurs).length > 0) return { ok: false, erreurs };
  return {
    ok: true,
    suspecte: suspect(c, maintenant),
    valeur: {
      metier: metier!,
      precision: texte(c.precision, LONGUEURS.precision),
      secteurs,
      portefeuille: portefeuille!,
      canaux,
      prenom,
      nom,
      entreprise,
      siren: sirenBrut,
      email,
      telephone: telephone!,
      ville: texte(c.ville, LONGUEURS.ville),
      message: texteLong(c.message, LONGUEURS.message),
    },
  };
}

export function candidatureEnLignes(d: Candidature): [string, string][] {
  return [
    ["Métier", libelleDe(METIERS_AFFILIE, d.metier) + (d.precision ? ` — ${d.precision}` : "")],
    ["Ses clients", d.secteurs.map((s) => libelleDe(SECTEURS, s)).join(", ")],
    ["Entreprises accompagnées", libelleDe(PORTEFEUILLES, d.portefeuille)],
    ["En parlerait", d.canaux.map((s) => libelleDe(CANAUX, s)).join(", ")],
    ["Contact", `${d.prenom} ${d.nom} — ${d.email} — ${d.telephone}`],
    ["Entreprise", d.entreprise + (d.siren ? ` (SIREN ${d.siren})` : "") + (d.ville ? `, ${d.ville}` : "")],
    ...(d.message ? ([["Message", d.message]] as [string, string][]) : []),
  ];
}
