import type { Proposition } from "@/lib/agents/proposition";

/**
 * Ce qu'une création confirmée écrit vraiment — décidé ici, SANS réseau.
 *
 * ── Pourquoi une liste blanche ──────────────────────────────────────────────
 *
 * Les `defaults` sont écrits par un modèle de langage. Les recopier tels quels
 * dans Frappe, c'est lui laisser poser n'importe quel champ — `lead_owner`,
 * `converted`, `naming_series` — sur la seule foi d'une réponse de modèle. On
 * ne retient que les champs nommés ci-dessous, validés comme Frappe les
 * validerait : une valeur qu'il refuserait fait échouer TOUTE la création, avec
 * un message en anglais que personne ne comprendrait. Une valeur illisible est
 * donc écartée, et la carte le dit.
 */

export type Preparation =
  | {
      ok: true;
      donnees: Record<string, unknown>;
      nom: string;
      /** Ce qui a été écarté, et pourquoi — affiché sous la carte. */
      avertissement?: string;
      /**
       * Ce que la fiche ne sait pas porter, gardé dans une NOTE attachée : une
       * piste n'a ni champ d'adresse ni champ de secteur libre.
       */
      complement?: { libelle: string; valeur: string }[];
    }
  | { ok: false; message: string };

/**
 * Ce qu'un modèle écrit pour « rien » quand la cellule est vide. Posé dans une
 * fiche, « N/A » devient une adresse e-mail que le commercial essaiera.
 */
const VIDES = new Set(["-", "—", "n/a", "na", "nc", "inconnu", "non renseigné", "aucun", "aucune", "null", "none"]);

function texte(valeur: unknown, longueurMax: number): string {
  if (typeof valeur !== "string" && typeof valeur !== "number") return "";
  const t = String(valeur).trim().replace(/\s+/g, " ");
  if (!t || VIDES.has(t.toLowerCase())) return "";
  return t.slice(0, longueurMax);
}

/** Le contrôle de Frappe sur un champ `Phone` : 1 à 20 caractères parmi ceux-ci. */
const TELEPHONE_FRAPPE = /^[0-9 +_\-,.*#()]{1,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ── Tâche ───────────────────────────────────────────────────────────────────

/** `Task.priority` n'accepte que ces quatre valeurs ; toute autre est refusée. */
const PRIORITES = new Set(["Low", "Medium", "High", "Urgent"]);

export function donneesTache(p: Proposition): Preparation {
  const d = p.defaults ?? {};
  const sujet = (p.subject ?? "").trim();
  if (!sujet) {
    // Frappe refuserait de toute façon : on le dit AVANT l'aller-retour, avec
    // une phrase compréhensible plutôt qu'une erreur de validation en anglais.
    return { ok: false, message: "Cette tâche n'a pas d'intitulé : rien n'a été créé." };
  }

  const donnees: Record<string, unknown> = {
    subject: sujet.slice(0, 140),
    status: "Open",
  };

  const description = typeof d.description === "string" ? d.description.trim() : "";
  if (description) donnees.description = description.slice(0, 4000);

  // ⚠️  La date est VALIDÉE, pas recopiée. Un modèle écrit volontiers
  //     « vendredi » ou « 12/09/2026 » ; Frappe attend `YYYY-MM-DD` et rejette
  //     le reste par une erreur que personne ne comprendrait. Une échéance
  //     illisible est simplement omise : une tâche sans date vaut mieux qu'une
  //     création refusée.
  const echeance = typeof d.echeance === "string" ? d.echeance.trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(echeance)) donnees.exp_end_date = echeance;

  const priorite = typeof d.priorite === "string" ? d.priorite.trim() : "";
  if (PRIORITES.has(priorite)) donnees.priority = priorite;

  // ⚠️  Le PROJET n'est posé que s'il ressemble à un identifiant Frappe. Le
  //     modèle propose souvent un nom lisible (« Chantier Dupont ») là où
  //     ERPNext attend le `name` du document. Un projet inexistant fait échouer
  //     toute la création — alors qu'une tâche sans projet reste utile et se
  //     rattache en deux clics.
  const projet = typeof d.projet === "string" ? d.projet.trim() : "";
  if (projet && /^[A-Za-z0-9\-_./]+$/.test(projet)) donnees.project = projet;

  return { ok: true, donnees, nom: sujet.slice(0, 60) };
}

// ── Piste ───────────────────────────────────────────────────────────────────

export function donneesPiste(p: Proposition): Preparation {
  const d = p.defaults ?? {};
  const organisation = texte(d.organization, 140);
  // `first_name` est le SEUL champ obligatoire. Une ligne de prospection ne
  // nomme souvent qu'une entreprise : son nom en tient lieu, comme l'invite le
  // demande — et comme le modèle l'oublie parfois.
  const prenom = texte(d.first_name, 140) || organisation;
  if (!prenom) {
    return { ok: false, message: "Cette piste n'a ni nom ni entreprise : rien n'a été ajouté." };
  }

  // `status` est un lien OBLIGATOIRE vers « CRM Lead Status » : « New » est
  // l'état d'entrée de Frappe CRM, celui que pose aussi le formulaire.
  const donnees: Record<string, unknown> = { first_name: prenom, status: "New" };
  const ecartes: string[] = [];

  const nomFamille = texte(d.last_name, 140);
  if (nomFamille) donnees.last_name = nomFamille;
  if (organisation) donnees.organization = organisation;

  const email = texte(d.email, 140);
  if (email) {
    if (EMAIL.test(email)) donnees.email = email;
    else ecartes.push(`l'e-mail « ${email} »`);
  }

  const telephone = texte(d.mobile_no, 40);
  if (telephone) {
    if (TELEPHONE_FRAPPE.test(telephone)) donnees.mobile_no = telephone;
    else ecartes.push(`le téléphone « ${telephone} »`);
  }

  const site = texte(d.website, 200);
  if (site) donnees.website = site;
  const fonction = texte(d.job_title, 140);
  if (fonction) donnees.job_title = fonction;

  // ── Ce que la piste ne sait pas porter ───────────────────────────────────
  //
  // Une liste de prospects a presque toujours une adresse et un secteur
  // d'activité. `CRM Lead` n'a aucun champ d'adresse, et son `industry` est un
  // lien vers une liste fermée (« Fabrication industriel » n'y figure pas) : les
  // deux colonnes disparaissaient à l'import. Elles sont gardées, telles
  // qu'écrites, dans une note attachée à la piste.
  const complement = [
    { libelle: "Adresse", valeur: texte(d.adresse, 300) },
    { libelle: "Secteur", valeur: texte(d.secteur, 140) },
  ].filter((ligne) => ligne.valeur);

  const nom = [prenom, nomFamille].filter(Boolean).join(" ");
  return {
    ok: true,
    donnees,
    nom,
    avertissement: ecartes.length > 0 ? `Écarté, car illisible : ${ecartes.join(", ")}.` : undefined,
    complement: complement.length > 0 ? complement : undefined,
  };
}

const ENTITES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/**
 * Le contenu HTML de la note (le champ est un éditeur de texte riche).
 *
 * ⚠️  Les valeurs viennent d'un fichier et d'un modèle : ÉCHAPPÉES. Une cellule
 *     « <img src=x onerror=…> » ne doit pas devenir du HTML actif dans la fiche
 *     du commercial qui l'ouvrira.
 */
export function contenuNote(complement: { libelle: string; valeur: string }[]): string {
  const echapper = (v: string) => v.replace(/[&<>"']/g, (c) => ENTITES[c]);
  return complement
    .map(({ libelle, valeur }) => `<p><strong>${echapper(libelle)} :</strong> ${echapper(valeur)}</p>`)
    .join("");
}

// ── Entreprise ──────────────────────────────────────────────────────────────

export function donneesEntreprise(p: Proposition): Preparation {
  const d = p.defaults ?? {};
  // ⚠️  Le doctype se NOMME par ce champ (`autoname: field:organization_name`) :
  //     sans lui, Frappe refuse avec un message illisible.
  const nom = texte(d.organization_name, 140) || texte(d.organization, 140);
  if (!nom) {
    return { ok: false, message: "Cette entreprise n'a pas de nom : rien n'a été ajouté." };
  }
  const donnees: Record<string, unknown> = { organization_name: nom };
  const site = texte(d.website, 200);
  if (site) donnees.website = site;
  return { ok: true, donnees, nom };
}

// ── Relance (CRM) ───────────────────────────────────────────────────────────

/** Les fiches auxquelles une relance peut se rattacher, et la forme de leur identifiant. */
const FICHES_RELANCE: Record<string, RegExp> = {
  "CRM Lead": /^CRM-LEAD-\d{4}-\d+$/,
  "CRM Deal": /^CRM-DEAL-\d{4}-\d+$/,
};

/** `CRM Task.priority` : Low, Medium ou High — pas d'« Urgent » ici. */
const PRIORITES_RELANCE = new Set(["Low", "Medium", "High"]);

export function donneesRelance(p: Proposition): Preparation {
  const d = p.defaults ?? {};
  const sujet = (p.subject ?? "").trim();
  if (!sujet) {
    return { ok: false, message: "Cette relance n'a pas d'intitulé : rien n'a été créé." };
  }
  const donnees: Record<string, unknown> = { title: sujet.slice(0, 140), status: "Todo" };
  const ecartes: string[] = [];

  const echeance = typeof d.echeance === "string" ? d.echeance.trim() : "";
  if (echeance) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(echeance)) donnees.due_date = echeance;
    else ecartes.push(`l'échéance « ${echeance} »`);
  }
  const priorite = typeof d.priorite === "string" ? d.priorite.trim() : "";
  if (PRIORITES_RELANCE.has(priorite)) donnees.priority = priorite;
  const description = typeof d.description === "string" ? d.description.trim() : "";
  if (description) donnees.description = description.slice(0, 4000);

  // ⚠️  Le rattachement n'est posé que sur une fiche dont l'identifiant a la
  //     forme attendue : un nom lisible (« FABREX ») n'est pas un identifiant, et
  //     Frappe refuserait toute la création.
  const fiche = typeof d.fiche === "string" ? d.fiche.trim() : "";
  const typeFiche = typeof d.type_fiche === "string" ? d.type_fiche.trim() : "";
  if (fiche) {
    const forme = FICHES_RELANCE[typeFiche];
    if (forme?.test(fiche)) {
      donnees.reference_doctype = typeFiche;
      donnees.reference_docname = fiche;
    } else {
      ecartes.push(`le rattachement à « ${fiche} »`);
    }
  }

  return {
    ok: true,
    donnees,
    nom: sujet.slice(0, 60),
    avertissement: ecartes.length > 0 ? `Écarté, car illisible : ${ecartes.join(", ")}.` : undefined,
  };
}

// ── Conversion d'une piste ──────────────────────────────────────────────────

export function donneesConversion(p: Proposition): Preparation {
  const d = p.defaults ?? {};
  const piste = typeof d.piste === "string" ? d.piste.trim() : "";
  if (!FICHES_RELANCE["CRM Lead"].test(piste)) {
    return { ok: false, message: "Aucune piste désignée par son identifiant : rien n'a été converti." };
  }
  const donnees: Record<string, unknown> = {};
  if (Number(d.montant) > 0) donnees.expected_deal_value = Number(d.montant);
  const echeance = typeof d.echeance === "string" ? d.echeance.trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(echeance)) donnees.expected_closure_date = echeance;
  return { ok: true, donnees, nom: piste };
}
