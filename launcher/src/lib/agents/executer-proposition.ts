"use client";

import { convertirPisteEnAffaire, creerDocument, listerDocuments } from "@/lib/erp/api";
import type { Proposition } from "@/lib/agents/proposition";
import {
  contenuNote,
  donneesConversion,
  donneesEntreprise,
  donneesPiste,
  donneesRelance,
  donneesTache,
} from "@/lib/agents/donnees-execution";

/**
 * Exécuter une proposition confirmée — le geste que le CRM avait et pas nous.
 *
 * ── Pourquoi côté NAVIGATEUR, et non par une route du launcher ─────────────
 *
 * C'est le choix déjà fait par `lib/erp/api.ts`, et il est le bon : Caddy route
 * `/api/resource/*` vers Frappe sur LA MÊME ORIGINE que le launcher. Le cookie
 * `sid` part donc tout seul, et l'écriture s'exécute avec l'identité RÉELLE de
 * la personne.
 *
 * ⚠️  Un relais côté serveur aurait écrit avec le COMPTE DE SERVICE, qui est
 *     System Manager. L'assistant aurait alors pu créer des documents que la
 *     personne n'a pas le droit de créer — et le refus de Frappe, seule
 *     véritable frontière, n'aurait plus rien refusé. C'est exactement le
 *     raisonnement qui a fait passer l'agent Messagerie par le launcher, et il
 *     conduit ici à la conclusion inverse : là-bas notre modèle d'accès n'existe
 *     pas chez Frappe, ici il y est tout entier.
 *
 * ── Ce qui est exécutable, et ce qui ne le sera jamais ─────────────────────
 *
 * TROIS créations : une tâche, une piste, une entreprise. Elles partagent la
 * propriété qui l'autorise — c'est anodin, sans montant, et défaisable d'un
 * clic. Les valeurs retenues sont décidées par `donnees-execution.ts`, une
 * liste blanche testée sans réseau.
 *
 * ⚠️  NE JAMAIS Y AJOUTER UN DEVIS, UNE FACTURE, UNE ÉCRITURE, UNE AFFAIRE NI UN
 *     CONGÉ. Ces documents engagent l'entreprise, portent des montants, et se
 *     corrigent mal une fois validés. Ils restent en `CreateDraft` : l'écran
 *     s'ouvre prérempli, la personne relit, et c'est elle qui enregistre.
 */

export interface ResultatExecution {
  ok: boolean;
  /** Ce qu'on affiche à la personne, dans les deux cas. */
  message: string;
  /** Nom du document créé, quand il y en a un. */
  document?: string;
  /**
   * La fiche existait déjà : rien n'a été créé, et ce n'est pas un échec.
   * La carte le dit autrement qu'une erreur — sinon « déposer deux fois le même
   * fichier » ressemblerait à une panne.
   */
  existant?: boolean;
}

export async function executerProposition(
  p: Proposition,
): Promise<ResultatExecution> {
  switch (p.type) {
    case "CreerTache":
      return creerTache(p);
    case "CreerPiste":
      return creerPiste(p);
    case "CreerEntreprise":
      return creerEntreprise(p);
    case "CreerRelance":
      return creerRelance(p);
    case "ConvertirPiste":
      return convertirPiste(p);
    default:
      return { ok: false, message: "Cette action n'est pas exécutable." };
  }
}

/** Le refus de Frappe est RESTITUÉ, jamais remplacé par un message générique. */
function motif(err: unknown): string {
  return err instanceof Error ? err.message : "cause inconnue";
}

async function creerTache(p: Proposition): Promise<ResultatExecution> {
  const preparation = donneesTache(p);
  if (!preparation.ok) return { ok: false, message: preparation.message };
  try {
    const doc = await creerDocument("Task", preparation.donnees);
    return { ok: true, message: `Tâche « ${preparation.nom} » créée.`, document: doc.name };
  } catch (err) {
    return { ok: false, message: `La tâche n'a pas été créée : ${motif(err)}` };
  }
}

async function creerPiste(p: Proposition): Promise<ResultatExecution> {
  const preparation = donneesPiste(p);
  if (!preparation.ok) return { ok: false, message: preparation.message };
  const { donnees, nom, avertissement, complement } = preparation;

  // ── Déjà là ? ─────────────────────────────────────────────────────────────
  //
  // Déposer deux fois le même fichier, ou cliquer « Tout ajouter » après avoir
  // ajouté trois fiches à la main, ne doit pas dédoubler le CRM. L'e-mail est la
  // meilleure clé ; sans lui, le nom ET l'entreprise.
  //
  // ⚠️  Une lecture refusée (droits, réseau) N'EMPÊCHE PAS la création : Frappe
  //     reste juge de ce que la personne peut écrire, et un doublon possible
  //     vaut mieux qu'une fiche jamais créée.
  const filtres: Record<string, unknown> = donnees.email
    ? { email: donnees.email }
    : { first_name: donnees.first_name, organization: donnees.organization ?? "" };
  try {
    const existantes = await listerDocuments("CRM Lead", {
      champs: ["lead_name"],
      filtres,
      limite: 1,
    });
    if (existantes.length > 0) {
      return {
        ok: true,
        existant: true,
        message: `Déjà dans vos pistes, sous « ${String(existantes[0].lead_name || nom)} » : rien n'a été ajouté.`,
        document: existantes[0].name,
      };
    }
  } catch {
    // Voir ci-dessus : on tente la création.
  }

  let piste: string;
  try {
    piste = (await creerDocument("CRM Lead", donnees)).name;
  } catch (err) {
    return { ok: false, message: `La piste n'a pas été ajoutée : ${motif(err)}` };
  }

  // L'adresse et le secteur, dans une note attachée. Son échec ne défait PAS la
  // piste — qui existe, et que la personne doit pouvoir retrouver — mais il est
  // dit : sinon on croirait l'adresse enregistrée.
  let suite = "";
  if (complement) {
    try {
      await creerDocument("FCRM Note", {
        title: "Informations du fichier importé",
        content: contenuNote(complement),
        reference_doctype: "CRM Lead",
        reference_docname: piste,
      });
      suite = ` ${complement.map((c) => c.libelle.toLowerCase()).join(" et ")} en note.`;
    } catch (err) {
      suite = ` La note (${complement.map((c) => c.libelle.toLowerCase()).join(", ")}) n'a pas été enregistrée : ${motif(err)}`;
    }
  }

  return {
    ok: true,
    message: `Piste « ${nom} » ajoutée.${suite}${avertissement ? ` ${avertissement}` : ""}`,
    document: piste,
  };
}

async function creerEntreprise(p: Proposition): Promise<ResultatExecution> {
  const preparation = donneesEntreprise(p);
  if (!preparation.ok) return { ok: false, message: preparation.message };
  const { donnees, nom } = preparation;

  // Le doctype se nomme PAR `organization_name` : Frappe refuserait le doublon,
  // mais en anglais et sous forme d'erreur. On le dit avant, et autrement.
  try {
    const existantes = await listerDocuments("CRM Organization", {
      champs: ["organization_name"],
      filtres: { organization_name: nom },
      limite: 1,
    });
    if (existantes.length > 0) {
      return {
        ok: true,
        existant: true,
        message: "Déjà dans vos entreprises : rien n'a été ajouté.",
        document: existantes[0].name,
      };
    }
  } catch {
    // Lecture refusée : on tente la création, Frappe tranchera.
  }

  try {
    const doc = await creerDocument("CRM Organization", donnees);
    return { ok: true, message: `Entreprise « ${nom} » ajoutée.`, document: doc.name };
  } catch (err) {
    return { ok: false, message: `L'entreprise n'a pas été ajoutée : ${motif(err)}` };
  }
}

async function creerRelance(p: Proposition): Promise<ResultatExecution> {
  const preparation = donneesRelance(p);
  if (!preparation.ok) return { ok: false, message: preparation.message };
  const { donnees, nom, avertissement } = preparation;
  try {
    const doc = await creerDocument("CRM Task", donnees);
    return {
      ok: true,
      message: `Relance « ${nom} » créée.${avertissement ? ` ${avertissement}` : ""}`,
      document: doc.name,
    };
  } catch (err) {
    return { ok: false, message: `La relance n'a pas été créée : ${motif(err)}` };
  }
}

/**
 * Convertir une piste : Frappe crée l'interlocuteur, l'entreprise et l'affaire.
 * Une piste déjà convertie le dit sans rien refaire — Frappe accepterait de
 * créer une seconde affaire, et ce serait un doublon.
 */
async function convertirPiste(p: Proposition): Promise<ResultatExecution> {
  const preparation = donneesConversion(p);
  if (!preparation.ok) return { ok: false, message: preparation.message };
  const { donnees, nom } = preparation;
  try {
    const deja = await listerDocuments("CRM Deal", { champs: ["organization"], filtres: { lead: nom }, limite: 1 });
    if (deja.length > 0) {
      return {
        ok: true,
        existant: true,
        message: `Cette piste est déjà convertie : affaire ${String(deja[0].organization || deja[0].name)}.`,
        document: deja[0].name,
      };
    }
  } catch {
    // Lecture refusée : on tente la conversion, Frappe reste juge.
  }
  try {
    const affaire = await convertirPisteEnAffaire(nom, donnees);
    return { ok: true, message: `Affaire ${affaire} créée depuis la piste. Ouvrez-la dans Affaires.`, document: affaire };
  } catch (err) {
    return { ok: false, message: `La piste n'a pas été convertie : ${motif(err)}` };
  }
}
