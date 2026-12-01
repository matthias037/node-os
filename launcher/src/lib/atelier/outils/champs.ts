import "server-only";

import { callMethodOnTarget, FrappeWriteError } from "@/lib/frappe-sync/frappe-writer";
import {
  enregistrerOutil,
  peutLire,
  refusDeLecture,
  porteeEcriture,
  OutilRefuseError,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { ecranRetire, ressourceDe } from "@/lib/atelier/comme-l-ecran";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * « Quels champs existent sur ce type de document ? »
 *
 * ── L'outil qui rend tous les autres utilisables ──────────────────────────
 *
 * ⚠️  Vérifié sur les deux modèles disponibles : à la question « quelles factures
 *     sont impayées ? », les deux inventent les noms — `facture_vente`,
 *     `numéro_facture`, `montant_ttc`, `statut_paiement`. Frappe attend
 *     `Sales Invoice`, `name`, `outstanding_amount`, `status`. Aucun de ces
 *     appels ne rend quoi que ce soit.
 *
 *     Ce n'est pas un défaut du modèle : les noms de champs d'ERPNext ne se
 *     devinent pas, ils se lisent. Sans cet outil, chaque consigne brûlait un
 *     tour facturé en devinettes, puis un deuxième pour corriger — et
 *     l'utilisateur voyait un agent qui « n'y arrive pas ».
 *
 * ── Pourquoi une sélection, et pas les 119 champs ─────────────────────────
 *
 * Une facture de vente porte 119 champs simples. Les rendre tous coûterait plus
 * de contexte que la réponse elle-même, et noierait les quatre qui comptent.
 * On garde ceux qu'ERPNext lui-même juge dignes d'une liste ou d'un filtre —
 * `in_list_view`, `in_standard_filter`, `reqd`, `bold` — plus les champs de
 * montant et de date, qui sont presque toujours la question posée.
 */

export interface ChampFrappe {
  fieldname: string;
  label?: string;
  fieldtype: string;
  reqd?: number;
  bold?: number;
  in_list_view?: number;
  in_standard_filter?: number;
  options?: string;
}

const TYPES_UTILES = new Set([
  "Data", "Link", "Select", "Date", "Datetime", "Currency", "Float", "Int",
  "Check", "Percent", "Small Text", "Text", "Text Editor",
]);

/** Ce que rend le bureau Frappe : le type demandé, puis ses tables de lignes. */
interface LotDeStructures {
  docs?: { name?: string; fields?: ChampFrappe[] }[];
}

/**
 * La structure du type demandé, tirée du lot rendu par Frappe.
 *
 * Le lot porte aussi les tables de lignes (les articles d'un devis, ses
 * taxes) : on prend celle qui PORTE LE NOM demandé, pas la première venue.
 */
export function structureDuLot(lot: unknown, doctype: string): { fields?: ChampFrappe[] } | null {
  const docs = (lot as LotDeStructures | null)?.docs;
  if (!Array.isArray(docs)) return null;
  return docs.find((d) => d?.name === doctype) ?? null;
}

/** Un champ mérite d'être cité s'il est mis en avant, obligatoire, ou chiffré. */
function retenu(c: ChampFrappe): boolean {
  if (!TYPES_UTILES.has(c.fieldtype)) return false;
  if (c.in_list_view || c.in_standard_filter || c.reqd || c.bold) return true;
  // ⚠️  Les champs que NØDE OS ajoute (`nodeos_…`, `config/crm-champs.ts`) ne
  //     sont ni en liste ni en filtre chez Frappe, et n'étaient donc jamais cités.
  //     Relevé le 14/10/2026 : « les entreprises à Bayeux » — la ville d'une
  //     piste est `nodeos_ville`, et le modèle, qui ne le voyait pas, l'a cherchée
  //     chez les entreprises et les adresses, où elle n'est pas.
  if (c.fieldname.startsWith("nodeos_")) return true;
  return c.fieldtype === "Currency" || c.fieldtype === "Date" || c.fieldtype === "Datetime";
}

/** Un champ, tel qu'il est décrit au modèle. */
export interface ChampDecrit {
  champ: string;
  libelle: string;
  nature: string;
  pointe_vers?: string;
  valeurs?: string[];
  obligatoire?: true;
}

/** Les champs que porte tout document, sans figurer dans sa structure. */
const CHAMPS_DE_TOUT_DOCUMENT = ["name", "owner", "creation", "modified", "modified_by", "docstatus", "idx"];

/** Ce qui met en page un formulaire sans rien porter : ni lisible, ni filtrable. */
const MISE_EN_PAGE = new Set(["Section Break", "Column Break", "Tab Break", "HTML", "Button", "Heading", "Fold"]);

export interface Structure {
  /** TOUS les noms de champs du type — pour savoir si un nom demandé existe. */
  tous: Set<string>;
  /** Ceux qui méritent d'être cités au modèle. */
  utiles: ChampDecrit[];
  /** Les champs LIÉS, et le type vers lequel chacun pointe — de quoi dire ce qu'un lien accepte. */
  liens: Map<string, string>;
  /** Les champs À CHOIX, et leurs valeurs possibles. */
  choix: Map<string, string[]>;
}

/**
 * La structure d'un type de document, ou `null` s'il n'existe pas sur ce site.
 *
 * ══════════════════════════════════════════════════════════════════════
 * PAR LE CHEMIN DU BUREAU FRAPPE, PAS PAR « /api/resource/DocType »
 * ══════════════════════════════════════════════════════════════════════
 *
 * ⚠️  Lire un document « DocType » est réservé à l'administrateur du site.
 *     Mesuré sur un vrai site le 01/10/2026 : seuls « Administrator » et
 *     « System Manager » portent ce droit — et chez nous, seul le Dirigeant
 *     reçoit « System Manager ». Pour tout SALARIÉ, cet outil répondait donc
 *     403 : l'agent ne pouvait plus découvrir un seul nom de champ, les
 *     devinait, et brûlait ses tours en erreurs. Rien ne le montrait en
 *     développement, où l'on teste en Dirigeant.
 *
 *     `getdoctype` est ce que le bureau Frappe appelle lui-même pour
 *     afficher un formulaire : il sert la structure à toute personne
 *     connectée (vérifié dans le code de la version installée, 15.117).
 *     La structure d'un type n'est pas une donnée de l'entreprise ; ce que
 *     la personne peut LIRE reste décidé, document par document, par Frappe.
 */
export async function structureDe(cible: FrappeTarget, doctype: string): Promise<Structure | null> {
  let lot: unknown;
  try {
    lot = await callMethodOnTarget<unknown>(cible, "frappe.desk.form.load.getdoctype", { doctype });
  } catch (err) {
    // Un type inconnu de ce site — un logiciel qui n'y est pas installé.
    if (err instanceof FrappeWriteError && err.status === 404) lot = null;
    else throw err;
  }
  const meta = structureDuLot(lot, doctype);
  if (!meta) return null;
  return structureDepuis(meta.fields ?? []);
}

/** La même, depuis des champs déjà lus — PUR, pour les tests. */
export function structureDepuis(champs: readonly ChampFrappe[]): Structure {
  return {
    tous: new Set([
      ...CHAMPS_DE_TOUT_DOCUMENT,
      ...champs.filter((c) => !MISE_EN_PAGE.has(c.fieldtype)).map((c) => c.fieldname),
    ]),
    utiles: champs
      .filter(retenu)
      .slice(0, 45)
      .map((c) => ({
        champ: c.fieldname,
        libelle: c.label ?? c.fieldname,
        nature: c.fieldtype,
        ...(c.fieldtype === "Link" && c.options ? { pointe_vers: c.options } : {}),
        ...(c.fieldtype === "Select" && c.options
          ? { valeurs: c.options.split("\n").filter(Boolean).slice(0, 15) }
          : {}),
        ...(c.reqd ? { obligatoire: true as const } : {}),
      })),
    liens: new Map(
      champs.filter((c) => c.fieldtype === "Link" && c.options).map((c) => [c.fieldname, String(c.options)] as const),
    ),
    choix: new Map(
      champs
        .filter((c) => c.fieldtype === "Select" && c.options)
        .map((c) => [c.fieldname, String(c.options).split("\n").map((v) => v.trim()).filter(Boolean)] as const),
    ),
  };
}

/**
 * Le champ que le site vient de refuser dans une lecture, ou `null`.
 *
 * Frappe répond 417, dans la langue de la personne : « Field not permitted in
 * query: email », « Champ non autorisé dans la requête: email » — ou, pour un
 * tri, l'erreur de la base elle-même (« Unknown column »).
 */
export function champRefuse(err: unknown): string | null {
  const message = err instanceof Error ? err.message : "";
  const m =
    /(?:Field not permitted in query|Champ non autoris[ée] dans la requ[êe]te)\s*:\s*`?([A-Za-z0-9_.]+)/i.exec(message) ??
    /Unknown column '([^']+)'/i.exec(message);
  return m ? m[1].split(".").pop() || null : null;
}

/**
 * Ce qu'on dit au modèle quand il a nommé un champ qui n'existe pas.
 *
 * ── Un tour de moins ──────────────────────────────────────────────────────
 *
 * Le refus du site ne disait que le champ fautif. Pour se corriger, le modèle
 * appelait « champs_du_document », puis relançait sa lecture : DEUX tours
 * facturés pour un nom deviné (relevé du 12/10/2026 : « organization » demandé
 * aux entreprises du carnet, qui le nomment « organization_name »). Les vrais
 * noms partent donc AVEC le refus : la lecture suivante est la bonne.
 */
export function refusDeChamps(doctype: string, inconnus: readonly string[], structure: Structure): OutilRefuseError {
  // ── Les champs de NOS écrans d'abord, sous leur nom français ──────────────
  //
  // Vu sur un vrai Frappe, celui du poste (12/10/2026) : la sélection tirée du
  // site ne cite pas le secteur d'une piste — il n'est ni obligatoire, ni en
  // liste — et ses libellés sont en anglais. Ce que l'écran montre est ce que la
  // personne nomme ; et un champ maison que CE site n'a pas n'est pas cité.
  const cites = new Map<string, string>();
  const r = ressourceDe(doctype);
  for (const c of [...(r?.champs ?? []), ...(r?.champsOptionnels ?? [])]) {
    if (c.nom !== "name" && structure.tous.has(c.nom) && !cites.has(c.nom)) {
      cites.set(c.nom, `${c.nom} (${c.libelle}${c.type === "lien" && c.lien ? ` → ${c.lien}` : ""})`);
    }
  }
  for (const c of r?.colonnes ?? []) {
    if (c.nom !== "name" && structure.tous.has(c.nom) && !cites.has(c.nom)) cites.set(c.nom, `${c.nom} (${c.libelle})`);
  }
  for (const c of structure.utiles) {
    if (!cites.has(c.champ)) cites.set(c.champ, `${c.champ} (${c.libelle}${c.pointe_vers ? ` → ${c.pointe_vers}` : ""})`);
  }
  const noms = [...cites.values()].slice(0, 40).join(", ");
  return new OutilRefuseError(
    `${inconnus.map((c) => `« ${c} »`).join(", ")} ${inconnus.length > 1 ? "ne sont pas des champs" : "n'est pas un champ"} ` +
      `de « ${doctype} ». Ses champs : name (identifiant), ${noms}. Reprends ta lecture avec CES noms — ` +
      "inutile d'appeler « champs_du_document ».",
  );
}

const CHAMPS: Outil = {
  nom: "champs_du_document",
  titre: "Découvrir les champs",
  lecture: true,
  description:
    "Donne les vrais noms de champs d'un type de document, avec leur nature. " +
    "⚠️ À APPELER AVANT toute lecture, création ou modification portant sur un type " +
    "que tu n'as pas encore exploré dans cette conversation : les noms de champs ne " +
    "se devinent pas, et un champ inventé ne rend rien.",
  parametres: {
    type: "object",
    properties: {
      type_document: {
        type: "string",
        description: "Le nom Frappe du type, en anglais. Ex. « Sales Invoice ».",
      },
    },
    required: ["type_document"],
  },
  portee: () => "reversible",
  apercu: (p) => `Lire la structure de « ${String(p.type_document)} »`,

  async executer(p, ctx): Promise<ResultatOutil> {
    const doctype = String(p.type_document ?? "");
    if (!peutLire(doctype) && !porteeEcriture(doctype)) {
      throw refusDeLecture(doctype);
    }

    if (ecranRetire(doctype, ctx.ecransRetires)) {
      throw new OutilRefuseError("Cet écran ne fait pas partie de ceux qui vous sont ouverts.");
    }

    // Par le chemin du bureau Frappe : voir `structureDe`.
    const structure = await structureDe(ctx.cible, doctype);
    if (!structure) throw new OutilRefuseError(`Le type « ${doctype} » n'existe pas sur ce site.`);
    const champs = structure.utiles;

    return {
      // `name` n'est pas dans la liste des champs : c'est l'identifiant du
      // document, toujours présent, et le modèle l'oublierait sans cela.
      donnee: {
        type_document: doctype,
        identifiant: "name",
        champs,
      },
      resume: `${champs.length} champs utiles sur « ${doctype} ».`,
    };
  },
};

enregistrerOutil(CHAMPS);
