import { CAUSES_D_ALEA } from "@/lib/erp/aleas";
import { donneesVides, echapper, gabarit, numeroDeBorne } from "@/lib/erp/documents";

/**
 * Les feuilles d'atelier à imprimer en un clic (26/10/2026).
 *
 * « il y a encore beaucoup d'entreprises qui ne sont pas 100 % numériques, il
 * faudrait des raccourcis pour imprimer des feuilles, comme celles de suivi du
 * nombre de pièces » (Matthias). Trois feuilles :
 *
 *   SUIVI DES PIÈCES       une par fiche de travail, au poste : l'opérateur y
 *                          note ses passages au stylo ;
 *   PRÉPARATION MATIÈRE    ce qu'il faut sortir du stock pour un ordre ;
 *   FICHE DE CONTRÔLE      les cotes à mesurer, avec des cases par pièce.
 *
 * ⚠️  LA FEUILLE NE REMPLACE PAS LA BORNE, ELLE LA PRÉPARE. Ce qui est noté
 *     revient dans NØDE par la borne, tapé par l'opérateur lui-même (son
 *     choix) : la feuille de suivi reprend donc EXACTEMENT les gestes de la
 *     borne — le numéro à taper en gros, les pièces bonnes puis rebutées, et
 *     les causes d'arrêt numérotées dans l'ordre des tuiles de la borne.
 *
 * Pas de PDF ni de rangement : ce sont des feuilles de travail, imprimées
 * vierges, pas des documents à garder (pour ceux-là, les modèles de
 * `documents.ts`). Rien n'est écrit chez ERPNext, rien ne coûte de crédit.
 */

export interface EnteteFeuille {
  entreprise: string;
  /** « 26/10/2026 ». */
  date: string;
  ordre: string;
  article: string;
  designation: string;
  quantite: number;
  client?: string;
  livraison?: string;
}

export interface FicheAImprimer {
  fiche: string;
  operation: string;
  poste: string;
  quantite: number;
  minutesParPiece: number | null;
}

export interface LigneMatiere {
  article: string;
  designation: string;
  /** Ce qui reste à sortir : demandé − déjà transféré. */
  quantite: number;
  unite: string;
  magasin: string;
}

export interface CoteAControler {
  caracteristique: string;
  nominal: string;
  mini: string;
  maxi: string;
}

export type FeuilleId = "suivi" | "preparation" | "controle";

export const FEUILLES: readonly { id: FeuilleId; libelle: string; detail: string; pour: readonly string[] }[] = [
  { id: "suivi", libelle: "Suivi des pièces", detail: "Au poste : passages, pièces bonnes et rebutées, arrêts.", pour: ["Work Order", "Job Card"] },
  { id: "preparation", libelle: "Préparation matière", detail: "Ce qu'il faut sortir du stock, à cocher.", pour: ["Work Order", "Job Card"] },
  { id: "controle", libelle: "Fiche de contrôle", detail: "Les cotes à mesurer, pièce par pièce.", pour: ["Work Order", "Job Card"] },
];

/** Lignes du tableau de suivi : de quoi tenir une A4 en portrait. */
export const LIGNES_DE_SUIVI = 18;
/** Lignes de cotes au moins : les vides se remplissent au stylo. */
export const COTES_MINI = 12;
/** Colonnes de mesures (une par pièce contrôlée). */
export const PIECES_CONTROLEES = 5;

function nombre(n: number): string {
  return Number.isFinite(n) && n !== 0 ? n.toLocaleString("fr-FR", { maximumFractionDigits: 3 }) : "—";
}

function minutes(m: number | null): string {
  if (m === null || !(m > 0)) return "—";
  if (m < 1) return `${Math.round(m * 60)} s`;
  return `${m.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} min`;
}

const STYLE_FEUILLE = `<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { padding: 0; }
  .saut { break-after: page; page-break-after: always; }
  .tete { display: table; width: 100%; margin-bottom: 10px; }
  .tete > div { display: table-cell; vertical-align: middle; }
  .tete .droite { text-align: right; width: 34%; }
  .gros { display: inline-block; font-size: 34pt; font-weight: 800; letter-spacing: .04em; border: 3px solid #111827; border-radius: 10px; padding: 2px 18px; line-height: 1.15; }
  .petit { font-size: 8.5pt; color: #6b7280; text-transform: uppercase; letter-spacing: .06em; }
  table.saisie td, table.saisie th { border: 1px solid #9ca3af; }
  table.saisie td { height: 30px; padding: 2px 6px; }
  table.saisie th { color: #374151; background: #f3f4f6; text-align: center; }
  .case { display: inline-block; width: 15px; height: 15px; border: 1.5px solid #111827; border-radius: 3px; vertical-align: middle; }
  .causes { font-size: 9.5pt; margin: 4px 0 10px; }
  .causes span { display: inline-block; margin: 0 12px 4px 0; }
  .causes b { display: inline-block; width: 18px; height: 18px; line-height: 18px; text-align: center; border-radius: 50%; background: #111827; color: #fff; font-size: 9pt; margin-right: 4px; }
  .aide { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px; font-size: 9.5pt; margin: 6px 0 10px; }
  .total { margin-top: 6px; font-size: 11pt; }
  .total .ligne { display: inline-block; min-width: 90px; border-bottom: 1px solid #111827; }
</style>`;

function page(titre: string, e: EnteteFeuille, contenu: string): string {
  const d = donneesVides();
  d.entreprise = e.entreprise;
  d.date = e.date;
  d.reference = e.ordre;
  return gabarit.page(titre, STYLE_FEUILLE + contenu, d);
}

/** Les causes d'arrêt, numérotées dans l'ordre des tuiles de la borne. */
export function legendeDesCauses(): string {
  return `<div class="causes">${CAUSES_D_ALEA.map((c, i) => `<span><b>${i + 1}</b>${echapper(c.libelle)}</span>`).join("")}</div>`;
}

/** Une page par fiche de travail : l'opérateur la garde au poste. */
export function feuilleDeSuivi(e: EnteteFeuille, fiches: readonly FicheAImprimer[]): string {
  if (fiches.length === 0) {
    return page(`Suivi des pièces ${e.ordre}`, e, `<h1>Suivi des pièces</h1><p class="nc">Cet ordre n'a pas encore de fiches de travail : lancez-le pour qu'elles apparaissent.</p>`);
  }
  const lignesVides = Array.from({ length: LIGNES_DE_SUIVI }, () => `<tr>${"<td></td>".repeat(8)}</tr>`).join("");
  const pages = fiches.map((f, i) => {
    const numero = numeroDeBorne(f.fiche);
    return `<section${i < fiches.length - 1 ? ' class="saut"' : ""}>
<div class="tete"><div><h1>Suivi des pièces</h1><p class="sous" style="margin:0">${echapper(f.operation)} · ${echapper(f.poste)}</p></div>
<div class="droite"><div class="petit">À taper à la borne</div><div class="gros">${echapper(numero)}</div></div></div>
${gabarit.grille([
  ["Pièce", [e.designation, e.article !== e.designation ? e.article : ""].filter(Boolean).join(" — ")],
  ["Ordre / fiche", `${e.ordre} / ${f.fiche}`],
  ["Quantité à faire", nombre(f.quantite)],
  ["Temps prévu par pièce", minutes(f.minutesParPiece)],
  ["Client", e.client ?? ""],
  ["À livrer le", e.livraison ?? ""],
])}
<div class="aide">À la borne : <strong>Production</strong> → votre code → <strong>${echapper(numero)}</strong> ; à la fin, les pièces bonnes puis rebutées.
Si la machine s'arrête : <strong>Arrêt machine</strong> → votre code → <strong>${echapper(numero)}</strong> → la cause.</div>
<table class="saisie"><thead><tr><th>Date</th><th>Opérateur</th><th>Début</th><th>Fin</th><th>Bonnes</th><th>Rebutées</th><th>Arrêt n°</th><th>Durée arrêt</th></tr></thead>
<tbody>${lignesVides}</tbody></table>
${legendeDesCauses()}
<p class="total">Total bonnes <span class="ligne"></span> sur ${echapper(nombre(f.quantite))} &nbsp;&nbsp; Total rebutées <span class="ligne"></span></p>
</section>`;
  });
  return page(`Suivi des pièces ${e.ordre}`, e, pages.join(""));
}

export function feuilleDePreparation(e: EnteteFeuille, lignes: readonly LigneMatiere[]): string {
  const corps = lignes.length
    ? `<table class="saisie"><thead><tr><th></th><th>Article</th><th>Quantité à sortir</th><th>Magasin</th><th>Lot sorti</th><th>Quantité sortie</th></tr></thead><tbody>${lignes
        .map(
          (l) =>
            `<tr><td style="width:30px;text-align:center"><span class="case"></span></td><td><strong>${echapper(l.designation || l.article)}</strong>${l.designation && l.designation !== l.article ? `<br><span class="nc">${echapper(l.article)}</span>` : ""}</td><td class="num"><strong>${echapper(nombre(l.quantite))}</strong> ${echapper(l.unite)}</td><td>${echapper(l.magasin)}</td><td></td><td></td></tr>`,
        )
        .join("")}</tbody></table>`
    : `<p class="nc">Cet ordre n'a pas de matière à sortir (nomenclature sans composant, ou tout est déjà transféré).</p>`;
  return page(
    `Préparation matière ${e.ordre}`,
    e,
    `<h1>Préparation matière</h1><p class="sous">Cochez chaque ligne sortie ; notez le lot quand l'article est suivi par lot.</p>
${gabarit.grille([["Ordre", e.ordre], ["Pièce", e.designation], ["Quantité à fabriquer", nombre(e.quantite)], ["À livrer le", e.livraison ?? ""]])}
${corps}
<div class="signature"><div><strong>Préparé par</strong><div class="cadre"></div></div><div><strong>Reçu à l'atelier par</strong><div class="cadre"></div></div></div>`,
  );
}

export function feuilleDeControle(
  e: EnteteFeuille,
  contexte: { operation?: string; fiche?: string; lot?: string },
  cotes: readonly CoteAControler[],
): string {
  const remplies = cotes.filter((c) => c.caracteristique.trim());
  const lignes = [...remplies, ...Array.from({ length: Math.max(0, COTES_MINI - remplies.length) }, () => ({ caracteristique: "", nominal: "", mini: "", maxi: "" }))];
  const mesures = "<td></td>".repeat(PIECES_CONTROLEES);
  const entetesPieces = Array.from({ length: PIECES_CONTROLEES }, (_, i) => `<th>P${i + 1}</th>`).join("");
  return page(
    `Fiche de contrôle ${e.ordre}`,
    e,
    `<h1>Fiche de contrôle</h1><p class="sous">Une colonne par pièce mesurée ; entourez toute mesure hors tolérance.</p>
${gabarit.grille([
  ["Pièce", [e.designation, e.article !== e.designation ? e.article : ""].filter(Boolean).join(" — ")],
  ["Ordre", e.ordre],
  ["Opération", [contexte.operation, contexte.fiche].filter(Boolean).join(" — ")],
  ["Lot / série", contexte.lot ?? ""],
  ["Quantité", nombre(e.quantite)],
])}
<p>Contrôler 1 pièce sur <span class="ligne" style="display:inline-block;min-width:50px;border-bottom:1px solid #111827"></span> &nbsp;·&nbsp; Instrument <span style="display:inline-block;min-width:160px;border-bottom:1px solid #111827"></span></p>
<table class="saisie"><thead><tr><th style="text-align:left">Caractéristique</th><th>Nominal</th><th>Mini</th><th>Maxi</th>${entetesPieces}<th>OK</th></tr></thead><tbody>${lignes
      .map(
        (c) =>
          `<tr><td>${echapper(c.caracteristique)}</td><td class="num">${echapper(c.nominal)}</td><td class="num">${echapper(c.mini)}</td><td class="num">${echapper(c.maxi)}</td>${mesures}<td style="text-align:center"><span class="case"></span></td></tr>`,
      )
      .join("")}</tbody></table>
<p>Décision : <span class="case"></span> Conforme &nbsp;&nbsp; <span class="case"></span> Non conforme — à signaler à la borne (pièces rebutées) et au responsable.</p>
<div class="signature"><div><strong>Contrôleur</strong><div class="cadre"></div></div><div><strong>Date et signature</strong><div class="cadre"></div></div></div>`,
  );
}

/**
 * Les cotes d'un modèle de contrôle qualité ERPNext (`Quality Inspection
 * Template`, table `item_quality_inspection_parameter`). Une valeur attendue
 * en texte (« sans bavure ») devient le nominal ; mini et maxi restent vides.
 */
export function cotesDuModele(parametres: readonly Record<string, unknown>[]): CoteAControler[] {
  const t = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  const n = (v: unknown) => {
    const x = Number(v);
    return v === null || v === undefined || v === "" || !Number.isFinite(x) ? "" : x.toLocaleString("fr-FR", { maximumFractionDigits: 4 });
  };
  return parametres
    .map((p) => {
      const numerique = Number(p.numeric) === 1;
      const mini = numerique ? n(p.min_value) : "";
      const maxi = numerique ? n(p.max_value) : "";
      const milieu =
        numerique && mini && maxi ? ((Number(p.min_value) + Number(p.max_value)) / 2).toLocaleString("fr-FR", { maximumFractionDigits: 4 }) : "";
      return { caracteristique: t(p.specification), nominal: numerique ? milieu : t(p.value), mini, maxi };
    })
    .filter((c) => c.caracteristique);
}
