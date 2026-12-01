import "server-only";

import { callMethodOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { avecLeCommercial } from "@/lib/crm/commercial";
import type { MetierId } from "@/config/metiers";
import { ressourcePourLeMetier } from "@/lib/metier/mots";
import { TOUTES_RESSOURCES } from "@/config/ressources";
import type { ChampErp, RessourceErp } from "@/config/erp";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Écrire un document COMME L'ÉCRAN L'ÉCRIT.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE MODULE EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * L'API d'ERPNext enregistre ce qu'on lui envoie, sans les automatismes que son
 * propre écran applique en JavaScript. Trois d'entre eux sont SILENCIEUX — le
 * document est enregistré, il est simplement faux (relevés du 31/08/2026) :
 *
 *   1. sans modèle de TVA, un devis sort à 0 % : TTC = HT ;
 *   2. le modèle seul ne suffit pas : ses lignes doivent être recopiées dans la
 *      table `taxes`, ce que seul le JavaScript du Desk fait ;
 *   3. un prix posé dans `rate` avec une remise est écrasé : le document affiche
 *      « −10 % » et facture le plein tarif. Le prix va dans `price_list_rate`.
 *
 * Nos formulaires corrigent les trois (`formulaire-view.tsx`). Un agent qui crée
 * le même document par un autre chemin les réintroduirait tous — avec, en prime,
 * une personne qui valide un devis sur la foi d'une carte.
 *
 * La règle vit donc dans le REGISTRE des écrans (`config/erp.ts`) : un champ y
 * déclare son défaut, son modèle de taxe, sa colonne de remise. Ce module lit
 * ces déclarations ; il ne les recopie pas. Un écran corrigé corrige l'agent.
 */

/** La ressource qui décrit ce type de document, s'il a un écran. */
export function ressourceDe(doctype: string): RessourceErp | undefined {
  return TOUTES_RESSOURCES.find((r) => r.doctype === doctype);
}

function champsDe(r: RessourceErp): ChampErp[] {
  return [...r.champs, ...(r.champsOptionnels ?? [])];
}

function absent(v: unknown): boolean {
  return v === undefined || v === null || v === "";
}

/** La date du jour à Paris, au format de Frappe. */
function aujourdhui(): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

export interface Preparation {
  valeurs: Record<string, unknown>;
  /** Ce que la préparation a ajouté, dit en clair — rendu au modèle. */
  notes: string[];
}

/**
 * Ce qu'un modèle — ou une cellule de tableur — écrit pour « rien ». Posé dans
 * une fiche, « N/A » devient une adresse e-mail que le commercial essaiera.
 */
const VIDES = new Set(["-", "—", "n/a", "na", "nc", "n.c.", "inconnu", "non renseigné", "aucun", "aucune", "null", "none", "?"]);

/** Le contrôle de Frappe sur un champ `Phone` : 1 à 20 caractères parmi ceux-ci. */
const TELEPHONE_FRAPPE = /^[0-9 +_\-,.*#()]{1,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Les champs dont Frappe contrôle la forme, par type de document. */
const CONTROLES: Record<string, { emails: string[]; telephones: string[] }> = {
  "CRM Lead": { emails: ["email"], telephones: ["mobile_no", "phone"] },
  "CRM Deal": { emails: ["email"], telephones: ["mobile_no", "phone"] },
  Contact: { emails: ["email_id"], telephones: ["mobile_no", "phone"] },
};

/**
 * Les règles d'une CRÉATION que Frappe ne dit qu'en la refusant.
 *
 * ── Ce que chacune évite ───────────────────────────────────────────────────
 *
 *   • une valeur « vide » en toutes lettres (« N/A », « - ») est retirée ;
 *   • un e-mail ou un téléphone que Frappe refuserait est ÉCARTÉ, et dit : une
 *     seule valeur illisible ferait échouer toute la fiche, avec un message en
 *     anglais que personne ne comprendrait ;
 *   • une piste sans prénom prend le nom de son entreprise : `first_name` est le
 *     seul champ obligatoire, et une ligne de prospection ne nomme souvent
 *     qu'une société ;
 *   • une entreprise se NOMME par `organization_name`.
 *
 * PUR : les mêmes règles servent à une fiche créée seule et aux deux mille
 * lignes d'un tableau.
 */
export function nettoyerPourCreation(doctype: string, valeurs: Record<string, unknown>): Preparation {
  const v: Record<string, unknown> = {};
  const notes: string[] = [];

  for (const [champ, valeur] of Object.entries(valeurs)) {
    if (typeof valeur === "string") {
      const t = valeur.trim();
      if (!t || VIDES.has(t.toLowerCase())) continue;
      v[champ] = t;
    } else if (valeur !== null && valeur !== undefined) {
      v[champ] = valeur;
    }
  }

  const controle = CONTROLES[doctype];
  if (controle) {
    for (const champ of controle.emails) {
      if (typeof v[champ] === "string" && !EMAIL.test(v[champ] as string)) {
        notes.push(`E-mail « ${String(v[champ])} » écarté : illisible.`);
        delete v[champ];
      }
    }
    for (const champ of controle.telephones) {
      if (v[champ] !== undefined && !TELEPHONE_FRAPPE.test(String(v[champ]))) {
        notes.push(`Téléphone « ${String(v[champ])} » écarté : illisible.`);
        delete v[champ];
      }
    }
  }

  if (doctype === "CRM Lead" && absent(v.first_name)) {
    const repli = v.lead_name ?? v.organization;
    if (!absent(repli)) v.first_name = repli;
  }
  if (doctype === "CRM Organization" && absent(v.organization_name) && !absent(v.organization)) {
    v.organization_name = v.organization;
    delete v.organization;
  }

  return { valeurs: v, notes };
}

/**
 * Complète les valeurs d'une CRÉATION avec ce que l'écran aurait posé.
 *
 * ⚠️  Ne remplace JAMAIS une valeur donnée : la préparation comble, elle ne
 *     corrige pas. Un modèle de TVA choisi par la personne — « exonéré » pour
 *     un export — doit survivre.
 *
 * `createur` : celui qui crée, s'il doit devenir le commercial de la piste ou
 * de l'affaire (`createurQuiGarde`) — `null` pour le Dirigeant, et en
 * modification. Exigé, pour qu'aucun appelant ne l'oublie.
 *
 * `metier` : le métier réglé par l'entreprise, ou `null`. L'écran d'un atelier
 * propose un article STOCKÉ (`Metier.departs`) : l'assistant qui en crée un
 * pour lui doit partir de la même valeur. Exigé, pour la même raison.
 */
export async function completerCommeLEcran(
  cible: FrappeTarget,
  doctype: string,
  valeurs: Record<string, unknown>,
  creation: boolean,
  createur: string | null,
  metier: MetierId | null,
): Promise<Preparation> {
  const duRegistre = ressourceDe(doctype);
  if (!duRegistre) return { valeurs, notes: [] };
  // L'écran tel que CETTE entreprise le voit : ses valeurs de départ comprises.
  const ressource = ressourcePourLeMetier(duRegistre, metier);

  const propre = creation ? nettoyerPourCreation(doctype, valeurs) : { valeurs: { ...valeurs }, notes: [] };
  const v: Record<string, unknown> = propre.valeurs;
  const notes: string[] = [...propre.notes];
  const champs = champsDe(ressource);

  if (creation) {
    for (const c of champs) {
      if (!absent(v[c.nom])) continue;

      if (c.defaut !== undefined) {
        v[c.nom] = c.defaut;
        continue;
      }
      // Une date obligatoire que personne n'a donnée : aujourd'hui, comme le
      // formulaire la préremplit.
      if (c.type === "date" && c.requis) {
        v[c.nom] = aujourdhui();
        continue;
      }
      if (c.defautServeur) {
        try {
          const trouves = await listDocsOnTarget<{ name: string }>(cible, c.defautServeur.doctype, {
            fields: ["name"],
            filters: c.defautServeur.filtres,
            limit: 1,
          });
          if (trouves[0]?.name) {
            v[c.nom] = trouves[0].name;
            if (c.lignesTaxe) notes.push(`TVA appliquée par défaut : ${trouves[0].name}.`);
          }
        } catch {
          // Lecture refusée ou modèle absent : le document se crée sans, et la
          // vérification qui suit le montrera (TVA à zéro).
        }
      }
    }
  }

  // ── Le commercial d'une piste ou d'une affaire (12/10/2026) ────────────────
  //
  // Comme l'écran (`lib/erp/api.ts`) : celui qui crée en devient le commercial,
  // sauf le Dirigeant. Le CRM ne montre à un Commercial que les siennes : sans
  // cela, son assistant créait une piste qu'il ne pouvait pas rouvrir, et la
  // lui annonçait par « relecture impossible avec vos droits ».
  if (creation) {
    const avec = avecLeCommercial(doctype, v, createur);
    if (avec !== v) {
      Object.assign(v, avec);
      notes.push("Vous en êtes le commercial : sans cela, vous ne la verriez pas dans votre liste.");
    }
  }

  // ── Les champs qui ne partent pas sous leur nom ────────────────────────────
  //
  // ⚠️  L'e-mail d'un interlocuteur n'est PAS un champ simple : `email_id` est
  //     recopié par Frappe depuis la table `email_ids`, et une valeur posée
  //     directement est EFFACÉE à la validation, en HTTP 200. Le formulaire le
  //     range dans la table par `serialiser` ; l'agent passe par la même
  //     fonction, en création comme en modification.
  for (const c of champs) {
    if (!c.serialiser || absent(v[c.nom])) continue;
    const valeur = v[c.nom];
    delete v[c.nom];
    Object.assign(v, c.serialiser(valeur));
  }

  // ── Les lignes du modèle de TVA ────────────────────────────────────────────
  const champTaxe = champs.find((c) => c.lignesTaxe);
  if (champTaxe && !absent(v[champTaxe.nom]) && !Array.isArray(v.taxes)) {
    try {
      const lignes = await callMethodOnTarget<unknown>(
        cible,
        "erpnext.controllers.accounts_controller.get_taxes_and_charges",
        { master_doctype: champTaxe.lien ?? "", master_name: String(v[champTaxe.nom]) },
      );
      if (Array.isArray(lignes)) v.taxes = lignes;
    } catch {
      notes.push("Le modèle de TVA n'a pas pu être lu : vérifiez le montant de TVA sur le document.");
    }
  }

  // ── Le prix d'une ligne remisée ────────────────────────────────────────────
  const lignes = ressource.lignes;
  const prix = lignes?.total?.prix;
  if (lignes && prix && prix !== "rate" && Array.isArray(v[lignes.champ])) {
    v[lignes.champ] = (v[lignes.champ] as unknown[]).map((l) => {
      if (!l || typeof l !== "object") return l;
      const ligne = { ...(l as Record<string, unknown>) };
      if (!absent(ligne.rate) && absent(ligne[prix])) {
        ligne[prix] = ligne.rate;
        delete ligne.rate;
      }
      return ligne;
    });
  }

  return { valeurs: v, notes };
}

/** L'écran d'une fiche, dans NOTRE logiciel : `/crm/pistes/<nom>`. */
export function cheminDeFiche(doctype: string, nom: string): string | undefined {
  const r = ressourceDe(doctype);
  if (!r || !nom) return undefined;
  return `/${r.base}/${r.slug}/${encodeURIComponent(nom)}`;
}

/** Le nom que la personne donne à ce type de fiche : « devis », « piste ». */
export function nomDeFiche(doctype: string): string {
  return ressourceDe(doctype)?.libelleSingulier ?? doctype;
}

/** Le libellé d'un champ tel que l'écran l'affiche, ou son nom à défaut. */
export function libelleDeChamp(doctype: string, champ: string): string {
  const r = ressourceDe(doctype);
  if (!r) return champ;
  const declare =
    champsDe(r).find((c) => c.nom === champ)?.libelle ??
    r.colonnes.find((c) => c.nom === champ)?.libelle ??
    (r.lignes?.champ === champ ? r.lignes.libelle : undefined);
  return declare ?? champ;
}

/** La valeur d'un champ à choix, dans les mots de l'écran : « Qualified » → « Qualifiée ». */
export function valeurLisible(doctype: string, champ: string, valeur: unknown): string {
  const r = ressourceDe(doctype);
  const choix = r ? champsDe(r).find((c) => c.nom === champ)?.choix : undefined;
  const trouve = choix?.find((c) => c.valeur === valeur);
  if (trouve) return trouve.libelle;
  if (Array.isArray(valeur)) return `${valeur.length} ligne${valeur.length > 1 ? "s" : ""}`;
  if (valeur !== null && typeof valeur === "object") return "(détail)";
  return String(valeur ?? "");
}

/**
 * Ce type de document est-il derrière un écran RETIRÉ à cette personne ?
 *
 * ── Pourquoi l'agent respecte un réglage qui n'est pas une sécurité ────────
 *
 * Retirer un écran ne protège aucune donnée : c'est de l'ordre dans l'outil
 * quotidien, et les rôles restent la vraie barrière. Mais un salarié à qui le
 * Dirigeant a retiré « Factures », et qui les obtiendrait en les demandant à
 * l'assistant, aurait trouvé une porte que l'interface venait de fermer. Le
 * réglage vaut donc pour l'agent comme pour les menus — même frontière de
 * cohérence, même liste, calculée par `ecransRetiresPour`.
 *
 * Un type sans écran n'est jamais « retiré » : la liste blanche du registre et
 * les droits de la personne décident seuls.
 */
export function ecranRetire(doctype: string, retires: readonly string[]): boolean {
  const ecrans = TOUTES_RESSOURCES.filter((r) => r.doctype === doctype);
  if (ecrans.length === 0 || retires.length === 0) return false;
  return ecrans.every((r) => retires.includes(`${r.base}/${r.slug}`));
}
