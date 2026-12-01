/**
 * Les champs que NØDE OS AJOUTE aux pistes du CRM (12/10/2026) : une couleur
 * et une adresse.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI DES CHAMPS PERSONNALISÉS, ET CE QUE CELA IMPOSE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demandes du propriétaire, le même jour : « pouvoir mettre une couleur » sur
 * une piste, et « une carte interactive où l'on voit toutes nos entreprises
 * avec leurs statuts ». Une piste de Frappe CRM ne porte ni couleur ni
 * adresse : ce sont quatre champs personnalisés (`Custom Field`), posés sur le
 * site de chaque entreprise.
 *
 * ⚠️  LA POSITION N'EST PAS UN CHAMP DE LA PISTE. L'écrire sur la piste aurait
 *     changé sa date de modification — celle que la liste affiche sous
 *     « Dernier échange » et sur laquelle elle se trie : situer cent pistes
 *     d'un coup les aurait toutes ramenées en tête, « échangées aujourd'hui ».
 *     La position se déduit de l'adresse ; elle est gardée à part
 *     (`positions_adresses`, migration 074).
 *
 * ⚠️  UN CHAMP QUI N'EXISTE PAS FAIT ÉCHOUER TOUTE LA LISTE. Vérifié sur un
 *     vrai Frappe 15 : demander `nodeos_couleur` à un site qui ne l'a pas rend
 *     « Field not permitted in query » (417), et la liste des pistes ne
 *     s'affiche plus du tout. Ces champs sont donc FACULTATIFS partout : le
 *     serveur les pose à la première ouverture du CRM
 *     (`/api/crm/champs`), l'écran ne les demande qu'une fois sûr qu'ils y
 *     sont, et retombe sur la liste nue si Frappe les refuse quand même.
 *
 * Importé par le serveur ET par le navigateur : rien d'autre ici que des noms
 * et des listes.
 */

export const CHAMP_COULEUR = "nodeos_couleur";
export const CHAMP_ADRESSE = "nodeos_adresse";
export const CHAMP_CODE_POSTAL = "nodeos_code_postal";
export const CHAMP_VILLE = "nodeos_ville";

/** Tous, dans l'ordre où ils sont posés. */
export const CHAMPS_MAISON_PISTE = [CHAMP_COULEUR, CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE] as const;

/**
 * Les six couleurs. Leur sens appartient à l'équipe — « à rappeler », « gros
 * compte », « vu au salon » : le logiciel n'en impose aucun.
 *
 * ⚠️  `valeur` est ce que la base garde : ne jamais la renommer, une piste
 *     « rouge » deviendrait une piste sans couleur. Les teintes, elles, se
 *     règlent librement ; elles tiennent sur fond clair comme sur fond sombre.
 */
export const COULEURS_PISTE = [
  { valeur: "rouge", libelle: "Rouge", teinte: "#e5484d" },
  { valeur: "orange", libelle: "Orange", teinte: "#f76b15" },
  { valeur: "jaune", libelle: "Jaune", teinte: "#e0a100" },
  { valeur: "vert", libelle: "Vert", teinte: "#30a46c" },
  { valeur: "bleu", libelle: "Bleu", teinte: "#3e63dd" },
  { valeur: "violet", libelle: "Violet", teinte: "#8e4ec6" },
] as const;

export type CouleurPiste = (typeof COULEURS_PISTE)[number]["valeur"];

/** La teinte d'une couleur enregistrée, ou `null` pour une valeur vide ou inconnue. */
export function teinteDe(valeur: unknown): string | null {
  return COULEURS_PISTE.find((c) => c.valeur === valeur)?.teinte ?? null;
}

export function libelleCouleur(valeur: unknown): string | null {
  return COULEURS_PISTE.find((c) => c.valeur === valeur)?.libelle ?? null;
}

/** Ce que Frappe attend pour créer un champ personnalisé. */
export interface ChampPersonnalise {
  dt: string;
  fieldname: string;
  label: string;
  fieldtype: "Data" | "Select" | "Check" | "Int" | "Long Text" | "Link";
  insert_after: string;
  options?: string;
  /** Caché du bureau Frappe : une donnée que seuls nos écrans lisent et écrivent (un JSON). */
  hidden?: 0 | 1;
}

/**
 * Les champs à poser sur `CRM Lead`, chacun après le précédent.
 *
 * ⚠️  La première valeur d'un `Select` est une ligne VIDE : une piste sans
 *     couleur est le cas général, et un `Select` sans ligne vide imposerait la
 *     première couleur à toute piste créée.
 */
export const CHAMPS_PERSONNALISES_CRM: readonly ChampPersonnalise[] = [
  {
    dt: "CRM Lead",
    fieldname: CHAMP_COULEUR,
    label: "Couleur",
    fieldtype: "Select",
    options: ["", ...COULEURS_PISTE.map((c) => c.valeur)].join("\n"),
    insert_after: "status",
  },
  { dt: "CRM Lead", fieldname: CHAMP_ADRESSE, label: "Adresse", fieldtype: "Data", insert_after: CHAMP_COULEUR },
  { dt: "CRM Lead", fieldname: CHAMP_CODE_POSTAL, label: "Code postal", fieldtype: "Data", insert_after: CHAMP_ADRESSE },
  { dt: "CRM Lead", fieldname: CHAMP_VILLE, label: "Ville", fieldtype: "Data", insert_after: CHAMP_CODE_POSTAL },
];
