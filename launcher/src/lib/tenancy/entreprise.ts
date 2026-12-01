import "server-only";

import {
  callPrivilegedMethod,
  findDocName,
  listDocs,
  setDocValues,
} from "@/lib/frappe-server";
import { withTenant } from "@/lib/db/tenant";
import { modeleTvaParDefaut } from "@/lib/facturation-electronique/societe";

/**
 * Paramètres de l'entreprise — identité légale, devise, exercice comptable.
 *
 * ── Pourquoi ces réglages ne vivent pas dans PostgreSQL ─────────────────────
 *
 * La raison sociale, la devise et l'exercice ne sont pas des préférences de
 * NØDE OS : ce sont des champs d'ERPNext, dont TOUTES les écritures comptables
 * dépendent. Les recopier chez nous créerait deux vérités, et un jour un écart
 * entre la devise affichée et celle des factures émises.
 *
 * On lit et on écrit donc dans ERPNext, et l'écran ne fait que l'habiller.
 *
 * ── La seule donnée dupliquée, et pourquoi elle l'est ───────────────────────
 *
 * `tenants.name` porte le nom de l'entreprise côté NØDE OS : c'est lui qui
 * s'affiche dans la coquille, les invitations et les e-mails, y compris sur un
 * forfait Freemium où ERPNext n'est pas installé. Il ne peut donc pas
 * disparaître — mais il doit suivre le renommage, faute de quoi la file de
 * synchronisation, qui cherche la société par son nom, en RECRÉERAIT une
 * seconde. Voir `renommerEntreprise`.
 */

export interface ParametresEntreprise {
  /** `name` du document ERPNext — égal à la raison sociale. */
  nom: string;
  raisonSociale: string;
  /** Abréviation figée dans le code des comptes (« 411 - Clients - NT »). */
  abreviation: string;
  devise: string;
  pays: string;
  numeroTva: string;
  /**
   * Les trois réglages de la facturation électronique. Ce sont des champs
   * PERSONNALISÉS de `Company`, posés par `ensureInvoicingFields` : sur un site
   * où ils n'existent pas encore, ils reviennent vides et `facturationPrete`
   * vaut faux — l'écran le dit au lieu de proposer une saisie vouée à l'échec.
   */
  siren: string;
  regimeTva: string;
  natureActivite: string;
  facturationPrete: boolean;
  dateCreation: string;
  telephone: string;
  email: string;
  siteWeb: string;
  exercice: ExerciceComptable | null;
}

export interface ExerciceComptable {
  nom: string;
  debut: string;
  fin: string;
}

/** Champs modifiables depuis l'écran, hors raison sociale. */
export interface ModificationEntreprise {
  devise?: string;
  pays?: string;
  numeroTva?: string;
  siren?: string;
  regimeTva?: string;
  natureActivite?: string;
  dateCreation?: string;
  telephone?: string;
  email?: string;
  siteWeb?: string;
}

const CHAMPS_COMPANY = [
  "name",
  "company_name",
  "abbr",
  "default_currency",
  "country",
  "tax_id",
  "date_of_establishment",
  "phone_no",
  "email",
  "website",
] as const;

/** Correspondance champ d'écran → champ ERPNext. Une seule source de vérité. */
const VERS_ERPNEXT: Record<keyof ModificationEntreprise, string> = {
  devise: "default_currency",
  pays: "country",
  numeroTva: "tax_id",
  siren: "siren",
  regimeTva: "regime_tva",
  natureActivite: "nature_activite",
  dateCreation: "date_of_establishment",
  telephone: "phone_no",
  email: "email",
  siteWeb: "website",
};

function texte(valeur: unknown): string {
  return typeof valeur === "string" ? valeur : "";
}

/**
 * Paramètres de l'entreprise du tenant, ou `null` si ERPNext n'est pas installé.
 *
 * Le `null` est un cas NORMAL, pas une panne : un client Freemium n'a pas
 * d'ERPNext. L'écran doit l'expliquer, pas afficher une erreur.
 */
export async function lireEntreprise(
  nomTenant: string,
): Promise<ParametresEntreprise | null> {
  const societe = await chargerSociete(nomTenant);
  if (!societe) return null;

  return {
    nom: texte(societe.name),
    raisonSociale: texte(societe.company_name) || texte(societe.name),
    abreviation: texte(societe.abbr),
    devise: texte(societe.default_currency),
    pays: texte(societe.country),
    numeroTva: texte(societe.tax_id),
    ...(await reglagesFacturation(texte(societe.name))),
    dateCreation: texte(societe.date_of_establishment),
    telephone: texte(societe.phone_no),
    email: texte(societe.email),
    siteWeb: texte(societe.website),
    exercice: await exerciceCourant(),
  };
}

/**
 * Les champs personnalisés se lisent À PART, et leur absence n'est pas une
 * panne.
 *
 * Demander à Frappe un champ qui n'existe pas fait échouer TOUTE la requête
 * (« Field not permitted in query »). Les mettre dans `CHAMPS_COMPANY` aurait
 * donc vidé l'écran entier sur tout site dont les invariants n'ont pas encore
 * été rejoués — pour trois réglages que la plupart des clients n'ont pas
 * encore touchés.
 */
async function reglagesFacturation(nomSociete: string): Promise<{
  siren: string;
  regimeTva: string;
  natureActivite: string;
  facturationPrete: boolean;
}> {
  try {
    const lignes = await listDocs<Record<string, unknown>>(
      "Company",
      ["name", "siren", "regime_tva", "nature_activite"],
      { name: nomSociete },
      1,
    );
    const c = lignes[0] ?? {};
    return {
      siren: texte(c.siren),
      regimeTva: texte(c.regime_tva),
      natureActivite: texte(c.nature_activite),
      facturationPrete: true,
    };
  } catch {
    return { siren: "", regimeTva: "", natureActivite: "", facturationPrete: false };
  }
}

async function chargerSociete(
  nomTenant: string,
): Promise<Record<string, unknown> | null> {
  // On liste plutôt qu'on ne lit par nom : la société porte le nom du tenant à
  // sa création, mais un site n'en héberge qu'UNE. Interroger la liste évite un
  // 404 si les deux ont divergé — et si l'ERPNext n'est pas installé, la liste
  // remonte vide, ce qui est le cas normal d'un forfait Freemium.
  const societes = await listDocs<Record<string, unknown>>(
    "Company",
    CHAMPS_COMPANY,
    undefined,
    5,
  );
  if (societes.length === 0) return null;

  const exacte = societes.find((c) => c.name === nomTenant);
  if (exacte) return exacte;

  // ── Pas de correspondance : on ne DEVINE que s'il n'y a rien à deviner ─────
  //
  // Le repli sur `societes[0]` ne vaut que si le site n'héberge qu'une société —
  // ce qui est le cas d'un site dédié, et la raison d'être du repli. Dès qu'il y
  // en a plusieurs (site partagé), rendre la première revient à afficher, puis à
  // laisser RÉÉCRIRE, l'identité légale de quelqu'un d'autre. Mieux vaut un
  // écran vide qu'un écran qui montre le mauvais dossier.
  if (societes.length === 1) return societes[0];

  console.error(
    `[entreprise] ${societes.length} sociétés sur ce site et aucune nommée ` +
      `« ${nomTenant} » : rien n'est affiché plutôt qu'une société au hasard.`,
  );
  return null;
}

/**
 * Exercice comptable en cours.
 *
 * « En cours » se juge sur la date du jour, pas sur le dernier créé : une
 * entreprise qui a déjà ouvert l'exercice suivant verrait sinon s'afficher des
 * dates futures là où elle attend celles de l'année courante.
 */
async function exerciceCourant(): Promise<ExerciceComptable | null> {
  try {
    const aujourdhui = new Date().toISOString().slice(0, 10);
    const lignes = await listDocs<Record<string, unknown>>(
      "Fiscal Year",
      ["name", "year_start_date", "year_end_date"],
      {
        year_start_date: ["<=", aujourdhui],
        year_end_date: [">=", aujourdhui],
        disabled: 0,
      },
      1,
    );
    const e = lignes[0];
    if (!e) return null;
    return {
      nom: texte(e.name),
      debut: texte(e.year_start_date),
      fin: texte(e.year_end_date),
    };
  } catch {
    // L'exercice est une information d'appoint : son absence ne doit pas
    // empêcher l'affichage de l'identité de l'entreprise.
    return null;
  }
}

/** Applique les champs modifiables. Les validations restent celles d'ERPNext. */
export async function modifierEntreprise(
  nomSociete: string,
  champs: ModificationEntreprise,
): Promise<void> {
  const valeurs: Record<string, unknown> = {};
  for (const [cle, colonne] of Object.entries(VERS_ERPNEXT)) {
    const v = champs[cle as keyof ModificationEntreprise];
    if (v === undefined) continue;
    // Chaîne vide → `null` : ERPNext distingue « vide » de « non renseigné »
    // sur les champs Date, et rejette "" comme date invalide.
    valeurs[colonne] = v === "" ? null : v;
  }
  if (Object.keys(valeurs).length === 0) return;
  await setDocValues("Company", nomSociete, valeurs);
}

/**
 * Aligne la TVA par défaut des devis et des factures sur le régime choisi
 * (`modeleTvaParDefaut`). Rend le modèle devenu « par défaut », ou `null`.
 *
 * ⚠️  Un seul modèle est posé : ERPNext retire de lui-même le défaut des
 *     autres modèles de la société quand il enregistre celui-ci.
 */
export async function alignerTvaParDefaut(nomSociete: string, regime: string): Promise<string | null> {
  const lignes = await listDocs<Record<string, unknown>>(
    "Sales Taxes and Charges Template",
    ["name", "is_default"],
    { company: nomSociete, disabled: 0 },
    50,
  );
  const cible = modeleTvaParDefaut(
    regime,
    lignes.map((l) => ({ nom: texte(l.name), parDefaut: Number(l.is_default) === 1 })),
  );
  if (cible) await setDocValues("Sales Taxes and Charges Template", cible, { is_default: 1 });
  return cible;
}

/**
 * Renomme l'entreprise — dans ERPNext ET dans NØDE OS.
 *
 * ── L'ordre compte ──────────────────────────────────────────────────────────
 *
 * ERPNext d'abord, PostgreSQL ensuite. Le renommage ERPNext réécrit les liens
 * de chaque document qui désigne la société : c'est l'opération qui peut
 * échouer, et c'est donc elle qui décide. Inverser l'ordre laisserait, en cas
 * d'échec, un `tenants.name` pointant sur une société inexistante — et la file
 * de synchronisation en créerait une seconde au prochain passage.
 *
 * ── Ce que le renommage ne change PAS ───────────────────────────────────────
 *
 * L'abréviation. Elle est gravée dans le nom de chaque compte du plan comptable
 * (« 411 - Clients - NT ») et dans celui des entrepôts. La changer imposerait de
 * renommer des centaines de documents pour un gain nul : personne ne lit
 * l'abréviation, et les écritures existantes deviendraient introuvables.
 */
export async function renommerEntreprise(
  tenantId: string,
  ancienNom: string,
  nouveauNom: string,
): Promise<void> {
  await callPrivilegedMethod("frappe.client.rename_doc", {
    doctype: "Company",
    old_name: ancienNom,
    new_name: nouveauNom,
  });

  await withTenant(tenantId, async (tx) => {
    await tx.query("UPDATE tenants SET name = $1 WHERE id = $2", [
      nouveauNom,
      tenantId,
    ]);
  });
}

/** Vrai si une société de ce nom existe déjà sur le site. */
export async function societeExiste(nom: string): Promise<boolean> {
  return (await findDocName("Company", { company_name: nom })) !== null;
}
