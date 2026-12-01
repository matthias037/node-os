import { createHash } from "node:crypto";
import { isIP } from "node:net";

/**
 * Le formulaire de contact de node-tech.eu, reçu par node-os.fr (22/10/2026).
 *
 * ── Pourquoi ici ─────────────────────────────────────────────────────────────
 *
 * Il tournait en PHP chez Hostinger (`contact.php`). Le 22/10, Hostinger a
 * signalé deux failles critiques de PHP ; la version du site (8.3.35) n'était
 * pas corrigée, et aucune version proposée par le serveur ne l'était encore
 * (8.5.11, 8.4.26 mesurées). node-tech.eu redevient un site sans aucun code
 * côté serveur ; le formulaire arrive ici.
 *
 * ── Les gardes, reprises une à une de contact.php ──────────────────────────
 *
 *   • POST depuis node-tech.eu seulement (403) ;
 *   • un champ piège invisible et trois secondes au moins entre l'ouverture de
 *     la page et l'envoi : un robot reçoit un SUCCÈS, rien ne part ;
 *   • cinq envois par heure et par visiteur (une IPv4, ou le préfixe /64 d'une
 *     IPv6), comptés APRÈS la validation : corriger sa saisie ne coûte rien ;
 *     l'adresse n'est gardée que sous forme d'empreinte salée ;
 *   • les listes du formulaire sont fermées : une valeur inconnue est refusée ;
 *   • aucune saisie dans un en-tête du courriel, sauf la réponse (Reply-To),
 *     et seulement une fois l'adresse validée ;
 *   • le contenu des messages n'est jamais journalisé.
 *
 * Ce fichier n'a ni base ni réseau : `tests/agence-contact.test.mts` l'éprouve.
 * Ses listes sont relues par la construction de node-tech.eu, qui refuse un
 * formulaire qui s'en écarte.
 */

export const DESTINATAIRE = "contact@node-tech.eu";
export const ORIGINES = ["https://node-tech.eu", "https://www.node-tech.eu"] as const;
export const PAGE_CONTACT = "https://node-tech.eu/contact";
export const DELAI_MINIMAL_MS = 3000;
export const ECHEC_ENVOI = "L'envoi a échoué. Écrivez-nous directement à contact@node-tech.eu.";

export const TYPES = ["professionnel", "particulier"] as const;
export const OFFRES: Record<string, string> = {
  nodeos: "NØDE OS et ses outils d'IA",
  "sur-mesure": "Nos services (audit, développement, site, hébergement, formation, maintenance)",
};
export const SECTEURS = ["Industrie", "Commerce", "Services et conseil", "Santé et médico-social", "Logistique et transport", "Bâtiment et BTP", "Immobilier", "Restauration et hôtellerie", "Éducation et formation", "Jeune entreprise", "Agriculture", "Artisanat", "Autre"];
export const PROJETS = ["Audit de vos outils", "Logiciel métier, ERP ou CRM", "Application web sur mesure", "Intégration de systèmes ou API", "Automatisation de processus", "Site vitrine ou site de vente en ligne", "Hébergement dédié ou IA en local", "Formation", "Maintenance et suivi", "Refonte d'un outil existant", "Question sur NØDE OS", "Autre, ou je ne sais pas encore"];
export const BUDGETS = ["Moins de 5 000 €", "De 5 000 à 10 000 €", "De 10 000 à 25 000 €", "Plus de 25 000 €", "Je ne sais pas encore"];
export const DELAIS = ["Moins d'un mois", "De un à trois mois", "De trois à six mois", "Plus de six mois", "Pas d'échéance"];

export interface DemandeAgence {
  type: string;
  nom: string;
  email: string;
  telephone: string;
  societe: string;
  secteur: string;
  projet: string;
  budget: string;
  delai: string;
  offres: string[];
  prospection: boolean;
  message: string;
}

export type Lecture =
  | { ok: true; demande: DemandeAgence }
  | { ok: false; robot: true }
  | { ok: false; robot: false; erreur: string };

/** Les champs reçus : une valeur, ou plusieurs pour un même nom (`offres`). */
export type Champs = Map<string, string[]>;

/** L'origine de la demande est-elle node-tech.eu ? `Origin`, sinon `Referer`. */
export function origineAdmise(origin: string | null, referer: string | null): string | null {
  const brute = origin && origin !== "null" ? origin : referer ?? "";
  let source: string;
  try {
    source = new URL(brute).origin;
  } catch {
    return null;
  }
  return (ORIGINES as readonly string[]).includes(source) ? source : null;
}

const refuse = (erreur: string): Lecture => ({ ok: false, robot: false, erreur });

/**
 * Une seule valeur pour ce nom. Plusieurs (`nom[]=…` répété) : `null`, et le
 * champ est tenu pour invalide.
 */
function unique(champs: Champs, nom: string): string | null {
  const v = champs.get(nom) ?? [];
  return v.length <= 1 ? (v[0] ?? "") : null;
}

/** Un champ court : sans caractère de contrôle, espaces resserrés. */
function court(v: string): string {
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

const ADRESSE = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]{2,}$/;

/** Lit et valide une demande, comme le faisait contact.php. */
export function lireDemandeAgence(champs: Champs, maintenantMs: number): Lecture {
  // ── Robots : un succès, rien d'envoyé ──
  const piege = unique(champs, "site_web");
  if (piege === null || piege.trim() !== "") return { ok: false, robot: true };
  const ouverture = unique(champs, "ouverture") ?? "";
  const envoi = unique(champs, "envoi") ?? "";
  if (/^\d+$/.test(ouverture)) {
    // Les deux heures viennent du navigateur quand le script a tourné : pas de
    // décalage d'horloge entre lui et le serveur.
    const fin = /^\d+$/.test(envoi) ? Number(envoi) : maintenantMs;
    const delta = fin - Number(ouverture);
    if (delta >= 0 && delta < DELAI_MINIMAL_MS) return { ok: false, robot: true };
  }

  // ── Validation ──
  const lus: Record<string, string> = {};
  const limites: [string, number, string][] = [
    ["type", 20, "Vous êtes"],
    ["nom", 120, "Nom complet"],
    ["email", 254, "Adresse e-mail"],
    ["telephone", 40, "Téléphone"],
    ["societe", 160, "Entreprise"],
    ["secteur", 80, "Secteur"],
    ["projet", 80, "Type de projet"],
    ["budget", 40, "Budget"],
    ["delai", 40, "Délai"],
  ];
  for (const [nom, max, libelle] of limites) {
    const brut = unique(champs, nom);
    if (brut === null) return refuse(`Le champ « ${libelle} » n'est pas valide.`);
    if (nom === "email" && /[\r\n]|%0a|%0d/i.test(brut)) return refuse("L'adresse e-mail n'est pas valide.");
    const v = court(brut);
    if ([...v].length > max) return refuse(`Le champ « ${libelle} » est trop long (${max} caractères au plus).`);
    lus[nom] = v;
  }

  const dansLaListe = (v: string, liste: readonly string[], libelle: string) =>
    v === "" || liste.includes(v) ? null : refuse(`Le choix « ${libelle} » n'est pas reconnu.`);
  const horsListe =
    dansLaListe(lus.type, TYPES, "Vous êtes") ??
    dansLaListe(lus.secteur, SECTEURS, "Secteur") ??
    dansLaListe(lus.projet, PROJETS, "Type de projet") ??
    dansLaListe(lus.budget, BUDGETS, "Budget") ??
    dansLaListe(lus.delai, DELAIS, "Délai");
  if (horsListe) return horsListe;

  const offres: string[] = [];
  for (const o of champs.get("offres") ?? []) {
    if (!Object.hasOwn(OFFRES, o)) return refuse("Le choix « Ce qui vous intéresse » n'est pas reconnu.");
    offres.push(OFFRES[o]);
  }

  const brut = unique(champs, "message");
  if (brut === null) return refuse("Le message n'est pas valide.");
  const message = brut
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();

  const manquants: string[] = [];
  if (lus.nom === "") manquants.push("votre nom");
  if (lus.email === "") manquants.push("votre adresse e-mail");
  if (lus.projet === "") manquants.push("le type de projet");
  if ([...message].length < 20) manquants.push("la description du projet (20 caractères au moins)");
  if (manquants.length) return refuse(`Il manque ${manquants.join(", ")}.`);
  if ([...message].length > 5000) return refuse("La description est trop longue (5 000 caractères au plus).");
  if (!ADRESSE.test(lus.email)) return refuse("L'adresse e-mail n'est pas valide.");

  return {
    ok: true,
    demande: {
      type: lus.type || "professionnel",
      nom: lus.nom,
      email: lus.email,
      telephone: lus.telephone,
      societe: lus.societe,
      secteur: lus.secteur,
      projet: lus.projet,
      budget: lus.budget,
      delai: lus.delai,
      offres,
      prospection: unique(champs, "prospection") === "oui",
      message,
    },
  };
}

/**
 * Ce qui identifie un visiteur pour la limite de débit, sous forme
 * d'empreinte salée — jamais l'adresse en clair :
 *   • une IPv4 : elle-même ;
 *   • une IPv6 : son préfixe /64 (tout abonné en a au moins un, et changerait
 *     sinon de compteur à chaque envoi) ;
 *   • une IPv4 écrite en IPv6 (::ffff:a.b.c.d) : l'IPv4, sans regroupement.
 */
export function cleDuVisiteur(ip: string, sel: string): string {
  let cle = ip.trim();
  const mappee = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(cle);
  if (mappee) cle = mappee[1];
  else if (isIP(cle) === 6) cle = `${prefixe64(cle)}::/64`;
  return createHash("sha256").update(sel + cle).digest("hex").slice(0, 32);
}

/** Les quatre premiers groupes d'une IPv6, développée. */
function prefixe64(ip: string): string {
  const [gauche, droite = ""] = ip.split("::");
  const g = gauche ? gauche.split(":") : [];
  const d = ip.includes("::") && droite ? droite.split(":") : [];
  const groupes = ip.includes("::") ? [...g, ...Array(8 - g.length - d.length).fill("0"), ...d] : g;
  return groupes.slice(0, 4).map((x) => (x || "0").toLowerCase().replace(/^0+(?=.)/, "")).join(":");
}

/** Le corps du courriel, en lignes. */
export function lignesDuCourriel(d: DemandeAgence, quand: Date, pageOrigine: string): string[] {
  const date = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(quand)
    .replace(" ", " à ");
  const ou = (v: string) => (v !== "" ? v : "—");
  return [
    "Nouvelle demande de contact reçue sur node-tech.eu.",
    "",
    `Date : ${date} (heure de Paris)`,
    `Page d'origine : ${pageOrigine || "non transmise"}`,
    "",
    `Vous êtes : ${d.type}`,
    `Nom : ${d.nom}`,
    `E-mail : ${d.email}`,
    `Téléphone : ${ou(d.telephone)}`,
    `Entreprise : ${ou(d.societe)}`,
    `Secteur : ${ou(d.secteur)}`,
    `Ce qui l'intéresse : ${d.offres.length ? d.offres.join(", ") : "—"}`,
    `Type de projet : ${d.projet}`,
    `Budget envisagé : ${ou(d.budget)}`,
    `Délai souhaité : ${ou(d.delai)}`,
    `Accepte d'être recontacté(e) au sujet des offres : ${d.prospection ? "oui" : "non"}`,
    "",
    "Message :",
    d.message,
    "",
    "— Répondre à ce courriel répond directement à la personne.",
  ];
}

/** La page d'où vient la demande, si elle est sur node-tech.eu ; sinon vide. */
export function pageDOrigine(referer: string | null): string {
  if (!referer || !origineAdmise(null, referer)) return "";
  return referer.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 300);
}

/**
 * Le message Discord de #ventes : seules des valeurs choisies dans les listes
 * — rien qui identifie le visiteur, aucune saisie libre. La politique de
 * confidentialité promet que les messages ne vont qu'à contact@node-tech.eu.
 */
export function messageDiscord(d: DemandeAgence, maintenant: Date) {
  const champs: [string, string][] = [
    ["Type de projet", d.projet],
    ["Ce qui l'intéresse", d.offres.join(", ")],
    ["Budget", d.budget],
    ["Délai", d.delai],
    ["Secteur", d.secteur],
    ["Demandeur", d.type],
  ];
  return {
    username: "node-tech.eu",
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: "📬 Nouvelle demande de contact",
        description: "Coordonnées et message : boîte contact@node-tech.eu.",
        color: 0x2ecc71,
        fields: champs.filter(([, v]) => v !== "").map(([name, value]) => ({ name, value, inline: true })),
        timestamp: maintenant.toISOString(),
      },
    ],
  };
}

/** L'adresse du webhook, si elle a la forme attendue ; sinon `null`. */
export function webhookDiscord(env: Record<string, string | undefined> = process.env): string | null {
  const url = (env.AGENCE_DISCORD_WEBHOOK ?? "").trim();
  return /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url) ? url : null;
}
