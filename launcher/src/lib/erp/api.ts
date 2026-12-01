"use client";

/**
 * Accès aux données ERP, depuis le navigateur, sur l'API REST de Frappe.
 *
 * ── Pourquoi le navigateur et non une route Next ────────────────────────────
 *
 * Caddy route `/api/resource/*` et `/api/method/*` vers Frappe, sur LA MÊME
 * origine que le launcher (voir Caddyfile). Le cookie `sid` part donc tout
 * seul, sans CORS ni pont d'authentification.
 *
 * L'intérêt n'est pas la simplicité : c'est que chaque requête s'exécute avec
 * l'identité RÉELLE du client. Les permissions ERPNext — rôles, sociétés,
 * restrictions par utilisateur — s'appliquent telles quelles. Un relais côté
 * serveur nous aurait obligés à ré-implémenter ces règles, c'est-à-dire à les
 * contredire tôt ou tard.
 */

import { avecLeCommercial, sansCommercial, type MaPortee } from "@/lib/crm/commercial";
import { maPortee } from "@/lib/crm/ma-portee";
import {
  argumentsDePreparation,
  copieAmendee,
  messageDAtelier,
  METHODES_DE_FABRICATION,
  ordreAEnregistrer,
  ordreIncomplet,
} from "@/lib/erp/fabrication";
import { entrepotsDesLignesVendues } from "@/lib/erp/gpao";
import { messageLienExistant, type DocumentLie } from "@/lib/erp/liens";
import { FrappeError } from "@/lib/frappe";

/** Rejoue l'erreur de Frappe en français, sans la masquer. */
async function requete<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  const reponse = await fetch(chemin, {
    credentials: "include",
    cache: "no-store",
    ...init,
    headers: { Accept: "application/json", ...init.headers },
  });

  const corps: unknown = await reponse.json().catch(() => null);

  if (!reponse.ok) {
    throw new FrappeError(messageErreur(corps, reponse.status), reponse.status, corps);
  }
  return corps as T;
}

/**
 * Traduction des refus d'ERPNext.
 *
 * ERPNext refuse en anglais et enrobe souvent son message de HTML. Affiché
 * tel quel, « Row #1: Accepted Warehouse is mandatory for stock Item » n'aide
 * pas un dirigeant de PME. On extrait le texte, puis on remplace les refus les
 * plus fréquents par leur cause réelle et l'action à faire.
 */
const TRADUCTIONS: { motif: RegExp; message: string }[] = [
  // ── L'atelier (12/10/2026) — trois refus relevés sur un vrai ERPNext ──────
  //
  // En tête, parce que les lignes générales plus bas les attraperaient avant :
  // « mandatory » donnerait « un champ obligatoire manque », qui n'aide pas à
  // trouver LEQUEL quand il est dans la gamme et qu'on enregistre la
  // nomenclature.
  // Un article sans coût sort du stock (16/10/2026, essai de la GPAO). Avant
  // la ligne générale « required », qui disait « un champ obligatoire manque ».
  {
    motif: /valuation rate for the item .* is required/i,
    message:
      "Un article n'a pas de coût unitaire là où il sort du stock : il n'y est peut-être pas. Vérifiez qu'il est bien dans l'entrepôt indiqué, ou donnez-lui un coût unitaire dans sa fiche article.",
  },
  // Une matière mesurée en fraction (0,3 m de barre) sur un article créé en
  // « Unit » (17/10/2026, essai de bout en bout). Frappe conseille de décocher
  // « Doit être un nombre entier » sur l'unité — ce qui changerait l'unité de
  // TOUS les articles de l'espace. Le bon geste est sur l'article.
  {
    motif: /cannot be a fraction|ne peut pas être une fraction/i,
    message:
      "Une ligne porte une quantité fractionnaire (0,3…) sur un article qui se compte à la pièce. Dans la fiche de cet article, choisissez une unité qui se fractionne — Meter (mètre), Kg, Litre — puis rouvrez ce document, « Modifier » puis « Enregistrer » pour qu'il reprenne la nouvelle unité, et validez.",
  },
  {
    motif: /source warehouse required for stock item|entrepôt source requis/i,
    message:
      "Une ligne de la commande porte un article stocké sans entrepôt de départ, et aucun entrepôt « Produits finis » ou « Magasins » n'a été trouvé. Créez-le dans Entrepôts, puis réessayez.",
  },
  {
    motif: /disable this routing instead/i,
    message: "Cette gamme sert à une nomenclature : désactivez-la plutôt que de la supprimer. Elle ne sera plus proposée.",
  },
  {
    motif: /workstation or workstation type is mandatory/i,
    message: "Une opération de la gamme n'a pas de poste de travail. Ouvrez la gamme, et indiquez le poste de chaque opération.",
  },
  { motif: /please set the document name/i, message: "Donnez un nom à ce document." },
  // Changement de mot de passe depuis « Mon profil ».
  { motif: /incorrect password|mot de passe incorrect/i, message: "Le mot de passe actuel est incorrect." },
  {
    motif: /invalid password|password.*(weak|strength|score)|mot de passe.*(faible|trop)/i,
    message: "Ce mot de passe est trop faible : allongez-le, mélangez lettres, chiffres et signes.",
  },
  {
    motif: /fiscal year.*not found|no fiscal year/i,
    message:
      "Aucun exercice comptable n'est ouvert pour cette date. Corrigez la date, ou faites créer l'exercice.",
  },
  {
    motif: /warehouse is mandatory/i,
    message: "Indiquez l'entrepôt sur chaque ligne : cet article est suivi en stock.",
  },
  {
    motif: /negative stock|insufficient stock/i,
    message:
      "Stock insuffisant pour cette sortie. Vérifiez les quantités disponibles dans l'entrepôt choisi.",
  },
  {
    motif: /debit.*credit.*equal|total debit.*total credit/i,
    message: "L'écriture n'est pas équilibrée : le total des débits doit égaler celui des crédits.",
  },
  {
    motif: /cannot delete|linked with|is linked/i,
    message:
      "Impossible de supprimer : ce document est utilisé ailleurs (facture, écriture ou mouvement de stock). Supprimez d'abord ce qui s'y rattache.",
  },
  {
    motif: /cannot cancel|submitted document/i,
    message:
      "Ce document est validé. Annulez-le d'abord : un document validé ne se modifie ni ne se supprime.",
  },
  // ⚠️  « does not have … access » (13/10/2026) : c'est ainsi que Frappe refuse
  //     la LECTURE d'un document à qui n'en a pas le rôle — « User x@y does not
  //     have doctype access via role permission for document BOM ». La ligne ne
  //     l'attrapait pas, et la personne lisait la phrase anglaise, son adresse
  //     comprise. Relevé en rejouant l'atelier contre un vrai ERPNext.
  {
    motif: /not permitted|insufficient permission|no permission|does not have (?:doctype )?access/i,
    message: "Votre rôle ne permet pas cette action. Demandez-la au responsable de votre espace.",
  },
  {
    motif: /mandatory|required/i,
    message: "Un champ obligatoire manque. Vérifiez les lignes et les champs marqués d'un astérisque.",
  },
];

/**
 * Texte brut d'un message de Frappe.
 *
 * Le premier jet remplaçait `&nbsp;` et `&amp;` à la main. Insuffisant : Frappe
 * échappe aussi les apostrophes, et le client lisait « L&#39;utilisateur n&#39;a
 * pas accès » — sur un refus de permission, c'est-à-dire au pire moment.
 *
 * `DOMParser` décode TOUTES les entités et retire les balises en une passe. Il
 * n'exécute aucun script : `parseFromString` construit un document inerte,
 * jamais attaché à la page.
 */
function texteBrut(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

function messageErreur(corps: unknown, statut: number): string {
  const c = corps as
    | { message?: unknown; exception?: unknown; _server_messages?: unknown }
    | null;

  let brut = "";

  if (c && typeof c._server_messages === "string") {
    try {
      const liste: unknown = JSON.parse(c._server_messages);
      if (Array.isArray(liste) && liste.length > 0) {
        const premier: unknown = JSON.parse(String(liste[0]));
        if (premier && typeof premier === "object" && "message" in premier) {
          brut = String((premier as { message: unknown }).message);
        }
      }
    } catch {
      // `_server_messages` malformé : on retombe sur les autres champs.
    }
  }
  if (!brut && c && typeof c.message === "string") brut = c.message;
  if (!brut && c && typeof c.exception === "string") brut = c.exception;

  const texte = texteBrut(brut);

  if (statut === 401) return "Votre session a expiré. Reconnectez-vous.";
  if (statut === 403 && !texte) {
    return "Votre rôle ne permet pas d'accéder à cette information.";
  }
  if (!texte) return "Le serveur n'a pas répondu correctement. Réessayez.";

  // L'atelier d'abord : ses refus nomment l'opération à finir, la fiche qui
  // occupe le poste, la matière qui manque. Les lignes générales plus bas les
  // attraperaient par un mot (« cannot cancel », « mandatory ») et rendraient
  // un conseil faux (voir `lib/erp/fabrication`).
  const atelier = messageDAtelier(texte);
  if (atelier) return atelier;

  // Avant les traductions génériques : le refus de lien nomme le document qui
  // se rattache, et c'est ce nom qui dit quoi faire (voir `lib/erp/liens`).
  const lien = messageLienExistant(texte);
  if (lien) return lien;

  for (const t of TRADUCTIONS) {
    if (t.motif.test(texte)) return t.message;
  }
  return texte;
}

// ── Jeton CSRF ──────────────────────────────────────────────────────────────
//
// Frappe refuse POST/PUT/DELETE si la session porte un `csrf_token` et que
// l'en-tête `X-Frappe-CSRF-Token` ne le reprend pas (frappe/auth.py:83).
//
// Ce jeton n'est créé que lorsque le Desk est chargé — nos clients y passent
// pour les RH et le Gantt. Une session peut donc en avoir un, ou pas, selon ce
// que le client a ouvert avant : compter sur l'un ou l'autre serait un défaut
// qui n'apparaîtrait qu'en production, chez certains seulement.
//
// Aucun endpoint whitelisté ne rend le jeton (`frappe.sessions.get_csrf_token`
// ne l'est pas). On le lit donc là où Frappe l'écrit : la page du Desk, servie
// sur la même origine, avec la session du client. Une fois par onglet.

const CLE_JETON = "nodeos_csrf";
let jetonEnMemoire: string | null = null;

async function lireJetonCsrf(force = false): Promise<string | null> {
  if (!force) {
    if (jetonEnMemoire) return jetonEnMemoire;
    const enCache = sessionStorage.getItem(CLE_JETON);
    if (enCache) {
      jetonEnMemoire = enCache;
      return enCache;
    }
  }

  try {
    const html = await fetch("/app", { credentials: "include", cache: "no-store" }).then(
      (r) => (r.ok ? r.text() : ""),
    );
    const trouve = html.match(/frappe\.csrf_token\s*=\s*["']([^"']+)["']/);
    if (trouve?.[1]) {
      jetonEnMemoire = trouve[1];
      sessionStorage.setItem(CLE_JETON, trouve[1]);
      return trouve[1];
    }
  } catch {
    // Desk injoignable : on tente l'écriture sans jeton. Si la session n'en a
    // pas, Frappe l'accepte ; sinon il refusera, et le message le dira.
  }
  return null;
}

function estErreurCsrf(erreur: unknown): boolean {
  if (!(erreur instanceof FrappeError)) return false;
  const texte = JSON.stringify(erreur.body ?? "") + erreur.message;
  return /csrf|invalid request/i.test(texte);
}

/**
 * Écriture avec reprise sur échec CSRF.
 *
 * Le jeton est lié à la session : il change à chaque reconnexion, et notre
 * cache d'onglet peut donc être périmé. Plutôt que d'imposer un rechargement
 * au client, on rejoue UNE fois avec un jeton frais.
 */
async function ecrire<T>(
  chemin: string,
  corps: unknown,
  methode: "POST" | "PUT" | "DELETE" = "POST",
): Promise<T> {
  async function tenter(jeton: string | null): Promise<T> {
    return requete<T>(chemin, {
      method: methode,
      headers: {
        "Content-Type": "application/json",
        ...(jeton ? { "X-Frappe-CSRF-Token": jeton } : {}),
      },
      // DELETE sans corps : Frappe lit la cible dans l'URL, et un corps vide
      // ferait échouer son analyse JSON.
      ...(methode === "DELETE" ? {} : { body: JSON.stringify(corps) }),
    });
  }

  try {
    return await tenter(await lireJetonCsrf());
  } catch (erreur) {
    if (!estErreurCsrf(erreur)) throw erreur;
    return tenter(await lireJetonCsrf(true));
  }
}

/**
 * Un jeton CSRF VALIDE avant le premier clic qui écrit.
 *
 * ── Mesuré le 15/09/2026 ─────────────────────────────────────────────────────
 *
 * Le premier « Ajouter la piste » d'un onglet partait avec un jeton resté dans
 * `sessionStorage` d'une session précédente : refus « Requête invalide »,
 * rechargement du Desk pour en lire un neuf — 4,15 s —, puis seconde tentative
 * réussie. La personne attendait quatre secondes sur son premier clic.
 *
 * Un POST sans effet (`frappe.ping`) éprouve le jeton pendant qu'elle lit encore
 * les propositions : périmé, il est remplacé avant qu'elle ne clique. Une seule
 * fois par page — la reprise d'`ecrire` couvre le jeton qui périmerait ensuite.
 */
let ecrituresPretes: Promise<void> | null = null;

export function preparerEcritures(): Promise<void> {
  ecrituresPretes ??= (async () => {
    const jeton = await lireJetonCsrf();
    try {
      await requete("/api/method/frappe.ping", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(jeton ? { "X-Frappe-CSRF-Token": jeton } : {}),
        },
        body: "{}",
      });
    } catch (erreur) {
      if (estErreurCsrf(erreur)) await lireJetonCsrf(true);
    }
  })().catch(() => undefined);
  return ecrituresPretes;
}

// ── Lectures ────────────────────────────────────────────────────────────────

/**
 * Frappe a-t-il refusé la requête parce qu'elle NOMME un champ que le site n'a
 * pas ?
 *
 * Vérifié sur un vrai Frappe 15 : un champ inconnu dans `fields` ou `filters`
 * rend 417, `DataError: Field not permitted in query: <champ>`. Le message
 * affiché, lui, est déjà traduit (« Votre rôle ne permet pas… ») — c'est donc
 * le corps brut de la réponse qu'on lit ici.
 *
 * Sert aux champs que NØDE OS ajoute lui-même à un doctype
 * (`config/crm-champs.ts`) : la liste se relit sans eux au lieu d'échouer.
 */
export function estChampRefuse(erreur: unknown): boolean {
  if (!(erreur instanceof FrappeError)) return false;
  let corps = "";
  try {
    corps = JSON.stringify(erreur.body ?? "");
  } catch {
    return false;
  }
  return /Field not permitted in query|Unknown column/i.test(corps);
}

export interface OptionsListe {
  champs: string[];
  /**
   * Un objet `{ champ: valeur }`, ou la forme en liste de Frappe — seule à
   * savoir filtrer sur une table ENFANT : `[["Serial and Batch Entry",
   * "batch_no", "=", lot]]` (la traçabilité, 16/10/2026).
   */
  filtres?: Record<string, unknown> | unknown[];
  /**
   * Décalage, pour parcourir une liste plus longue qu'une tranche.
   *
   * Les listes des écrans s'en servent depuis le 12/10/2026 (`lib/erp/pages.ts`) :
   * elles lisent tout, par tranches. L'export comptable aussi, qui ne peut RIEN
   * tronquer — un FEC incomplet a l'apparence d'un FEC complet.
   */
  depart?: number;
  triPar?: string;
  sens?: "asc" | "desc";
  /**
   * L'ordre, écrit en entier (« modified desc, name desc »). Il passe devant
   * `triPar` et `sens` : une lecture par tranches a besoin d'un ordre TOTAL,
   * que deux critères seulement garantissent.
   */
  ordre?: string;
  /**
   * Regroupement (`group_by` de Frappe), avec des champs agrégés
   * (« sum(debit) as debit ») : les soldes d'ouverture du FEC (21/10/2026).
   */
  groupePar?: string;
  /**
   * Des « ou » (`or_filters` de Frappe), en plus des `filtres` qui sont des
   * « et » : la recherche Ctrl+K cherche le texte dans le numéro OU le nom
   * (26/10/2026).
   */
  ouFiltres?: unknown[];
  limite?: number;
}

/** Document Frappe : `name` est toujours présent, le reste dépend des champs demandés. */
export type DocumentFrappe = { name: string } & Record<string, unknown>;

export async function listerDocuments(
  doctype: string,
  options: OptionsListe,
): Promise<DocumentFrappe[]> {
  const params = new URLSearchParams({
    // `name` est indispensable : c'est la clé de ligne du tableau et la cible
    // du clic. Un appelant qui l'oublierait casserait la liste sans erreur.
    // Sauf dans un regroupement, où `name` n'a pas de sens (une ligne par groupe).
    fields: JSON.stringify(options.groupePar ? options.champs : [...new Set(["name", ...options.champs])]),
    limit_page_length: String(options.limite ?? 100),
  });
  if (options.filtres) params.set("filters", JSON.stringify(options.filtres));
  if (options.ouFiltres) params.set("or_filters", JSON.stringify(options.ouFiltres));
  if (options.depart) params.set("limit_start", String(options.depart));
  if (options.groupePar) params.set("group_by", options.groupePar);
  if (options.ordre) {
    params.set("order_by", options.ordre);
  } else if (options.triPar) {
    params.set("order_by", `${options.triPar} ${options.sens ?? "desc"}`);
  }

  const corps = await requete<{ data?: DocumentFrappe[] }>(
    `/api/resource/${encodeURIComponent(doctype)}?${params.toString()}`,
  );
  return corps?.data ?? [];
}

export async function compter(
  doctype: string,
  filtres: Record<string, unknown> = {},
): Promise<number | null> {
  const params = new URLSearchParams({
    doctype,
    filters: JSON.stringify(filtres),
  });
  try {
    const corps = await requete<{ message?: unknown }>(
      `/api/method/frappe.client.get_count?${params.toString()}`,
    );
    return typeof corps?.message === "number" ? corps.message : null;
  } catch {
    // Un compteur indisponible ne doit pas faire tomber un tableau de bord :
    // l'écran affichera un tiret.
    return null;
  }
}

export async function lireDocument(
  doctype: string,
  nom: string,
): Promise<DocumentFrappe> {
  const corps = await requete<{ data?: DocumentFrappe }>(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nom)}`,
  );
  if (!corps?.data) {
    throw new FrappeError("Document introuvable.", 404);
  }
  return corps.data;
}

/**
 * Recherche pour un champ de liaison.
 *
 * `search_link` est l'endpoint du Desk : il respecte les permissions, les
 * champs de recherche déclarés sur le doctype et les filtres. Une requête
 * `get_list` avec un `like` sur `name` aurait raté les articles cherchés par
 * désignation, ce que tout le monde fait.
 */
export interface SuggestionLien {
  valeur: string;
  description: string | null;
}

export async function chercherLien(
  doctype: string,
  terme: string,
  filtres?: Record<string, unknown>,
): Promise<SuggestionLien[]> {
  const params = new URLSearchParams({
    doctype,
    txt: terme,
    page_length: "12",
  });
  if (filtres) params.set("filters", JSON.stringify(filtres));

  try {
    const corps = await requete<{ message?: { value: string; description?: string }[] }>(
      `/api/method/frappe.desk.search.search_link?${params.toString()}`,
    );
    return (corps?.message ?? []).map((s) => ({
      valeur: s.value,
      description: s.description ?? null,
    }));
  } catch {
    return [];
  }
}

/**
 * Droits réels de l'utilisateur sur un doctype.
 *
 * ── Pourquoi demander plutôt que déduire ────────────────────────────────────
 *
 * Les permissions ERPNext dépendent des rôles, et les rôles varient d'un client
 * à l'autre. Mesuré le 06/08/2026 sur un compte Dirigeant : suppression d'un
 * client INTERDITE, création d'un fournisseur INTERDITE. Un bouton « Supprimer »
 * affiché sans condition promettait donc une action qui échouait — et le refus
 * arrivait après le clic, une fois la confirmation donnée.
 *
 * `frappe.client.has_permission` est whitelisté et répond pour l'utilisateur
 * courant. On l'interroge avant d'afficher le geste, plutôt que d'exposer un
 * bouton qui déçoit.
 */
export async function verifierPermission(
  doctype: string,
  type: "read" | "write" | "create" | "delete" | "submit" | "cancel",
  nom = "",
): Promise<boolean> {
  const params = new URLSearchParams({ doctype, docname: nom, perm_type: type });
  try {
    const corps = await requete<{ message?: { has_permission?: boolean } }>(
      `/api/method/frappe.client.has_permission?${params.toString()}`,
    );
    return Boolean(corps?.message?.has_permission);
  } catch {
    // Permission indéterminable : on n'affiche PAS le geste. Mieux vaut un
    // bouton manquant qu'un bouton qui échoue.
    return false;
  }
}

/**
 * Lignes de taxe d'un modèle, prêtes à être posées sur un document.
 *
 * ── Pourquoi cet appel est obligatoire ──────────────────────────────────────
 *
 * Renseigner `taxes_and_charges` ne fait RIEN par l'API : c'est le JavaScript
 * du Desk d'ERPNext qui recopie les lignes du modèle dans le document, et
 * l'API REST ne l'exécute pas. Un devis créé avec le seul lien sort à 0 € de
 * TVA — le total TTC égale le total HT, sans le moindre message.
 *
 * Vérifié le 31/08/2026 : 1 620 € HT restaient 1 620 € TTC avec le modèle
 * « TVA 20 % » sélectionné ; les mêmes lignes recopiées donnent 324 € de TVA
 * et 1 944 € TTC.
 *
 * Renvoie un tableau vide si le modèle est introuvable ou l'appel refusé — le
 * document est alors créé sans TVA plutôt que pas créé du tout, et le total
 * affiché après enregistrement le montre.
 */
export async function chargerLignesTaxe(
  doctypeModele: string,
  nomModele: string,
): Promise<Record<string, unknown>[]> {
  const params = new URLSearchParams({
    master_doctype: doctypeModele,
    master_name: nomModele,
  });
  try {
    const corps = await requete<{ message?: unknown }>(
      `/api/method/erpnext.controllers.accounts_controller.get_taxes_and_charges?${params.toString()}`,
    );
    return Array.isArray(corps?.message)
      ? (corps.message as Record<string, unknown>[])
      : [];
  } catch {
    return [];
  }
}

/**
 * Préremplissage d'un devis à partir d'une affaire du CRM.
 *
 * ── Pourquoi passer par le CRM plutôt que lire l'affaire ici ────────────────
 *
 * Le rattachement exige un Client ERPNext, et une affaire n'en a pas toujours :
 * il n'est créé qu'au passage de l'affaire à un statut configuré. Le CRM sait
 * le créer à la volée à partir de l'organisation, du contact principal, de
 * l'adresse et du territoire — recopier cette logique ici la ferait diverger au
 * premier changement.
 *
 * On appelle donc la méthode du CRM, qui rend le client et les lignes.
 */
export interface PrefillDevis {
  customer: string;
  items: Record<string, unknown>[];
  crm_deal: string;
}

export async function preparerDevisDepuisAffaire(
  affaire: string,
): Promise<PrefillDevis> {
  const corps = await ecrire<{ message?: PrefillDevis }>(
    "/api/method/crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.preparer_devis_nodeos",
    { crm_deal: affaire },
  );
  const prefill = corps?.message;
  if (!prefill?.customer) {
    throw new FrappeError("Cette affaire n'a pas encore de client.", 400);
  }
  return prefill;
}

// ── Envoi par e-mail ────────────────────────────────────────────────────────

/**
 * Adresse du tiers, pour préremplir le destinataire.
 *
 * Deux sources, dans cet ordre : le champ `email_id` de la fiche — qu'ERPNext
 * recopie depuis le contact principal — puis, s'il est vide, le premier contact
 * rattaché par lien dynamique. Une fiche créée à la main n'a souvent pas de
 * contact principal désigné alors qu'elle a des contacts.
 *
 * Rend `null` plutôt que d'échouer : le champ reste saisissable.
 */
export async function adresseTiers(
  doctypeTiers: string,
  nomTiers: string,
): Promise<string | null> {
  try {
    const fiche = await requete<{ data?: { email_id?: string | null } }>(
      `/api/resource/${encodeURIComponent(doctypeTiers)}/${encodeURIComponent(nomTiers)}`,
    );
    const direct = fiche?.data?.email_id;
    if (direct) return direct;
  } catch {
    // Fiche illisible : on tente quand même les contacts.
  }

  try {
    const params = new URLSearchParams({
      filters: JSON.stringify([
        ["Dynamic Link", "link_doctype", "=", doctypeTiers],
        ["Dynamic Link", "link_name", "=", nomTiers],
      ]),
      fields: JSON.stringify(["email_id"]),
      limit_page_length: "1",
    });
    const corps = await requete<{ data?: { email_id?: string | null }[] }>(
      `/api/resource/Contact?${params.toString()}`,
    );
    return corps?.data?.[0]?.email_id ?? null;
  } catch {
    return null;
  }
}

/**
 * Envoie un document par e-mail, PDF joint.
 *
 * ── Pourquoi l'envoi passe par Frappe et non par la plateforme ──────────────
 *
 * Le message part de l'adresse DU CLIENT, pas de celle de NØDE OS. Trois
 * raisons, dans l'ordre d'importance : la réponse du destinataire doit arriver
 * chez le commercial et non chez nous ; le message doit se retrouver dans ses
 * « Envoyés » ; et un devis expédié depuis un domaine tiers finit en
 * indésirable. Frappe joint le PDF lui-même à partir du format d'impression —
 * on ne fabrique aucun PDF ici.
 *
 * ⚠️  Exige un compte d'envoi configuré sur le site (connecteur Gmail ou
 *     Outlook). Sans lui, Frappe renvoie `OutgoingEmailError` ; l'appelant doit
 *     l'expliquer, pas relayer le message technique.
 */
/**
 * Téléverse un fichier chez Frappe et rend le nom de son document `File`.
 *
 * ── Pourquoi une fonction séparée, et non `ecrire()` ────────────────────────
 *
 * ⚠️  `ecrire()` pose `Content-Type: application/json`. Sur un `FormData`, cela
 *     DÉTRUIT la frontière multipart : Frappe reçoit un corps qu'il ne sait pas
 *     découper, `frappe.request.files` est vide, et `upload_file` enregistre un
 *     `File` SANS CONTENU — en HTTP 200. Le devis part alors avec une annexe de
 *     zéro octet, et rien ne le signale.
 *
 *     Il faut laisser le navigateur poser lui-même
 *     `multipart/form-data; boundary=…` : c'est lui qui connaît la frontière.
 *
 * ── Pourquoi depuis le NAVIGATEUR et non depuis nos routes ──────────────────
 *
 * ⚠️  Caddy refuse tout en-tête `Authorization: token …` venu d'Internet. Un
 *     téléversement relayé par le serveur exigerait de faire transiter le
 *     fichier deux fois, et l'échec se lirait comme un problème de session alors
 *     qu'il viendrait du frontal. Ici la session du client suffit, et le
 *     `File` créé lui appartient — ce dont la route d'envoi se sert pour
 *     vérifier qu'il a bien téléversé ce qu'il prétend joindre.
 *
 * ── Et sans `doctype`/`docname` ─────────────────────────────────────────────
 *
 * Rattacher le fichier au devis « pour faire propre » exigerait la permission
 * ÉCRITURE sur ce devis, ferait entrer le fichier dans son `max_attachments`,
 * et laisserait l'annexe collée à la fiche même si l'envoi est annulé.
 */
export async function televerserPieceJointe(
  fichier: File,
): Promise<{ nom: string; fichier: string; taille: number }> {
  const donnees = new FormData();
  donnees.append("file", fichier, fichier.name);
  donnees.append("is_private", "1");
  donnees.append("folder", "Home/Attachments");

  async function tenter(jeton: string | null) {
    return requete<{ message?: { name: string; file_name: string; file_size: number } }>(
      "/api/method/upload_file",
      {
        method: "POST",
        headers: jeton ? { "X-Frappe-CSRF-Token": jeton } : {},
        body: donnees,
      },
    );
  }

  let corps;
  try {
    corps = await tenter(await lireJetonCsrf());
  } catch (erreur) {
    if (!estErreurCsrf(erreur)) throw erreur;
    corps = await tenter(await lireJetonCsrf(true));
  }

  const m = corps?.message;
  if (!m?.name) throw new Error("Le fichier n'a pas pu être enregistré.");
  return { nom: m.name, fichier: m.file_name, taille: Number(m.file_size) || 0 };
}

/**
 * Supprime un fichier téléversé qui n'a finalement pas été envoyé.
 *
 * ⚠️  Aucune tâche de Frappe ne ramasse ces orphelins — rien dans `hooks.py`.
 *     Un client qui envoie trente devis par semaine et retire une annexe de
 *     temps en temps accumule des fichiers fantômes sur son VPS, invisibles
 *     dans toutes les interfaces.
 *
 * Sans risque après un envoi réussi : `add_attachments` fabrique une COPIE du
 * `File`, et cette copie porte le même `content_hash` — `_delete_file_on_disk`
 * conserve donc le blob tant qu'une référence subsiste. Vérifié en direct.
 */
export async function supprimerPieceJointe(nom: string): Promise<void> {
  try {
    await ecrire(`/api/resource/File/${encodeURIComponent(nom)}`, null, "DELETE");
  } catch {
    // Le ménage ne doit jamais faire échouer le geste de l'utilisateur : au
    // pire il reste un fichier, ce que `piecesTeleverseesPar` empêche de
    // rattacher par erreur.
  }
}

/*
 * ── L'ENVOI D'E-MAIL A QUITTÉ CE FICHIER ────────────────────────────────────
 *
 * `EnvoiEmail` et `envoyerDocumentParEmail` vivaient ici et appelaient
 * `email.make` directement depuis le navigateur. Ils sont partis vers
 * `POST /api/mail/envoi`, et il ne faut pas les ramener :
 *
 *   • LA SIGNATURE. Composée côté navigateur, elle serait éditable par
 *     l'appelant : un POST forgé enverrait un message signé du bloc d'une autre
 *     boîte. Le Desk de Frappe se le permet — ses comptes n'ont aucun modèle
 *     d'accès. Les nôtres en ont un, et il ne vaut que s'il n'est pas
 *     contournable.
 *
 *   • LE DROIT D'EXPÉDIER. Il vit dans notre PostgreSQL. Le navigateur ne peut
 *     pas le consulter, et Frappe, faute de compte correspondant, retombe
 *     SILENCIEUSEMENT sur la boîte par défaut de l'entreprise : le message
 *     partirait sous une autre identité et se rangerait dans la boîte de
 *     réception de son titulaire, sans la moindre erreur.
 *
 *   • LA CONFIRMATION. Un site dont l'envoi est en sourdine répond 200 sans
 *     rien expédier. Seule la ligne d'`Email Queue`, relue après coup, distingue
 *     « parti » de « accepté puis avalé » — et il faut le compte de service pour
 *     la lire.
 *
 *   • LES PIÈCES JOINTES. `add_attachments` ne vérifie aucune permission sur les
 *     `File` qu'on lui nomme : accepter une liste venue du navigateur laisserait
 *     n'importe quel salarié se faire envoyer un bulletin de paie par e-mail.
 *
 * Ce qui reste ici du sujet : `televerserPieceJointe`, qui DOIT rester côté
 * navigateur — Caddy refuse la clé d'API venue d'Internet, et le fichier
 * transiterait deux fois par nos serveurs pour rien.
 */

// ── Écritures ───────────────────────────────────────────────────────────────

/**
 * Les données d'une création, avec le commercial d'une piste ou d'une affaire.
 *
 * ── Pourquoi ICI, et pas dans chaque écran ──────────────────────────────────
 *
 * Mesuré le 12/10/2026 : une piste créée par un Commercial sans désigner de
 * commercial lui devient aussitôt invisible — le CRM ne lui montre que les
 * siennes (`lib/crm/commercial.ts`). Le formulaire, « Suivre » un marché, les
 * cartes de l'assistant : tout ce que le navigateur crée passe par
 * `creerDocument`. Posée ici, la règle ne peut pas être oubliée par le
 * prochain écran qui créera une piste.
 *
 * Tout autre type de document, ou une piste dont le commercial est choisi,
 * repart tel quel et ne demande rien au serveur.
 *
 * ⚠️  Si le serveur ne dit pas qui est la personne, rien n'est créé. Une piste
 *     écrite « au cas où » serait, pour un Commercial, une piste perdue : elle
 *     existerait sans qu'il puisse la rouvrir, ni savoir qu'elle existe.
 */
export async function avecSonCommercial(
  doctype: string,
  donnees: Record<string, unknown>,
  lire: () => Promise<MaPortee | null> = maPortee,
): Promise<Record<string, unknown>> {
  if (!sansCommercial(doctype, donnees)) return donnees;
  const moi = await lire();
  if (!moi) {
    throw new FrappeError(
      "Vos droits sur le CRM n'ont pas pu être lus : rien n'a été créé. Réessayez dans un instant.",
      503,
    );
  }
  return avecLeCommercial(doctype, donnees, moi.createur);
}

/** Les deux entrepôts par défaut d'un atelier — ceux que le formulaire d'un ordre propose. */
export async function entrepotsParDefaut(): Promise<{ matiere: string; produits: string }> {
  const lus = await listerDocuments("Warehouse", {
    champs: ["warehouse_name"],
    filtres: { is_group: 0, warehouse_name: ["in", ["Stores", "Magasins", "Finished Goods", "Produits finis"]] },
    limite: 20,
  });
  const de = (noms: string[]) => lus.find((w) => noms.includes(String(w.warehouse_name)))?.name ?? "";
  return { matiere: de(["Stores", "Magasins"]), produits: de(["Finished Goods", "Produits finis"]) };
}

/** Le modèle de TVA de chaque document qui en porte un. */
const MODELE_DE_TVA: Record<string, string> = {
  Quotation: "Sales Taxes and Charges Template",
  "Sales Order": "Sales Taxes and Charges Template",
  "Sales Invoice": "Sales Taxes and Charges Template",
  "Purchase Order": "Purchase Taxes and Charges Template",
  "Purchase Receipt": "Purchase Taxes and Charges Template",
  "Purchase Invoice": "Purchase Taxes and Charges Template",
};

/**
 * La TVA par défaut d'un document créé par le CODE (17/10/2026).
 *
 * Le formulaire pose le modèle par défaut et recopie ses lignes (voir
 * `defautServeur` et `lignesTaxe`). Une commande fournisseur née du calcul des
 * besoins ou de la sous-traitance ne passait pas par lui : elle partait à 0 %
 * de TVA, et l'écran disait seulement « Aucune TVA sur ce document ».
 *
 * ⚠️  Seulement quand `taxes_and_charges` est ABSENT : un formulaire l'envoie
 *     toujours, vide compris — et un vide choisi (export, franchise) se
 *     respecte.
 */
export async function avecTvaParDefaut(
  doctype: string,
  donnees: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const modeles = MODELE_DE_TVA[doctype];
  if (!modeles || "taxes_and_charges" in donnees || "taxes" in donnees) return donnees;
  const [defaut] = await listerDocuments(modeles, {
    champs: ["name"],
    filtres: { is_default: 1, disabled: 0 },
    limite: 1,
  }).catch(() => [] as DocumentFrappe[]);
  if (!defaut) return donnees;
  const taxes = await chargerLignesTaxe(modeles, defaut.name);
  return taxes.length > 0 ? { ...donnees, taxes_and_charges: defaut.name, taxes } : donnees;
}

/**
 * Une commande client dont chaque ligne STOCKÉE a son entrepôt — voir
 * `entrepotsDesLignesVendues`. Aiguillé dans la création, la modification et
 * la conversion d'un devis, pour qu'aucun chemin ne l'oublie.
 */
export async function avecEntrepotsDeVente(
  doctype: string,
  donnees: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (doctype !== "Sales Order" || !Array.isArray(donnees.items)) return donnees;
  const lignes = donnees.items as Record<string, unknown>[];
  const codes = [...new Set(lignes.filter((l) => !l.warehouse && l.item_code).map((l) => String(l.item_code)))];
  if (codes.length === 0) return donnees;
  const [lus, entrepots] = await Promise.all([
    listerDocuments("Item", {
      champs: ["name", "is_stock_item", "default_bom"],
      filtres: { name: ["in", codes] },
      limite: codes.length,
    }),
    entrepotsParDefaut(),
  ]);
  const articles = new Map(
    lus.map((a) => [String(a.name), { stocke: Number(a.is_stock_item) === 1, fabrique: Boolean(a.default_bom) }]),
  );
  return { ...donnees, items: entrepotsDesLignesVendues(lignes, articles, entrepots) };
}

export async function creerDocument(
  doctype: string,
  donnees: Record<string, unknown>,
): Promise<DocumentFrappe> {
  // Un ordre de fabrication ne s'enregistre pas tel que saisi : ERPNext le
  // PRÉPARE d'abord. Aiguillé ici, comme le commercial d'une piste, pour que
  // le prochain écran qui créera un ordre ne puisse pas l'oublier.
  if (doctype === "Work Order") return creerOrdreDeFabrication(donnees);

  const corps = await ecrire<{ data?: DocumentFrappe }>(
    `/api/resource/${encodeURIComponent(doctype)}`,
    await avecSonCommercial(doctype, await avecTvaParDefaut(doctype, await avecEntrepotsDeVente(doctype, donnees))),
  );
  if (!corps?.data) throw new FrappeError("Création refusée par le serveur.", 500);
  return corps.data;
}

/**
 * Validation d'un document (brouillon → validé).
 *
 * `frappe.client.submit` prend le document ENTIER, pas son nom : Frappe rejoue
 * ses contrôles sur ce qu'on lui envoie. On relit donc le document juste avant,
 * plutôt que de renvoyer l'état affiché — qui peut dater de plusieurs minutes.
 */
export async function soumettreDocument(
  doctype: string,
  nom: string,
): Promise<void> {
  const doc = await lireDocument(doctype, nom);
  await ecrire("/api/method/frappe.client.submit", { doc });
}

export async function annulerDocument(doctype: string, nom: string): Promise<void> {
  await ecrire("/api/method/frappe.client.cancel", { doctype, name: nom });
  // ERPNext annule l'ordre et LAISSE ses fiches de travail (mesuré) : elles
  // resteraient « à faire » dans la liste de l'atelier, pour un ordre qui
  // n'existe plus. Ici, et non sur la fiche : le geste groupé d'une liste
  // passe par la même fonction.
  if (doctype === "Work Order") await retirerLesFichesOuvertes(nom, false);
}

/**
 * Convertit un document en un autre — devis → facture, par exemple.
 *
 * ── Comment ERPNext procède, et pourquoi ça compte ──────────────────────────
 *
 * Les fonctions `make_*` d'ERPNext ne CRÉENT rien : elles rendent un document
 * en mémoire, pré-rempli à partir de la source, que l'appelant doit ensuite
 * enregistrer. C'est ce qui permet à l'utilisateur de relire avant de valider —
 * et c'est aussi pourquoi on l'enregistre en DEUX temps ici.
 *
 * ⚠️  La méthode est nommée EN DUR par le registre, jamais construite depuis
 *     une saisie. Un nom de méthode venu de la requête laisserait appeler
 *     n'importe quelle fonction whitelistée de Frappe.
 *
 * ⚠️  Le document rendu porte des champs calculés (totaux, taxes, comptes). On
 *     l'enregistre TEL QUEL, sans en retirer ni en ajouter : c'est ERPNext qui
 *     a raison sur leur contenu, pas nous.
 */
export async function convertirDocument(
  methode: string,
  nomSource: string,
  complement: Record<string, unknown> = {},
): Promise<DocumentFrappe> {
  return creerDepuisMethode(methode, { source_name: nomSource }, complement);
}

/**
 * Un document fabriqué par une méthode d'ERPNext, puis enregistré.
 *
 * `get_payment_entry(dt, dn)`, `make_sales_return(source_name)`,
 * `make_sales_order(source_name)` rendent tous un brouillon EN MÉMOIRE, calculé
 * par ERPNext (montants, comptes, lignes). On y pose le complément — la date de
 * livraison qu'une commande exige, la référence d'un virement — et on
 * l'enregistre. Sans le complément, ERPNext refuserait à l'enregistrement, en
 * anglais.
 *
 * ⚠️  `methode` vient du registre ou d'une constante de ce module, jamais d'une
 *     saisie.
 */
export async function creerDepuisMethode(
  methode: string,
  args: Record<string, unknown>,
  complement: Record<string, unknown> = {},
): Promise<DocumentFrappe> {
  const corps = await ecrire<{ message?: DocumentFrappe }>(`/api/method/${methode}`, args);
  const brouillon = corps?.message;
  if (!brouillon?.doctype) {
    throw new FrappeError("Le serveur n'a pas rendu de document.", 500);
  }
  const cree = await ecrire<{ data?: DocumentFrappe }>(
    `/api/resource/${encodeURIComponent(String(brouillon.doctype))}`,
    await avecEntrepotsDeVente(String(brouillon.doctype), { ...(brouillon as Record<string, unknown>), ...complement }),
  );
  if (!cree?.data) throw new FrappeError("Enregistrement du document impossible.", 500);
  return cree.data;
}

// ── Ce qui relie les documents entre eux ────────────────────────────────────
//
// ERPNext ne porte pas le lien « facture → commande » sur l'en-tête, mais sur
// chaque LIGNE (`Sales Invoice Item.sales_order`). Retrouver les factures d'une
// commande, c'est donc lire une table enfant : Frappe le permet dès qu'on lui
// nomme le parent (`parent=`). Les noms rendus sont dédoublonnés — dix lignes
// d'une même facture ne sont qu'une facture.

/** Les documents PARENTS dont une ligne pointe la valeur donnée. */
export async function parentsParLigne(
  doctypeLigne: string,
  doctypeParent: string,
  champ: string,
  valeur: string,
): Promise<string[]> {
  const params = new URLSearchParams({
    fields: JSON.stringify(["parent"]),
    filters: JSON.stringify({ [champ]: valeur, parenttype: doctypeParent }),
    parent: doctypeParent,
    limit_page_length: "200",
  });
  const corps = await requete<{ data?: { parent: string }[] }>(
    `/api/resource/${encodeURIComponent(doctypeLigne)}?${params.toString()}`,
  );
  return [...new Set((corps?.data ?? []).map((l) => l.parent).filter(Boolean))];
}

/** Les documents nommés, dans l'ordre demandé — pour lister ce que `parentsParLigne` a trouvé. */
export async function documentsNommes(
  doctype: string,
  noms: string[],
  champs: string[],
): Promise<DocumentFrappe[]> {
  if (noms.length === 0) return [];
  return listerDocuments(doctype, {
    champs,
    filtres: { name: ["in", noms] },
    triPar: "creation",
    sens: "desc",
    limite: noms.length,
  });
}

/** Les paiements imputés sur une facture, avec le montant affecté à chacune. */
export interface PaiementImpute {
  paiement: string;
  montant: number;
  date: string | null;
  mode: string | null;
  docstatus: number;
}

export async function paiementsDe(doctype: string, nom: string): Promise<PaiementImpute[]> {
  const params = new URLSearchParams({
    fields: JSON.stringify(["parent", "allocated_amount"]),
    filters: JSON.stringify({ reference_doctype: doctype, reference_name: nom, parenttype: "Payment Entry" }),
    parent: "Payment Entry",
    limit_page_length: "100",
  });
  const corps = await requete<{ data?: { parent: string; allocated_amount: number }[] }>(
    `/api/resource/Payment%20Entry%20Reference?${params.toString()}`,
  );
  const lignes = corps?.data ?? [];
  if (lignes.length === 0) return [];
  const entetes = await listerDocuments("Payment Entry", {
    champs: ["posting_date", "mode_of_payment", "docstatus"],
    filtres: { name: ["in", [...new Set(lignes.map((l) => l.parent))]] },
    limite: 100,
  });
  const parNom = new Map(entetes.map((e) => [e.name, e]));
  return lignes
    .map((l) => {
      const e = parNom.get(l.parent);
      return {
        paiement: l.parent,
        montant: Number(l.allocated_amount) || 0,
        date: typeof e?.posting_date === "string" ? e.posting_date : null,
        mode: typeof e?.mode_of_payment === "string" ? e.mode_of_payment : null,
        docstatus: typeof e?.docstatus === "number" ? e.docstatus : 0,
      };
    })
    .filter((p) => p.docstatus !== 2);
}

/**
 * Enregistre un paiement sur une facture, ET LE VALIDE.
 *
 * ── Pourquoi valider ici, alors que le kit ne valide jamais de lui-même ─────
 *
 * « Encaisser » n'est pas une saisie à relire : c'est le constat d'un argent
 * reçu, avec sa date et sa référence. Pennylane, Axonaut ou Tiime le font d'un
 * clic, et un paiement laissé en brouillon ne solde rien — la facture resterait
 * « À encaisser » et la relance partirait quand même. Le montant, la date et
 * la référence sont demandés avant ; ERPNext calcule le reste (comptes,
 * lettrage, écart) par `get_payment_entry`.
 *
 * Si la validation échoue, le brouillon reste et son nom est rendu : rien n'est
 * perdu, et la fiche du paiement dit ce qui bloque.
 */
export async function encaisser(
  doctype: "Sales Invoice" | "Purchase Invoice",
  nom: string,
  valeurs: { montant: number; date: string; mode?: string; reference?: string; dateReference?: string },
): Promise<{ paiement: string; valide: boolean; motif?: string }> {
  const complement: Record<string, unknown> = {
    posting_date: valeurs.date,
    paid_amount: valeurs.montant,
    received_amount: valeurs.montant,
  };
  if (valeurs.mode) complement.mode_of_payment = valeurs.mode;
  if (valeurs.reference) complement.reference_no = valeurs.reference;
  if (valeurs.dateReference) complement.reference_date = valeurs.dateReference;

  const brouillon = await creerDepuisMethode(
    "erpnext.accounts.doctype.payment_entry.payment_entry.get_payment_entry",
    { dt: doctype, dn: nom, party_amount: valeurs.montant },
    complement,
  );
  try {
    await soumettreDocument("Payment Entry", brouillon.name);
    return { paiement: brouillon.name, valide: true };
  } catch (err) {
    return {
      paiement: brouillon.name,
      valide: false,
      motif: err instanceof Error ? err.message : "validation refusée",
    };
  }
}

/** Les quantités d'un article, entrepôt par entrepôt. */
export interface StockEntrepot {
  entrepot: string;
  disponible: number;
  reservee: number;
  valeur: number;
}

export async function stockDe(article: string): Promise<StockEntrepot[]> {
  const bins = await listerDocuments("Bin", {
    champs: ["warehouse", "actual_qty", "reserved_qty", "valuation_rate"],
    filtres: { item_code: article },
    limite: 100,
  });
  return bins
    .map((b) => ({
      entrepot: String(b.warehouse ?? ""),
      disponible: Number(b.actual_qty) || 0,
      reservee: Number(b.reserved_qty) || 0,
      valeur: (Number(b.actual_qty) || 0) * (Number(b.valuation_rate) || 0),
    }))
    .filter((b) => b.entrepot);
}

/** Les prix d'un article, par liste de prix. */
export async function prixDe(article: string): Promise<{ liste: string; prix: number; vente: boolean }[]> {
  const prix = await listerDocuments("Item Price", {
    champs: ["price_list", "price_list_rate", "selling"],
    filtres: { item_code: article },
    limite: 50,
  });
  return prix.map((p) => ({
    liste: String(p.price_list ?? ""),
    prix: Number(p.price_list_rate) || 0,
    vente: Boolean(p.selling),
  }));
}

/**
 * Appel d'une méthode whitelistée de Frappe, avec la session de la personne.
 *
 * ⚠️  `methode` vient TOUJOURS d'une constante de ce module ou du registre,
 *     jamais d'une saisie ni d'une réponse de modèle : une méthode nommée par la
 *     requête laisserait appeler n'importe quelle fonction exposée de Frappe.
 */
async function appelerMethode<T>(methode: string, args: Record<string, unknown>): Promise<T> {
  const corps = await ecrire<{ message?: T }>(`/api/method/${methode}`, args);
  return corps?.message as T;
}

/**
 * Un PDF fabriqué par Frappe à partir d'une page HTML — le même moteur
 * (wkhtmltopdf) que les devis et factures. Sert aux documents CRÉÉS depuis un
 * modèle (fiche suiveuse, PV de contrôle… — `lib/erp/documents.ts`).
 *
 * ⚠️  `report_to_pdf` écrit un journal d'accès et VALIDE la transaction
 *     (mesuré le 16/10/2026) : sans conséquence ici, une requête du navigateur
 *     est validée de toute façon — mais jamais dans un essai « annulé ».
 *
 * ⚠️  Frappe bloque toute ressource extérieure (mandataire `0.0.0.0:0`) : la
 *     page doit porter son style en ligne, sans image venue d'ailleurs.
 */
export async function pdfDepuisHtml(html: string, orientation: "Portrait" | "Landscape" = "Portrait"): Promise<Blob> {
  const corps = new URLSearchParams({ html, orientation });
  const tenter = async (jeton: string | null) =>
    fetch("/api/method/frappe.utils.print_format.report_to_pdf", {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...(jeton ? { "X-Frappe-CSRF-Token": jeton } : {}) },
      body: corps.toString(),
    });
  let reponse = await tenter(await lireJetonCsrf());
  if (reponse.status === 400 || reponse.status === 403) reponse = await tenter(await lireJetonCsrf(true));
  if (!reponse.ok || !(reponse.headers.get("content-type") ?? "").includes("pdf")) {
    const corpsErreur: unknown = await reponse.json().catch(() => null);
    throw new FrappeError(messageErreur(corpsErreur, reponse.status) || "Le PDF n'a pas pu être fabriqué.", reponse.status);
  }
  return reponse.blob();
}

/**
 * L'adresse de la personne connectée, telle que Frappe la connaît.
 *
 * ⚠️  Lue chez Frappe, pas dans le cookie `user_id` : celui-ci se lit et
 *     s'écrit depuis la page. Sert à remplir un champ « fait par » qu'ERPNext
 *     exige et ne remplit PAS par l'API — le contrôle qualité (16/10/2026 :
 *     « Could not find Inspected By: user », sa valeur par défaut prise au
 *     pied de la lettre).
 */
export async function utilisateurConnecte(): Promise<string> {
  const corps = await requete<{ message?: unknown }>("/api/method/frappe.auth.get_logged_user");
  return typeof corps?.message === "string" ? corps.message : "";
}

// ── CRM : les gestes qui relient les fiches entre elles ─────────────────────
//
// Frappe CRM expose ces méthodes pour son application Vue. On les appelle telles
// quelles : elles portent les règles (permissions, contact existant retrouvé par
// son e-mail, entreprise créée si absente) qu'il ne faut pas réécrire ici.

/**
 * Convertit une piste en affaire.
 *
 * Frappe crée l'interlocuteur (ou retrouve celui qui porte le même e-mail),
 * l'entreprise si son nom n'est pas déjà dans le carnet, puis l'affaire, et
 * marque la piste convertie. `affaire` porte ce que l'on sait déjà de la vente
 * — montant attendu, échéance.
 */
export async function convertirPisteEnAffaire(
  piste: string,
  affaire: Record<string, unknown> = {},
): Promise<string> {
  const nom = await appelerMethode<string>(
    "crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal",
    { lead: piste, deal: affaire },
  );
  if (typeof nom !== "string" || !nom) {
    throw new FrappeError("La conversion n'a pas rendu d'affaire.", 500);
  }
  return nom;
}

export async function ajouterInterlocuteur(affaire: string, contact: string): Promise<void> {
  await appelerMethode("crm.fcrm.doctype.crm_deal.crm_deal.add_contact", { deal: affaire, contact });
}

export async function retirerInterlocuteur(affaire: string, contact: string): Promise<void> {
  await appelerMethode("crm.fcrm.doctype.crm_deal.crm_deal.remove_contact", { deal: affaire, contact });
}

export async function definirInterlocuteurPrincipal(affaire: string, contact: string): Promise<void> {
  await appelerMethode("crm.fcrm.doctype.crm_deal.crm_deal.set_primary_contact", { deal: affaire, contact });
}

export interface DevisLie {
  name: string;
  status: string;
  transaction_date: string | null;
  valid_till: string | null;
  grand_total: number;
}

/** Les devis rattachés à une affaire (champ `Quotation.crm_deal`). */
export async function devisDeLAffaire(affaire: string): Promise<DevisLie[]> {
  const liste = await appelerMethode<DevisLie[]>(
    "crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.devis_de_l_affaire",
    { crm_deal: affaire },
  );
  return Array.isArray(liste) ? liste : [];
}

/** Les affaires où un interlocuteur figure. */
export async function affairesDuContact(contact: string): Promise<DocumentFrappe[]> {
  const liste = await appelerMethode<DocumentFrappe[]>("crm.api.contact.get_linked_deals", { contact });
  return Array.isArray(liste) ? liste : [];
}

/**
 * Modification d'un document.
 *
 * N'accepte QUE les champs que l'écran expose : un `PUT` remplace les valeurs
 * fournies et laisse les autres intactes. Renvoyer le document entier
 * réécrirait des champs calculés par ERPNext avec la copie qu'on affichait,
 * potentiellement périmée.
 *
 * ⚠️  Une table enfant fait exception : envoyer `items` REMPLACE toutes les
 *     lignes. C'est voulu — l'écran affiche l'ensemble des lignes — mais cela
 *     interdit une modification partielle.
 */
export async function mettreAJourDocument(
  doctype: string,
  nom: string,
  donnees: Record<string, unknown>,
): Promise<DocumentFrappe> {
  const corps = await ecrire<{ data?: DocumentFrappe }>(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nom)}`,
    await avecEntrepotsDeVente(doctype, donnees),
    "PUT",
  );
  if (!corps?.data) throw new FrappeError("Modification refusée par le serveur.", 500);
  return corps.data;
}

/**
 * Suppression définitive.
 *
 * Frappe refuse de son propre chef si le document est référencé ailleurs, ou
 * s'il est validé sans avoir été annulé. On ne double PAS ces contrôles côté
 * écran : eux seuls connaissent l'ensemble des liens, et les recopier revient
 * à laisser les deux versions diverger.
 */
export async function supprimerDocument(doctype: string, nom: string): Promise<void> {
  await ecrire(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nom)}`,
    null,
    "DELETE",
  );
}

/**
 * Ce qui est rattaché à une fiche du CRM : notes, relances, appels, affaires.
 *
 * `crm.api.doc.get_linked_docs_of_document` est la fonction de Frappe CRM, bâtie
 * sur les MÊMES contrôles que la suppression (`frappe.model.delete_doc`) : ce
 * qu'elle rend est exactement ce qui ferait refuser la suppression.
 */
export async function documentsLies(doctype: string, nom: string): Promise<DocumentLie[]> {
  const params = new URLSearchParams({ doctype, docname: nom });
  const corps = await requete<{ message?: unknown }>(
    `/api/method/crm.api.doc.get_linked_docs_of_document?${params.toString()}`,
  );
  const liste = Array.isArray(corps?.message) ? corps.message : [];
  return liste.flatMap((element): DocumentLie[] => {
    const d = element as { reference_doctype?: unknown; reference_docname?: unknown; title?: unknown };
    if (typeof d.reference_doctype !== "string" || typeof d.reference_docname !== "string") return [];
    return [
      {
        doctype: d.reference_doctype,
        nom: d.reference_docname,
        titre: typeof d.title === "string" && d.title ? d.title : d.reference_docname,
      },
    ];
  });
}

/**
 * Supprime des documents rattachés — à appeler AVANT la fiche qu'ils bloquent.
 *
 * `remove_linked_doc_reference` retire le lien puis supprime chaque document,
 * avec les droits de la personne : Frappe vérifie l'écriture, puis la
 * suppression. Un document qu'elle n'a pas le droit d'effacer reste, et la
 * suppression de la fiche le dira en le nommant.
 */
export async function supprimerRattaches(documents: readonly DocumentLie[]): Promise<void> {
  if (documents.length === 0) return;
  await ecrire("/api/method/crm.api.doc.remove_linked_doc_reference", {
    items: documents.map((d) => ({ doctype: d.doctype, docname: d.nom })),
    delete: true,
  });
}

// ── RH et Projets (16/09/2026) ───────────────────────────────────────────────

/** Les lignes d'une table enfant, en travers de leurs parents validés ou non. */
export async function lignesEnfants(
  doctypeLigne: string,
  doctypeParent: string,
  filtres: Record<string, unknown>,
  champs: string[],
  limite = 200,
): Promise<DocumentFrappe[]> {
  const params = new URLSearchParams({
    fields: JSON.stringify([...new Set(["name", "parent", ...champs])]),
    filters: JSON.stringify(filtres),
    parent: doctypeParent,
    limit_page_length: String(limite),
    order_by: "creation desc",
  });
  const corps = await requete<{ data?: DocumentFrappe[] }>(
    `/api/resource/${encodeURIComponent(doctypeLigne)}?${params.toString()}`,
  );
  return corps?.data ?? [];
}

/**
 * Le solde de congés d'un salarié à une date — ce que HRMS rend lui-même
 * (`get_leave_details`) : attribués, pris, en attente, restants, par type.
 */
export async function soldeConges(employe: string, date: string): Promise<unknown> {
  const params = new URLSearchParams({ employee: employe, date });
  const corps = await requete<{ message?: unknown }>(
    `/api/method/hrms.hr.doctype.leave_application.leave_application.get_leave_details?${params.toString()}`,
  );
  return corps?.message ?? null;
}

/**
 * Statue sur une demande de congé, puis la valide.
 *
 * ⚠️  Vérifié par bench : HRMS ne valide qu'une demande « Approved » ou
 *     « Rejected » — jamais « Open ». Deux écritures, dans cet ordre.
 */
export async function statuerConge(nom: string, statut: "Approved" | "Rejected"): Promise<void> {
  await mettreAJourDocument("Leave Application", nom, { status: statut });
  await soumettreDocument("Leave Application", nom);
}

/**
 * Statue sur une note de frais, puis la valide.
 *
 * ⚠️  Vérifié par bench : sans montant SANCTIONNÉ sur chaque ligne, le total
 *     accordé vaut 0 et rien ne se rembourse — le Desk le copie côté
 *     navigateur, l'API non. On l'envoie donc avec l'approbation.
 */
export async function statuerNoteDeFrais(
  nom: string,
  statut: "Approved" | "Rejected",
  lignes: Record<string, unknown>[],
): Promise<void> {
  await mettreAJourDocument("Expense Claim", nom, { approval_status: statut, expenses: lignes });
  await soumettreDocument("Expense Claim", nom);
}

/**
 * Rembourse une note de frais validée : l'écriture bancaire que HRMS prépare
 * (`make_bank_entry`), enregistrée puis validée. Le compte bancaire est celui
 * par défaut de la société.
 */
export async function rembourserNoteDeFrais(nom: string): Promise<DocumentFrappe> {
  // ⚠️  Vérifié par bench : l'écriture rendue n'a ni date ni référence, et une
  //     écriture bancaire exige les deux (« posting_date » obligatoire,
  //     « Reference No & Reference Date is required for Bank Entry »).
  const jour = new Date().toISOString().slice(0, 10);
  const ecriture = await creerDepuisMethode(
    "hrms.hr.doctype.expense_claim.expense_claim.make_bank_entry",
    { dt: "Expense Claim", dn: nom },
    { posting_date: jour, cheque_no: `Remboursement ${nom}`, cheque_date: jour },
  );
  await soumettreDocument("Journal Entry", ecriture.name);
  return ecriture;
}

/**
 * Change le mot de passe de la personne connectée — depuis le NAVIGATEUR, avec
 * sa session, jamais par le launcher ni le compte de service : le mot de passe
 * ne transite que vers Frappe, qui vérifie l'ancien avant d'écrire le nouveau.
 *
 * `logout_all_sessions` ferme les autres appareils ; la session courante est
 * rouverte par Frappe dans la même réponse (nouveau `sid`).
 */
export async function changerMotDePasse(
  ancien: string,
  nouveau: string,
  deconnecterLesAutres = false,
): Promise<void> {
  await ecrire("/api/method/frappe.core.doctype.user.user.update_password", {
    old_password: ancien,
    new_password: nouveau,
    logout_all_sessions: deconnecterLesAutres ? 1 : 0,
  });
}

// ── L'atelier : lancer et suivre une fabrication (13/10/2026) ────────────────
//
// Les règles — ce qu'on envoie, ce qu'on peut déclarer, ce qu'un refus veut
// dire — sont dans `lib/erp/fabrication.ts`, pures et essayées. Ici, les seuls
// allers-retours.

/**
 * Crée un ordre de fabrication PRÉPARÉ par ERPNext.
 *
 * ── Trois allers-retours, et pourquoi aucun n'est de trop ──────────────────
 *
 *   1. lire la nomenclature : `make_work_order` appelé sans société rend une
 *      société VIDE, et l'enregistrement échoue sur l'entrepôt ;
 *   2. `make_work_order` : lui seul pose les opérations de la gamme — un ordre
 *      enregistré tel quel n'en a aucune, donc aucune fiche de travail ;
 *   3. enregistrer le brouillon rendu, complété (`ordreAEnregistrer`).
 */
async function creerOrdreDeFabrication(saisie: Record<string, unknown>): Promise<DocumentFrappe> {
  const manque = ordreIncomplet(saisie);
  if (manque) throw new FrappeError(manque, 400);

  const nomenclature = await lireDocument("BOM", String(saisie.bom_no));
  const brouillon = await appelerMethode<Record<string, unknown> | null>(
    METHODES_DE_FABRICATION.preparer,
    argumentsDePreparation(saisie, String(nomenclature.company ?? "")),
  );
  if (!brouillon || brouillon.doctype !== "Work Order") {
    throw new FrappeError("Le serveur n'a pas préparé l'ordre de fabrication.", 500);
  }
  const cree = await ecrire<{ data?: DocumentFrappe }>(
    "/api/resource/Work%20Order",
    ordreAEnregistrer(brouillon, saisie),
  );
  if (!cree?.data) throw new FrappeError("Enregistrement de l'ordre impossible.", 500);
  return cree.data;
}

/**
 * Retire les fiches de travail encore en brouillon d'un ordre annulé ou clos.
 *
 * `seulementSansTemps` : à la clôture, une fiche déjà pointée porte du temps
 * réellement passé — elle reste. À l'annulation, l'ordre entier disparaît, et
 * ses fiches avec lui.
 *
 * ⚠️  Au mieux : l'ordre EST annulé ou clos quand on arrive ici. Une fiche qui
 *     ne se supprime pas ne doit pas faire croire que le geste a échoué.
 */
async function retirerLesFichesOuvertes(ordre: string, seulementSansTemps: boolean): Promise<void> {
  try {
    const fiches = await listerDocuments("Job Card", {
      champs: ["total_time_in_mins"],
      filtres: { work_order: ordre, docstatus: 0 },
      limite: 200,
    });
    for (const fiche of fiches) {
      if (seulementSansTemps && (Number(fiche.total_time_in_mins) || 0) > 0) continue;
      await supprimerDocument("Job Card", fiche.name).catch(() => undefined);
    }
  } catch {
    // Liste illisible (droits) : rien à nettoyer qu'on puisse voir.
  }
}

/** Les fiches de travail d'un ordre, dans l'ordre de sa gamme — annulées exclues. */
export async function fichesDeLOrdre(ordre: string): Promise<DocumentFrappe[]> {
  return listerDocuments("Job Card", {
    champs: [
      "operation",
      "workstation",
      "status",
      "for_quantity",
      "total_completed_qty",
      "process_loss_qty",
      "total_time_in_mins",
      "docstatus",
    ],
    filtres: { work_order: ordre, docstatus: ["<", 2] },
    ordre: "sequence_id asc, creation asc",
    limite: 100,
  });
}

/** Les déclarations de production d'un ordre : ses entrées en stock, annulées exclues. */
export async function declarationsDeLOrdre(ordre: string): Promise<DocumentFrappe[]> {
  return listerDocuments("Stock Entry", {
    champs: ["posting_date", "fg_completed_qty", "process_loss_qty", "docstatus"],
    filtres: { work_order: ordre, purpose: "Manufacture", docstatus: ["<", 2] },
    triPar: "creation",
    sens: "desc",
    limite: 50,
  });
}

/**
 * Déclare des pièces produites : la matière sort du stock, les pièces y
 * entrent, et le coût des opérations pointées entre dans leur valeur.
 *
 * ── Pourquoi valider ici, et pourquoi nettoyer ─────────────────────────────
 *
 * Comme un encaissement, c'est un constat : un mouvement laissé en brouillon
 * ne sort ni n'entre rien. Et un brouillon RESTÉ après un refus (la matière
 * manque, le plus souvent) compte dans ce qu'ERPNext croit déjà déclaré — il
 * est donc retiré, pour que la tentative suivante parte de zéro.
 */
export async function declarerProduction(ordre: string, quantite: number): Promise<{ mouvement: string }> {
  const brouillon = await creerDepuisMethode(METHODES_DE_FABRICATION.declarer, {
    work_order_id: ordre,
    purpose: "Manufacture",
    qty: quantite,
  });
  try {
    await soumettreDocument("Stock Entry", brouillon.name);
  } catch (erreur) {
    await supprimerDocument("Stock Entry", brouillon.name).catch(() => undefined);
    throw erreur;
  }
  return { mouvement: brouillon.name };
}

/**
 * Clôt un ordre qui n'ira pas plus loin : ce qui est fait reste, le reste est
 * abandonné. Sans retour — ERPNext ne rouvre pas un ordre clos.
 */
export async function cloreOrdre(ordre: string): Promise<void> {
  await appelerMethode(METHODES_DE_FABRICATION.clore, { work_order: ordre, status: "Closed" });
  await retirerLesFichesOuvertes(ordre, true);
}

/**
 * Met un ordre en PAUSE : plus rien ne s'y pointe, il sort du planning et de
 * la charge — une panne, une pièce bloquée chez le client, une urgence qui
 * passe devant. Contrairement à la clôture, il se REPREND (mesuré le
 * 17/10/2026 : « Stopped » puis « In Process », fiches intactes).
 */
export async function mettreEnPause(ordre: string): Promise<void> {
  await appelerMethode(METHODES_DE_FABRICATION.pause, { work_order: ordre, status: "Stopped" });
}

export async function reprendreOrdre(ordre: string): Promise<void> {
  await appelerMethode(METHODES_DE_FABRICATION.pause, { work_order: ordre, status: "Resumed" });
}

/**
 * Ajoute un temps à une fiche de travail.
 *
 * ⚠️  Les lignes déjà là repartent AVEC leur nom : un `PUT` remplace la table,
 *     et Frappe met à jour celles qu'il reconnaît. Relues juste avant, pour ne
 *     pas écraser le temps qu'un collègue vient de pointer sur la même fiche.
 */
export async function pointerSurLaFiche(
  fiche: string,
  ligne: { from_time: string; to_time: string; completed_qty: number },
): Promise<void> {
  const doc = await lireDocument("Job Card", fiche);
  const deja = Array.isArray(doc.time_logs) ? (doc.time_logs as Record<string, unknown>[]) : [];
  await mettreAJourDocument("Job Card", fiche, { time_logs: [...deja, ligne] });
}

/** Retire un temps pointé par erreur — sur une fiche encore ouverte. */
export async function retirerPointage(fiche: string, ligne: string): Promise<void> {
  const doc = await lireDocument("Job Card", fiche);
  const deja = Array.isArray(doc.time_logs) ? (doc.time_logs as Record<string, unknown>[]) : [];
  await mettreAJourDocument("Job Card", fiche, { time_logs: deja.filter((l) => l.name !== ligne) });
}

/**
 * Rouvre une fiche de travail terminée : l'annule, et crée celle qui la
 * remplace, temps repris. Rend le nom de la nouvelle.
 *
 * ⚠️  Les DEUX, toujours. Une fiche annulée sans remplaçante laisse son
 *     opération sans fiche : la suivante est refusée, et l'ordre ne se déclare
 *     plus (mesuré). Si la création échoue après l'annulation, la fiche
 *     annulée propose de la recréer (`recreerLaFiche`).
 */
export async function rouvrirLaFiche(fiche: string): Promise<string> {
  const doc = await lireDocument("Job Card", fiche);
  await annulerDocument("Job Card", fiche);
  return (await creerDocument("Job Card", copieAmendee(doc))).name;
}

/** Recrée la fiche qui remplace une fiche ANNULÉE restée sans suite. */
export async function recreerLaFiche(fiche: string): Promise<string> {
  const doc = await lireDocument("Job Card", fiche);
  return (await creerDocument("Job Card", copieAmendee(doc))).name;
}

/**
 * La fiche vivante — ni annulée, ni celle-ci — de la même opération du même
 * ordre, s'il y en a une : une fiche annulée ne se recrée pas deux fois.
 */
export async function ficheQuiRemplace(fiche: DocumentFrappe): Promise<string | null> {
  if (!fiche.work_order || !fiche.operation_id) return null;
  const autres = await listerDocuments("Job Card", {
    champs: ["docstatus"],
    filtres: {
      work_order: fiche.work_order,
      operation_id: fiche.operation_id,
      docstatus: ["<", 2],
      name: ["!=", fiche.name],
    },
    limite: 1,
  });
  return autres[0]?.name ?? null;
}

/** Ce qui est en stock, par « article · entrepôt » — pour dire ce qui manque à un ordre. */
export async function stockDesArticles(articles: readonly string[]): Promise<{ article: string; entrepot: string; quantite: number }[]> {
  if (articles.length === 0) return [];
  const bins = await listerDocuments("Bin", {
    champs: ["item_code", "warehouse", "actual_qty"],
    filtres: { item_code: ["in", [...new Set(articles)]] },
    limite: 500,
  });
  return bins.map((b) => ({
    article: String(b.item_code ?? ""),
    entrepot: String(b.warehouse ?? ""),
    quantite: Number(b.actual_qty) || 0,
  }));
}

export { FrappeError };
