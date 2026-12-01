import type { ChampErp, ColonneErp, GesteErp, RessourceErp } from "@/config/erp";
import type { DocumentFrappe } from "@/lib/erp/api";
import { traduireTerme } from "@/lib/erp/lexique";
import { libelleEtat } from "@/lib/erp/etats";

/**
 * Ce qu'une liste métier peut faire d'un coup sur plusieurs documents, et sur
 * lesquels exactement — décidé ici, hors composant, pour être testé.
 *
 * ── La règle qui compte ─────────────────────────────────────────────────────
 *
 * Un geste groupé DIT AVANT d'agir ce qu'il va écarter, et pourquoi : « 2 sont
 * écartés : un document validé s'annule avant de se supprimer ». Découvrir
 * après coup que trois factures sur dix n'ont pas bougé, sans savoir
 * lesquelles ni pourquoi, est le pire défaut d'une action de masse.
 *
 * Les règles sont celles de Frappe : un document validé (`docstatus` 1) ne se
 * modifie ni ne se supprime — il s'annule ; un brouillon se valide ; un
 * document annulé se supprime. On ne double pas ses contrôles fins (liens,
 * droits par document) : c'est lui qui refuse, et le bilan nomme le refus.
 */

export type CleActionGroupee =
  | "valider"
  | "etat"
  | "modifier"
  | "desactiver"
  | "reactiver"
  | "annuler"
  | "exporter"
  | "supprimer";

export interface DroitsListe {
  ecrire: boolean;
  supprimer: boolean;
  valider: boolean;
  annuler: boolean;
}

export interface ActionGroupee {
  cle: CleActionGroupee;
  libelle: string;
  /** Les documents sur lesquels le geste porte vraiment. */
  applicables: string[];
  /** Ceux qu'il écarte — dits avant de confirmer, jamais découverts après. */
  ecartes: string[];
  motifEcart?: string;
  danger?: boolean;
}

function docstatusDe(doc: DocumentFrappe): number {
  return typeof doc.docstatus === "number" ? doc.docstatus : 0;
}

export function actionsGroupees(
  ressource: RessourceErp,
  documents: readonly DocumentFrappe[],
  droits: DroitsListe,
): ActionGroupee[] {
  const noms = documents.map((d) => d.name);
  const brouillons = documents.filter((d) => docstatusDe(d) === 0).map((d) => d.name);
  const valides = documents.filter((d) => docstatusDe(d) === 1).map((d) => d.name);
  const horsBrouillon = noms.filter((n) => !brouillons.includes(n));
  const actions: ActionGroupee[] = [];
  // Un geste que la fiche de la ressource s'est réservé ne s'offre pas en
  // groupe : dix fiches de travail « validées » d'un coup, ce sont dix fiches
  // dont les pièces manquantes partent en perte sans qu'on l'ait dit
  // (`RessourceErp.gestesRetires`).
  const retire = (geste: GesteErp) => Boolean(ressource.gestesRetires?.includes(geste));

  if (ressource.soumettable && droits.valider && !retire("valider")) {
    actions.push({
      cle: "valider",
      libelle: ressource.motValider?.groupe ?? "Valider",
      applicables: brouillons,
      ecartes: horsBrouillon,
      motifEcart: "seul un brouillon se valide",
    });
  }

  if (ressource.kanban && droits.ecrire) {
    actions.push({ cle: "etat", libelle: "Changer l'état", applicables: noms, ecartes: [] });
  }

  if (droits.ecrire && !retire("modifier") && champsModifiables(ressource).length > 0) {
    actions.push({
      cle: "modifier",
      libelle: "Modifier un champ",
      applicables: ressource.soumettable ? brouillons : noms,
      ecartes: ressource.soumettable ? horsBrouillon : [],
      motifEcart: "un document validé ou annulé ne se modifie plus",
    });
  }

  const champ = ressource.champDesactivation;
  if (champ && droits.ecrire) {
    const actifs = documents.filter((d) => !d[champ]).map((d) => d.name);
    const inactifs = noms.filter((n) => !actifs.includes(n));
    actions.push({
      cle: "desactiver",
      libelle: "Désactiver",
      applicables: actifs,
      ecartes: inactifs,
      motifEcart: "déjà désactivé",
    });
    actions.push({
      cle: "reactiver",
      libelle: "Réactiver",
      applicables: inactifs,
      ecartes: actifs,
      motifEcart: "déjà actif",
    });
  }

  if (ressource.soumettable && droits.annuler && !retire("annuler")) {
    actions.push({
      cle: "annuler",
      libelle: "Annuler",
      applicables: valides,
      ecartes: noms.filter((n) => !valides.includes(n)),
      motifEcart: "seul un document validé s'annule",
    });
  }

  actions.push({ cle: "exporter", libelle: "Exporter", applicables: noms, ecartes: [] });

  if (droits.supprimer && !retire("supprimer")) {
    actions.push({
      cle: "supprimer",
      libelle: "Supprimer",
      applicables: noms.filter((n) => !valides.includes(n)),
      ecartes: valides,
      motifEcart: "un document validé s'annule avant de se supprimer",
      danger: true,
    });
  }

  return actions.filter((a) => a.applicables.length > 0);
}

const TYPES_MODIFIABLES: ReadonlySet<ChampErp["type"]> = new Set([
  "lien",
  "liste",
  "date",
  "case",
  "texte",
  "nombre",
  "montant",
]);

/**
 * Les champs qu'on peut poser d'un coup sur plusieurs fiches : un commercial,
 * un secteur, une priorité, une date d'échéance.
 *
 * Écartés : ce qui identifie une fiche (un texte obligatoire — dix pistes ne
 * s'appellent pas « FABREX »), ce qui s'écrit autrement qu'en un champ
 * (`serialiser`), ce qui dépend d'un autre champ (`lienDepuis`), et les lignes
 * de taxe. Une zone de texte libre ne se copie pas non plus sur dix fiches.
 */
export function champsModifiables(ressource: RessourceErp): ChampErp[] {
  return [...ressource.champs, ...(ressource.champsOptionnels ?? [])].filter(
    (c) =>
      TYPES_MODIFIABLES.has(c.type) &&
      !c.serialiser &&
      !c.lienDepuis &&
      !c.lignesTaxe &&
      !(c.type === "texte" && c.requis) &&
      c.nom !== ressource.champTitre,
  );
}

// ── Export ────────────────────────────────────────────────────────────────

const ETATS_NUMERIQUES = ["Draft", "Submitted", "Cancelled"];

function celluleCsv(colonne: ColonneErp, doc: DocumentFrappe, doctype?: string): string {
  const v = doc[colonne.nom];
  if (v === null || v === undefined || v === "") return "";
  switch (colonne.type) {
    case "montant":
    case "nombre":
      return typeof v === "number" ? String(v).replace(".", ",") : String(v);
    case "date": {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
    }
    case "booleen":
      return v ? "Oui" : "Non";
    case "terme":
      return traduireTerme(String(v));
    case "etat":
      return libelleEtat(typeof v === "number" ? (ETATS_NUMERIQUES[v] ?? String(v)) : String(v), doctype);
    default:
      return String(v);
  }
}

function proteger(texte: string): string {
  return /[;"\r\n]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte;
}

/**
 * Les lignes choisies, dans les colonnes de l'écran, pour Excel en français :
 * point-virgule, virgule décimale, dates jj/mm/aaaa, et la marque d'ordre
 * d'octets sans laquelle Excel lit « Ã© » à la place de « é ».
 *
 * `doctype` : pour écrire un état dans les mots de SON type de document — le
 * fichier dit « À faire » là où l'écran le dit, pas « Envoyé ».
 */
export function enCsv(
  colonnes: readonly ColonneErp[],
  documents: readonly DocumentFrappe[],
  doctype?: string,
): string {
  const avecIdentifiant = colonnes.some((c) => c.nom === "name");
  const entete = [...(avecIdentifiant ? [] : ["Identifiant"]), ...colonnes.map((c) => c.libelle)];
  const lignes = documents.map((doc) =>
    [...(avecIdentifiant ? [] : [doc.name]), ...colonnes.map((c) => celluleCsv(c, doc, doctype))]
      .map(proteger)
      .join(";"),
  );
  return `﻿${[entete.map(proteger).join(";"), ...lignes].join("\r\n")}`;
}

export function nomFichierExport(ressource: RessourceErp, date = new Date()): string {
  const jour = date.toISOString().slice(0, 10);
  return `${ressource.slug}-${jour}.csv`;
}
