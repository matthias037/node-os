/**
 * Les documents de l'ERP : ceux qu'on JOINT (un plan, un certificat matière,
 * une photo) et ceux qu'on CRÉE depuis un modèle (une fiche suiveuse, un PV de
 * contrôle, un certificat de conformité, une étiquette de lot).
 *
 * « rajoute la possibilité de pouvoir mettre des documents et en créer »
 * (Matthias, 16/10/2026).
 *
 * PUR : ni réseau ni navigateur. Les modèles rendent une page HTML complète,
 * style EN LIGNE — Frappe la convertit en PDF et bloque toute ressource
 * extérieure (`api.ts › pdfDepuisHtml`). Tout ce qui vient d'une saisie est
 * échappé : une désignation « <script> » reste du texte.
 */

// ════════════════════════════════════════════════════════════════════════════
// LES CATÉGORIES D'UN DOCUMENT JOINT
// ════════════════════════════════════════════════════════════════════════════

export const CATEGORIES = {
  plan: "Plan",
  programme: "Programme CN",
  "certificat-matiere": "Certificat matière",
  "pv-controle": "PV de contrôle",
  "certificat-conformite": "Certificat de conformité",
  "qualification-soudure": "Qualification soudure",
  "fiche-technique": "Fiche technique",
  analyse: "Analyse / bulletin",
  notice: "Notice",
  "fiche-suiveuse": "Fiche suiveuse",
  etiquette: "Étiquette",
  photo: "Photo",
  // La carrosserie (17/10/2026).
  "photo-avant": "Photo avant réparation",
  "photo-apres": "Photo après réparation",
  "rapport-expertise": "Rapport d'expertise",
  "carte-grise": "Carte grise",
  constat: "Constat amiable",
  "ordre-reparation": "Ordre de réparation",
  "cession-creance": "Cession de créance",
  "pv-restitution": "PV de restitution",
  // La carrosserie industrielle (17/10/2026).
  "pv-pesee": "PV de pesée",
  "declaration-ce": "Déclaration CE de conformité",
  "pv-livraison": "PV de livraison",
  autre: "Autre",
} as const;
export type CategorieDocument = keyof typeof CATEGORIES;

export function estUneCategorie(v: unknown): v is CategorieDocument {
  return typeof v === "string" && Object.hasOwn(CATEGORIES, v);
}

export function libelleCategorie(v: unknown): string {
  return estUneCategorie(v) ? CATEGORIES[v] : "Document";
}

/**
 * Les catégories proposées : celles du métier d'abord (`ProfilIndustriel.documents`),
 * puis les autres — rien n'est interdit, l'ordre seul change.
 */
export function categoriesProposees(duMetier: readonly string[] = []): CategorieDocument[] {
  const tete = duMetier.filter(estUneCategorie);
  const reste = (Object.keys(CATEGORIES) as CategorieDocument[]).filter((c) => !tete.includes(c));
  return [...tete, ...reste];
}

/** Ce que Frappe accepte par défaut (`max_file_size`, 10 Mo) — dit AVANT d'envoyer. */
export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024;

export function tailleLisible(octets: number): string {
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / 1024 / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
}

/** Un nom de fichier sans ce que Frappe ou le disque refuseraient. */
export function nomDeFichier(base: string, extension = "pdf"): string {
  const propre = base
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${propre || "document"}.${extension}`;
}

// ════════════════════════════════════════════════════════════════════════════
// LES MODÈLES
// ════════════════════════════════════════════════════════════════════════════

export type ModeleId = "fiche-suiveuse" | "pv-controle" | "certificat-conformite" | "etiquette-lot" | "document-libre";

export interface LigneOperation {
  fiche: string;
  operation: string;
  poste: string;
  minutes: number;
}

export interface LigneCote {
  caracteristique: string;
  nominal: string;
  mini: string;
  maxi: string;
  mesure: string;
}

/** Tout ce qu'un modèle peut afficher — chaque modèle en prend une partie. */
export interface DonneesDocument {
  titre: string;
  entreprise: string;
  date: string;
  reference: string;
  article: string;
  designation: string;
  quantite: string;
  client: string;
  commande: string;
  livraison: string;
  lot: string;
  dateLimite: string;
  signataire: string;
  texte: string;
  operations: LigneOperation[];
  matiere: { article: string; quantite: string }[];
  cotes: LigneCote[];
}

export function donneesVides(): DonneesDocument {
  return {
    titre: "",
    entreprise: "",
    date: "",
    reference: "",
    article: "",
    designation: "",
    quantite: "",
    client: "",
    commande: "",
    livraison: "",
    lot: "",
    dateLimite: "",
    signataire: "",
    texte: "",
    operations: [],
    matiere: [],
    cotes: [],
  };
}

export type CleSaisie = Exclude<keyof DonneesDocument, "operations" | "matiere" | "cotes">;

export interface Modele {
  id: ModeleId;
  libelle: string;
  description: string;
  /** Les fiches où il se propose, par doctype. `null` : partout. */
  pour: readonly string[] | null;
  categorie: CategorieDocument;
  orientation: "Portrait" | "Landscape";
  /** Les champs que la personne relit et corrige avant de créer. */
  champs: readonly { cle: CleSaisie; libelle: string; zone?: boolean }[];
  /** Le tableau des cotes se saisit (PV de contrôle). */
  cotes?: boolean;
}

export const MODELES: readonly Modele[] = [
  {
    id: "fiche-suiveuse",
    libelle: "Fiche suiveuse",
    description: "Accompagne les pièces dans l'atelier : opérations, postes, numéros à taper à la borne.",
    pour: ["Work Order"],
    categorie: "fiche-suiveuse",
    orientation: "Portrait",
    champs: [
      { cle: "reference", libelle: "Ordre" },
      { cle: "designation", libelle: "Pièce" },
      { cle: "quantite", libelle: "Quantité" },
      { cle: "client", libelle: "Client" },
      { cle: "livraison", libelle: "À livrer le" },
      { cle: "texte", libelle: "Consignes", zone: true },
    ],
  },
  {
    id: "pv-controle",
    libelle: "PV de contrôle",
    description: "Le relevé des cotes, conforme ou non, signé — à joindre au lot ou à envoyer au client.",
    pour: ["Job Card", "Work Order", "Batch", "Purchase Receipt", "Delivery Note"],
    categorie: "pv-controle",
    orientation: "Portrait",
    cotes: true,
    champs: [
      { cle: "reference", libelle: "Référence" },
      { cle: "designation", libelle: "Pièce" },
      { cle: "lot", libelle: "Lot / série" },
      { cle: "quantite", libelle: "Pièces contrôlées" },
      { cle: "signataire", libelle: "Contrôleur" },
      { cle: "texte", libelle: "Observations", zone: true },
    ],
  },
  {
    id: "certificat-conformite",
    libelle: "Certificat de conformité",
    description: "Atteste au client que les pièces livrées sont conformes à sa commande.",
    pour: ["Work Order", "Delivery Note", "Sales Order", "Batch"],
    categorie: "certificat-conformite",
    orientation: "Portrait",
    champs: [
      { cle: "client", libelle: "Client" },
      { cle: "commande", libelle: "Commande du client" },
      { cle: "designation", libelle: "Pièce" },
      { cle: "quantite", libelle: "Quantité" },
      { cle: "lot", libelle: "Lots / séries" },
      { cle: "texte", libelle: "Déclaration", zone: true },
      { cle: "signataire", libelle: "Signataire" },
    ],
  },
  {
    id: "etiquette-lot",
    libelle: "Étiquette de lot",
    description: "À coller sur le bac ou le carton : pièce, lot, quantité, dates.",
    pour: ["Work Order", "Batch", "Purchase Receipt"],
    categorie: "etiquette",
    orientation: "Landscape",
    champs: [
      { cle: "designation", libelle: "Pièce" },
      { cle: "article", libelle: "Référence" },
      { cle: "lot", libelle: "Lot" },
      { cle: "quantite", libelle: "Quantité" },
      { cle: "date", libelle: "Fabriqué le" },
      { cle: "dateLimite", libelle: "Date limite" },
    ],
  },
  {
    id: "document-libre",
    libelle: "Document libre",
    description: "Une note, une consigne, un compte rendu — rangé avec la fiche.",
    pour: null,
    categorie: "autre",
    orientation: "Portrait",
    champs: [
      { cle: "titre", libelle: "Titre" },
      { cle: "texte", libelle: "Texte", zone: true },
      { cle: "signataire", libelle: "Rédigé par" },
    ],
  },
];

/** Les modèles proposés sur une fiche : ceux du métier d'abord. */
export function modelesPour(doctype: string, duMetier: readonly string[] = []): Modele[] {
  const possibles = MODELES.filter((m) => m.pour === null || m.pour.includes(doctype));
  const rang = (m: Modele) => {
    const i = duMetier.indexOf(m.id);
    return i === -1 ? 100 + MODELES.indexOf(m) : i;
  };
  return [...possibles].sort((a, b) => rang(a) - rang(b));
}

export function modeleDe(id: unknown): Modele | undefined {
  return MODELES.find((m) => m.id === id);
}

// ── Les cotes ───────────────────────────────────────────────────────────────

function valeur(v: string): number | null {
  const t = v.trim().replace(",", ".").replace(/\s/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Une cote est-elle dans sa tolérance ? `null` quand on ne peut pas le dire
 * (mesure non saisie, ou bornes absentes) — jamais « conforme » par défaut.
 */
export function conformiteDeCote(c: LigneCote): boolean | null {
  const m = valeur(c.mesure);
  const mini = valeur(c.mini);
  const maxi = valeur(c.maxi);
  if (m === null || (mini === null && maxi === null)) return null;
  if (mini !== null && m < mini - 1e-12) return false;
  if (maxi !== null && m > maxi + 1e-12) return false;
  return true;
}

/** Le verdict d'un PV : une cote hors tolérance suffit ; une cote non jugée laisse « à compléter ». */
export function verdictDesCotes(cotes: readonly LigneCote[]): "conforme" | "non-conforme" | "incomplet" | "vide" {
  const remplies = cotes.filter((c) => c.caracteristique.trim() || c.mesure.trim());
  if (remplies.length === 0) return "vide";
  const avis = remplies.map(conformiteDeCote);
  if (avis.includes(false)) return "non-conforme";
  if (avis.includes(null)) return "incomplet";
  return "conforme";
}

// ════════════════════════════════════════════════════════════════════════════
// LE RENDU
// ════════════════════════════════════════════════════════════════════════════

export function echapper(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function paragraphes(texte: string): string {
  return texte
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${echapper(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Le numéro qu'on tape à la borne : les chiffres de fin, sans les zéros de tête. */
export function numeroDeBorne(fiche: string): string {
  const fin = /(\d+)\s*$/.exec(fiche)?.[1];
  return fin ? fin.replace(/^0+(?=\d)/, "") : fiche;
}

const STYLE = `
  * { box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Arial, sans-serif; color: #111827; font-size: 11pt; margin: 0; padding: 24px 28px; }
  h1 { font-size: 20pt; margin: 0 0 4px; letter-spacing: -0.01em; }
  .sous { color: #6b7280; font-size: 9.5pt; margin: 0 0 18px; }
  .entete { display: table; width: 100%; border-bottom: 3px solid #e11d48; padding-bottom: 10px; margin-bottom: 16px; }
  .entete > div { display: table-cell; vertical-align: bottom; }
  .entete .droite { text-align: right; color: #6b7280; font-size: 9.5pt; }
  .marque { font-weight: 700; font-size: 12pt; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; }
  th { text-align: left; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .06em; color: #6b7280; border-bottom: 1px solid #d1d5db; padding: 6px 6px; }
  td { border-bottom: 1px solid #e5e7eb; padding: 7px 6px; vertical-align: top; }
  .grille td { border: none; padding: 3px 12px 3px 0; }
  .grille td.l { color: #6b7280; width: 32%; }
  .num { text-align: right; white-space: nowrap; }
  .borne { font-size: 20pt; font-weight: 700; letter-spacing: .04em; text-align: center; width: 70px; }
  .ok { color: #047857; font-weight: 700; }
  .ko { color: #b91c1c; font-weight: 700; }
  .nc { color: #6b7280; }
  .verdict { display: inline-block; padding: 6px 14px; border-radius: 6px; font-weight: 700; font-size: 12pt; }
  .verdict.ok { background: #d1fae5; } .verdict.ko { background: #fee2e2; } .verdict.nc { background: #f3f4f6; }
  .signature { margin-top: 28px; display: table; width: 100%; }
  .signature > div { display: table-cell; width: 50%; padding-top: 6px; }
  .cadre { border: 1px solid #d1d5db; height: 70px; margin-top: 6px; border-radius: 4px; }
  .pied { margin-top: 24px; color: #9ca3af; font-size: 8pt; border-top: 1px solid #e5e7eb; padding-top: 6px; }
  .etiquette { border: 2px solid #111827; border-radius: 8px; padding: 18px 22px; }
  .etiquette .lot { font-size: 30pt; font-weight: 800; letter-spacing: .03em; margin: 6px 0 10px; }
  .etiquette .grand { font-size: 15pt; font-weight: 700; }
  p { margin: 0 0 8px; line-height: 1.45; }
`;

function page(titre: string, contenu: string, d: DonneesDocument): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${echapper(titre)}</title><style>${STYLE}</style></head><body>
<div class="entete"><div><div class="marque">${echapper(d.entreprise || "")}</div></div><div class="droite">${echapper(d.date)}${d.reference ? ` · ${echapper(d.reference)}` : ""}</div></div>
${contenu}
<div class="pied">Document établi avec NØDE OS — ${echapper(d.date)}</div>
</body></html>`;
}

function grille(lignes: [string, string][]): string {
  const utiles = lignes.filter(([, v]) => v.trim());
  if (utiles.length === 0) return "";
  return `<table class="grille">${utiles.map(([l, v]) => `<tr><td class="l">${echapper(l)}</td><td>${echapper(v)}</td></tr>`).join("")}</table>`;
}

function signature(d: DonneesDocument, libelle: string): string {
  return `<div class="signature"><div><strong>${echapper(libelle)}</strong><br>${echapper(d.signataire)}</div><div>Signature<div class="cadre"></div></div></div>`;
}

/**
 * Le gabarit commun, pour les documents qu'un écran compose lui-même (les
 * documents à signer d'un dossier de carrosserie, `lib/erp/carrosserie-documents.ts`) :
 * même en-tête, même pied, même style — et le même échappement.
 */
export const gabarit = { page, grille, signature, paragraphes } as const;

export function rendreDocument(modele: ModeleId, d: DonneesDocument): string {
  switch (modele) {
    case "fiche-suiveuse": {
      const ops = d.operations.length
        ? `<table><thead><tr><th>Borne</th><th>Opération</th><th>Poste</th><th class="num">Temps prévu</th><th>Fait le / par</th></tr></thead><tbody>${d.operations
            .map(
              (o) =>
                `<tr><td class="borne">${echapper(numeroDeBorne(o.fiche))}</td><td><strong>${echapper(o.operation)}</strong><br><span class="nc">${echapper(o.fiche)}</span></td><td>${echapper(o.poste)}</td><td class="num">${echapper(dureeCourte(o.minutes))}</td><td></td></tr>`,
            )
            .join("")}</tbody></table>`
        : `<p class="nc">Cet ordre n'a pas encore de fiches de travail : lancez-le pour qu'elles apparaissent.</p>`;
      const mat = d.matiere.length
        ? `<table><thead><tr><th>Matière</th><th class="num">Quantité</th></tr></thead><tbody>${d.matiere.map((m) => `<tr><td>${echapper(m.article)}</td><td class="num">${echapper(m.quantite)}</td></tr>`).join("")}</tbody></table>`
        : "";
      return page(
        `Fiche suiveuse ${d.reference}`,
        `<h1>Fiche suiveuse</h1><p class="sous">À garder avec les pièces jusqu'à la dernière opération. À la borne : tapez le numéro de la colonne « Borne ».</p>
${grille([["Ordre", d.reference], ["Pièce", d.designation], ["Référence", d.article], ["Quantité", d.quantite], ["Client", d.client], ["Commande", d.commande], ["À livrer le", d.livraison]])}
${ops}${mat}${d.texte.trim() ? `<h3>Consignes</h3>${paragraphes(d.texte)}` : ""}`,
        d,
      );
    }
    case "pv-controle": {
      const verdict = verdictDesCotes(d.cotes);
      const libelles = { conforme: ["ok", "CONFORME"], "non-conforme": ["ko", "NON CONFORME"], incomplet: ["nc", "À COMPLÉTER"], vide: ["nc", "AUCUNE COTE RELEVÉE"] } as const;
      const [classe, mot] = libelles[verdict];
      const lignes = d.cotes.filter((c) => c.caracteristique.trim() || c.mesure.trim());
      const tableau = lignes.length
        ? `<table><thead><tr><th>Caractéristique</th><th class="num">Nominal</th><th class="num">Mini</th><th class="num">Maxi</th><th class="num">Mesuré</th><th>Avis</th></tr></thead><tbody>${lignes
            .map((c) => {
              const a = conformiteDeCote(c);
              return `<tr><td>${echapper(c.caracteristique)}</td><td class="num">${echapper(c.nominal)}</td><td class="num">${echapper(c.mini)}</td><td class="num">${echapper(c.maxi)}</td><td class="num"><strong>${echapper(c.mesure)}</strong></td><td class="${a === true ? "ok" : a === false ? "ko" : "nc"}">${a === true ? "Conforme" : a === false ? "Hors tolérance" : "—"}</td></tr>`;
            })
            .join("")}</tbody></table>`
        : "";
      return page(
        `PV de contrôle ${d.reference}`,
        `<h1>Procès-verbal de contrôle</h1><p class="sous">${echapper(d.designation)}</p>
${grille([["Référence", d.reference], ["Pièce", d.designation], ["Article", d.article], ["Lot / série", d.lot], ["Pièces contrôlées", d.quantite], ["Date", d.date]])}
${tableau}<p><span class="verdict ${classe}">${mot}</span></p>${d.texte.trim() ? `<h3>Observations</h3>${paragraphes(d.texte)}` : ""}${signature(d, "Contrôleur")}`,
        d,
      );
    }
    case "certificat-conformite":
      return page(
        `Certificat de conformité ${d.reference}`,
        `<h1>Certificat de conformité</h1><p class="sous">Certificate of conformity</p>
${grille([["Client", d.client], ["Commande du client", d.commande], ["Pièce", d.designation], ["Référence", d.article], ["Quantité", d.quantite], ["Lots / séries", d.lot], ["Notre référence", d.reference]])}
${paragraphes(d.texte || "Nous certifions que les pièces désignées ci-dessus ont été fabriquées et contrôlées conformément à la commande et aux plans du client.")}
${signature(d, "Pour l'entreprise")}`,
        d,
      );
    case "etiquette-lot":
      return page(
        `Étiquette ${d.lot}`,
        `<div class="etiquette"><div class="grand">${echapper(d.designation)}</div><div class="nc">${echapper(d.article)}</div>
<div class="lot">${echapper(d.lot || "—")}</div>
${grille([["Quantité", d.quantite], ["Fabriqué le", d.date], ["Date limite", d.dateLimite], ["Ordre", d.reference]])}</div>`,
        d,
      );
    case "document-libre":
      return page(d.titre || "Document", `<h1>${echapper(d.titre || "Document")}</h1>${paragraphes(d.texte)}${d.signataire.trim() ? `<p class="nc">${echapper(d.signataire)}</p>` : ""}`, d);
  }
}

function dureeCourte(minutes: number): string {
  if (!(minutes > 0)) return "—";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h === 0 ? `${m} min` : `${h} h ${String(m).padStart(2, "0")}`;
}

/** Le nom du PDF créé : le modèle, la référence, la date. */
export function nomDuDocumentCree(modele: Modele, d: DonneesDocument): string {
  const ref = modele.id === "etiquette-lot" ? d.lot || d.reference : modele.id === "document-libre" ? d.titre : d.reference;
  return nomDeFichier(`${modele.libelle} ${ref} ${d.date}`.trim());
}
