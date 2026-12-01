import "server-only";

import { extraire, ExtractionError } from "@/lib/onboarding/extraction";

/**
 * Les fichiers joints à une consigne, lus et rangés avec le message.
 *
 * ── Pourquoi le fichier est lu ICI, et pas par le modèle ───────────────────
 *
 * L'ancien assistant envoyait le fichier à la plateforme d'agents, qui en
 * collait le texte au contexte et demandait au modèle de rendre « une carte par
 * ligne ». Trois défauts, tous constatés (15/09/2026) :
 *
 *   • un tableur de 400 lignes ne tient pas dans une réponse — l'assistant en
 *     rendait une trentaine et s'arrêtait sans le dire ;
 *   • chaque valeur passait par le modèle, donc pouvait être recopiée de
 *     travers : un numéro de téléphone « corrigé », un nom abrégé ;
 *   • les e-mails et téléphones du fichier partaient chez le fournisseur.
 *
 * Ici, le tableau est lu par NOTRE code et reste en base. Le modèle n'en voit
 * qu'un aperçu masqué, décide de la correspondance des colonnes, et l'import
 * recopie les vraies valeurs sans qu'elles repassent par lui.
 */

/** Un fichier tel que le navigateur l'envoie : un nom et une data URL. */
export interface FichierJoint {
  nom?: unknown;
  contenu?: unknown;
}

export interface TableauJoint {
  genre: "tableau";
  nom: string;
  /** La feuille, pour un classeur qui en a plusieurs. */
  feuille?: string;
  colonnes: string[];
  lignes: string[][];
  /** Lignes du fichier, en-tête exclu — peut dépasser ce qui est gardé. */
  total: number;
  tronque: boolean;
}

export interface TexteJoint {
  genre: "texte";
  nom: string;
  texte: string;
  tronque: boolean;
}

export type PieceJointe = TableauJoint | TexteJoint;

export class PieceRefuseeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PieceRefuseeError";
  }
}

/** Par fichier. Au-delà, la passerelle refuse la requête de toute façon. */
export const TAILLE_MAX_PIECE = 4 * 1024 * 1024;
export const PIECES_MAX = 4;
/** Lignes gardées par tableau : ce qu'un import peut traiter. */
export const LIGNES_MAX = 2000;
const COLONNES_MAX = 40;
const CELLULE_MAX = 500;

function extension(nom: string): string {
  const i = nom.lastIndexOf(".");
  return i === -1 ? "" : nom.slice(i).toLowerCase();
}

/** Le nom d'un fichier, débarrassé de ce qui n'a rien à faire dans une consigne. */
function nomSur(valeur: unknown): string {
  const brut = typeof valeur === "string" ? valeur : "";
  const nom = brut
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[\\/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return nom || "fichier";
}

function octets(valeur: unknown): Buffer {
  const brut = typeof valeur === "string" ? valeur : "";
  const virgule = brut.indexOf(",");
  if (!brut.startsWith("data:") || virgule === -1) {
    throw new PieceRefuseeError("Un fichier joint est illisible.");
  }
  return Buffer.from(brut.slice(virgule + 1), "base64");
}

function cellule(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[]; hyperlink?: unknown };
    // Formule : le RÉSULTAT, pas l'expression.
    if (o.result !== undefined) return cellule(o.result);
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("").trim();
    if (o.text !== undefined) return String(o.text).trim();
    return "";
  }
  return String(v).replace(/[\t\r\n]+/g, " ").trim().slice(0, CELLULE_MAX);
}

/**
 * Des lignes brutes à un tableau : la première ligne non vide est l'en-tête.
 *
 * Une colonne sans titre reçoit « Colonne N » : la laisser vide la rendrait
 * impossible à désigner dans une correspondance.
 */
function enTableau(nom: string, brutes: string[][], feuille?: string): TableauJoint | null {
  const pleines = brutes.filter((l) => l.some((c) => c !== ""));
  if (pleines.length < 2) return null;

  const largeur = Math.min(COLONNES_MAX, Math.max(...pleines.map((l) => l.length)));
  const vus = new Map<string, number>();
  const colonnes = Array.from({ length: largeur }, (_, i) => {
    const titre = (pleines[0][i] ?? "").trim() || `Colonne ${i + 1}`;
    // Deux colonnes du même nom : la seconde est numérotée, sinon la
    // correspondance ne pourrait en désigner qu'une.
    const n = (vus.get(titre) ?? 0) + 1;
    vus.set(titre, n);
    return n === 1 ? titre : `${titre} (${n})`;
  });

  const donnees = pleines.slice(1);
  return {
    genre: "tableau",
    nom,
    ...(feuille ? { feuille } : {}),
    colonnes,
    lignes: donnees.slice(0, LIGNES_MAX).map((l) => Array.from({ length: largeur }, (_, i) => l[i] ?? "")),
    total: donnees.length,
    tronque: donnees.length > LIGNES_MAX,
  };
}

/**
 * Un CSV, guillemets compris.
 *
 * Le séparateur est celui qui revient le plus dans la première ligne : Excel
 * français exporte au point-virgule, la plupart des outils à la virgule.
 */
export function lireCsv(texte: string): string[][] {
  const sansBom = texte.replace(/^﻿/, "");
  const premiere = sansBom.split(/\r?\n/, 1)[0] ?? "";
  const compte = (c: string) => premiere.split(c).length - 1;
  const separateur = [";", "\t", ","].sort((a, b) => compte(b) - compte(a))[0];

  const lignes: string[][] = [];
  let ligne: string[] = [];
  let champ = "";
  let entreGuillemets = false;

  for (let i = 0; i < sansBom.length; i++) {
    const c = sansBom[i];
    if (entreGuillemets) {
      if (c === '"') {
        if (sansBom[i + 1] === '"') {
          champ += '"';
          i++;
        } else {
          entreGuillemets = false;
        }
      } else {
        champ += c;
      }
      continue;
    }
    if (c === '"') entreGuillemets = true;
    else if (c === separateur) {
      ligne.push(cellule(champ));
      champ = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && sansBom[i + 1] === "\n") i++;
      ligne.push(cellule(champ));
      lignes.push(ligne);
      ligne = [];
      champ = "";
    } else {
      champ += c;
    }
  }
  if (champ !== "" || ligne.length > 0) {
    ligne.push(cellule(champ));
    lignes.push(ligne);
  }
  return lignes;
}

async function lireClasseur(nom: string, contenu: Buffer): Promise<PieceJointe[]> {
  const ExcelJS = (await import("exceljs")).default;
  const classeur = new ExcelJS.Workbook();
  try {
    await classeur.xlsx.load(contenu as unknown as ArrayBuffer);
  } catch {
    throw new PieceRefuseeError(
      `« ${nom} » n'a pas pu être lu comme un tableur. Enregistrez-le au format .xlsx ou .csv.`,
    );
  }

  const tableaux: PieceJointe[] = [];
  classeur.eachSheet((feuille) => {
    const brutes: string[][] = [];
    feuille.eachRow({ includeEmpty: false }, (ligne) => {
      // Une ligne de plus que la limite suffit à savoir que le tableau est coupé.
      if (brutes.length > LIGNES_MAX + 1) return;
      const valeurs = Array.isArray(ligne.values) ? ligne.values.slice(1) : [];
      brutes.push(valeurs.map((v) => cellule(v)));
    });
    const tableau = enTableau(nom, brutes, feuille.name);
    if (tableau) {
      // Le compte exact, même au-delà de ce qui est gardé.
      tableau.total = Math.max(tableau.total, feuille.actualRowCount - 1);
      tableau.tronque = tableau.total > tableau.lignes.length;
      tableaux.push(tableau);
    }
  });
  if (tableaux.length === 0) {
    throw new PieceRefuseeError(`« ${nom} » ne contient aucun tableau lisible.`);
  }
  return tableaux;
}

/** Lit les fichiers joints à une consigne. Lève `PieceRefuseeError` avec un message montrable. */
export async function lirePieces(fichiers: readonly FichierJoint[]): Promise<PieceJointe[]> {
  if (fichiers.length > PIECES_MAX) {
    throw new PieceRefuseeError(`${PIECES_MAX} fichiers au plus par message.`);
  }

  const pieces: PieceJointe[] = [];
  for (const f of fichiers) {
    const nom = nomSur(f.nom);
    const contenu = octets(f.contenu);
    if (contenu.length === 0) throw new PieceRefuseeError(`« ${nom} » est vide.`);
    if (contenu.length > TAILLE_MAX_PIECE) {
      throw new PieceRefuseeError(`« ${nom} » dépasse 4 Mo.`);
    }

    const ext = extension(nom);
    if (ext === ".xlsx") {
      pieces.push(...(await lireClasseur(nom, contenu)));
      continue;
    }
    if (ext === ".csv" || ext === ".tsv") {
      const tableau = enTableau(nom, lireCsv(contenu.toString("utf8")));
      if (!tableau) throw new PieceRefuseeError(`« ${nom} » ne contient aucun tableau lisible.`);
      pieces.push(tableau);
      continue;
    }
    if (ext === ".pdf" || ext === ".txt" || ext === ".md" || ext === ".sql") {
      try {
        const e = await extraire(contenu, ext === ".md" ? `${nom}.txt` : nom);
        pieces.push({ genre: "texte", nom, texte: e.texte, tronque: e.tronque });
      } catch (err) {
        throw new PieceRefuseeError(
          err instanceof ExtractionError ? `« ${nom} » : ${err.message}` : `« ${nom} » n'a pas pu être lu.`,
        );
      }
      continue;
    }
    throw new PieceRefuseeError(
      `« ${nom} » : ce format n'est pas lu. Formats acceptés : .xlsx, .csv, .pdf, .txt.`,
    );
  }
  return pieces;
}

function estPiece(v: unknown): v is PieceJointe {
  return Boolean(v) && typeof v === "object" && typeof (v as { nom?: unknown }).nom === "string";
}

/** Les pièces d'un message, relues de la base. */
export function piecesDe(valeur: unknown): PieceJointe[] {
  return Array.isArray(valeur) ? valeur.filter(estPiece) : [];
}

/** Les noms à montrer : « prospects.xlsx », ou « prospects.xlsx — Feuil2 ». */
export function nomsDesPieces(valeur: unknown): string[] {
  const noms = piecesDe(valeur).map((p) =>
    p.genre === "tableau" && p.feuille ? `${p.nom} — ${p.feuille}` : p.nom,
  );
  // Un classeur à une seule feuille n'a pas besoin de la nommer.
  const parFichier = new Map<string, number>();
  for (const p of piecesDe(valeur)) parFichier.set(p.nom, (parFichier.get(p.nom) ?? 0) + 1);
  return piecesDe(valeur).map((p, i) => ((parFichier.get(p.nom) ?? 0) > 1 ? noms[i] : p.nom));
}
