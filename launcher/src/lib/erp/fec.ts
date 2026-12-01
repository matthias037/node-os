import { listerDocuments, type DocumentFrappe } from "@/lib/erp/api";
import { premierSiren } from "@/lib/facturation-electronique/identifiants";

/**
 * Export du Fichier des Écritures Comptables (FEC).
 *
 * ── Ce que la loi demande ───────────────────────────────────────────────────
 *
 * Toute entreprise tenant sa comptabilité de façon informatisée doit pouvoir
 * remettre à l'administration, sur demande, un fichier normalisé de ses
 * écritures — dix-huit colonnes, dans cet ordre, une ligne par ligne
 * d'écriture. Le format est fixé par l'article A. 47 A-1 du livre des
 * procédures fiscales.
 *
 * Ne pas pouvoir le produire expose à une amende et, dans les cas les plus
 * lourds, au rejet de la comptabilité. C'est la seule raison d'être de ce
 * fichier : ce n'est pas un export de confort, c'est une obligation.
 *
 * ── Relu contre le texte le 21/10/2026 ──────────────────────────────────────
 *
 * Quatre exigences de l'article n'étaient pas tenues :
 *   • « les écritures sont classées par ordre chronologique de VALIDATION » —
 *     le fichier suivait la date comptable ;
 *   • EcritureNum est « le numéro sur une séquence CONTINUE » — il portait le
 *     numéro de la pièce ERPNext (ACC-SINV-2026-00104), qui va dans PieceRef ;
 *   • « il comprend les écritures de reprise des soldes de l'exercice
 *     antérieur », qui portent « les premiers numéros » — ERPNext ne passe
 *     aucune écriture d'à-nouveaux : elles sont reconstituées ici ;
 *   • la lecture par tranches triait sur la seule date : à date égale, l'ordre
 *     n'est pas garanti d'une tranche à l'autre, et une ligne pouvait sortir
 *     deux fois pendant qu'une autre manquait — sans que rien ne se voie.
 * Et le montant en devise reprenait le montant en euros.
 *
 * ── Pourquoi la construction se fait dans le NAVIGATEUR ─────────────────────
 *
 * Les écritures sont lues avec la session du client, exactement comme le reste
 * des écrans. Une génération côté serveur devrait emprunter la clé de service —
 * qui ignore les permissions d'ERPNext — et un export comptable est précisément
 * ce qu'il ne faut pas rendre accessible en contournant les droits.
 *
 * ── Ce que ce fichier ne fait pas ───────────────────────────────────────────
 *
 * Il n'audite pas la comptabilité : il transcrit ce qu'ERPNext contient. Il
 * CONTRÔLE en revanche le fichier qu'il produit (`controlerFec`) et refuse de
 * livrer un fichier que l'administration rejetterait. La colonne de lettrage
 * est laissée vide, ERPNext ne stockant pas de code de lettrage exploitable.
 */

/** Les dix-huit colonnes, dans l'ordre imposé. */
export const COLONNES_FEC = [
  "JournalCode",
  "JournalLib",
  "EcritureNum",
  "EcritureDate",
  "CompteNum",
  "CompteLib",
  "CompAuxNum",
  "CompAuxLib",
  "PieceRef",
  "PieceDate",
  "EcritureLib",
  "Debit",
  "Credit",
  "EcritureLet",
  "DateLet",
  "ValidDate",
  "Montantdevise",
  "Idevise",
] as const;

/**
 * Journal déduit du type de pièce ERPNext.
 *
 * ERPNext n'a pas de notion de journal : il a des types de pièces. La
 * correspondance ci-dessous est celle qu'un expert-comptable français attend.
 * Un type inconnu tombe en « OD » (opérations diverses) — la catégorie qui
 * existe précisément pour cela, plutôt qu'un code inventé qui ferait rejeter
 * le fichier.
 */
const JOURNAUX: Record<string, { code: string; libelle: string }> = {
  "Sales Invoice": { code: "VE", libelle: "Ventes" },
  "Purchase Invoice": { code: "AC", libelle: "Achats" },
  "Payment Entry": { code: "BQ", libelle: "Banque" },
  "Journal Entry": { code: "OD", libelle: "Opérations diverses" },
  "Stock Entry": { code: "OD", libelle: "Opérations diverses" },
  "Delivery Note": { code: "OD", libelle: "Opérations diverses" },
  "Purchase Receipt": { code: "OD", libelle: "Opérations diverses" },
  "Expense Claim": { code: "OD", libelle: "Opérations diverses" },
};

/** Les à-nouveaux : reconstitués, ou passés dans ERPNext comme « ouverture ». */
const A_NOUVEAUX = { code: "AN", libelle: "À nouveaux" };

function journalDe(e: DocumentFrappe): { code: string; libelle: string } {
  // Une facture ou une écriture d'OUVERTURE (« Is Opening » dans ERPNext) est
  // une reprise de solde, quel que soit son type de pièce.
  if (String(e.is_opening ?? "") === "Yes") return A_NOUVEAUX;
  return JOURNAUX[String(e.voucher_type ?? "")] ?? { code: "OD", libelle: "Opérations diverses" };
}

/** `2026-08-31` → `20260831`. Le format n'admet aucun séparateur. */
function dateFec(valeur: unknown): string {
  const texte = String(valeur ?? "");
  const jour = texte.slice(0, 10).replaceAll("-", "");
  return /^\d{8}$/.test(jour) ? jour : "";
}

/** `2026-01-01` → `2025-12-31` (en temps universel : aucun fuseau ne s'en mêle). */
export function veille(jour: string): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Montants en CENTIMES entiers : additionner des flottants (0,1 + 0,2) donne
 * des écritures déséquilibrées d'un millionième, que le contrôle de
 * l'administration voit et que l'œil ne voit pas.
 */
function centimes(valeur: unknown): number {
  const nombre = typeof valeur === "number" ? valeur : Number(valeur) || 0;
  return Math.round(nombre * 100);
}

/**
 * Montant à la française : virgule décimale, deux décimales, pas de séparateur
 * de milliers. `123450` centimes → `1234,50`.
 */
function montantFec(cts: number): string {
  const signe = cts < 0 ? "-" : "";
  const abs = Math.abs(cts);
  return `${signe}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Neutralise ce qui casserait le fichier.
 *
 * Le séparateur est la tabulation : une tabulation ou un saut de ligne présent
 * dans un libellé décalerait toutes les colonnes suivantes de la ligne, et le
 * fichier serait rejeté sans que rien n'indique où.
 */
function texteFec(valeur: unknown): string {
  return String(valeur ?? "")
    .replace(/[\t\r\n]+/g, " ")
    .trim();
}

/**
 * Numéro de compte tel que le format l'attend : ses trois premiers caractères
 * doivent être ceux du plan comptable. Le plan d'ERPNext porte des comptes de
 * deux chiffres (« 37 - Stocks de marchandises ») : complétés à droite par des
 * zéros, ils restent dans leur classe (« 370 »).
 */
export function numeroCompteFec(numero: string): string {
  const n = texteFec(numero).replace(/\s+/g, "");
  return n && n.length < 3 ? n.padEnd(3, "0") : n;
}

/**
 * Libellé de l'écriture (colonne EcritureLib).
 *
 * ERPNext remplit `remarks` avec « Aucune Remarque » quand rien n'a été saisi —
 * un texte de remplissage, pas un libellé. On retombe alors sur le journal et
 * le tiers, qui décrivent réellement la ligne : « Ventes — Cabinet Lambert ».
 */
function libelleEcriture(e: DocumentFrappe): string {
  const remarque = texteFec(e.remarks);
  const vide = !remarque || /^(aucune remarque|no remarks)$/i.test(remarque);
  if (!vide) return remarque;

  const journal = journalDe(e).libelle;
  const tiers = texteFec(e.party);
  return tiers ? `${journal} — ${tiers}` : `${journal} ${texteFec(e.voucher_no)}`;
}

export interface CompteFec {
  numero: string;
  libelle: string;
  /** Compte de BILAN (classes 1 à 5) : son solde se reprend d'un exercice à l'autre. */
  bilan: boolean;
}

/** Une ligne du fichier, colonnes dans l'ordre de `COLONNES_FEC`. */
export type LigneFec = string[];

export interface EntreesFec {
  debut: string;
  fin: string;
  /** Début de l'exercice précédent : son résultat va en 120/129, les plus anciens en 110/119. */
  debutPrecedent: string;
  /** Devise de la société : le montant en devise n'est renseigné qu'en dehors d'elle. */
  devise: string;
  comptes: Map<string, CompteFec>;
  /** Lignes du grand livre de la période, non annulées. */
  ecritures: DocumentFrappe[];
  /** Soldes par compte et par tiers avant `debutPrecedent` (sum(debit), sum(credit)). */
  soldesAnciens: DocumentFrappe[];
  /** Soldes par compte et par tiers de l'exercice précédent. */
  soldesPrecedent: DocumentFrappe[];
}

/** Libellé d'un compte de capitaux propres, pris dans le plan du client s'il l'a. */
function compteResultat(comptes: Map<string, CompteFec>, numero: string, defaut: string): { numero: string; libelle: string } {
  for (const c of comptes.values()) {
    if (numeroCompteFec(c.numero) === numero) return { numero, libelle: c.libelle };
  }
  return { numero, libelle: defaut };
}

/**
 * L'écriture de reprise des soldes, au premier jour de l'exercice.
 *
 * ERPNext ne passe pas d'à-nouveaux : il recalcule les soldes à la demande.
 * Elle se reconstitue donc ainsi :
 *   • chaque compte de BILAN reprend son solde, tiers par tiers (un client
 *     garde ce qu'il doit) ;
 *   • les comptes de GESTION n'ont pas de solde d'ouverture : leur cumul non
 *     clôturé est un résultat. Celui de l'exercice précédent va en 120
 *     (bénéfice) ou 129 (perte), les plus anciens en report à nouveau 110/119 —
 *     la situation d'avant l'assemblée qui les affecte, la seule qu'ERPNext
 *     connaisse. Une société qui clôture dans ERPNext (« Period Closing
 *     Voucher ») a ces comptes déjà soldés : rien ne s'ajoute.
 * Par construction, l'écriture est équilibrée.
 */
function aNouveaux(entrees: EntreesFec): LigneFec[] {
  const { comptes, debut } = entrees;
  const bilan = new Map<string, { compte: string; tiers: string; cts: number }>();
  let resultatAncien = 0;
  let resultatPrecedent = 0;

  const verser = (soldes: DocumentFrappe[], precedent: boolean) => {
    for (const s of soldes) {
      const cts = centimes(s.debit) - centimes(s.credit);
      if (!cts) continue;
      const compte = String(s.account ?? "");
      if (comptes.get(compte)?.bilan) {
        const tiers = texteFec(s.party);
        const cle = `${compte}\u0000${tiers}`;
        const deja = bilan.get(cle);
        if (deja) deja.cts += cts;
        else bilan.set(cle, { compte, tiers, cts });
      } else if (precedent) {
        resultatPrecedent += cts;
      } else {
        resultatAncien += cts;
      }
    }
  };
  verser(entrees.soldesAnciens, false);
  verser(entrees.soldesPrecedent, true);

  const jour = dateFec(debut);
  const libelle = `Reprise des soldes au ${debut.slice(8, 10)}/${debut.slice(5, 7)}/${debut.slice(0, 4)}`;
  const ligne = (numero: string, compteLib: string, tiers: string, cts: number): LigneFec => [
    A_NOUVEAUX.code,
    A_NOUVEAUX.libelle,
    "", // numéroté avec les autres
    jour,
    numero,
    compteLib,
    tiers,
    tiers,
    `AN${jour}`,
    jour,
    libelle,
    montantFec(cts > 0 ? cts : 0),
    montantFec(cts < 0 ? -cts : 0),
    "",
    "",
    jour,
    "",
    "",
  ];

  const lignes: LigneFec[] = [];
  const tries = [...bilan.values()].sort(
    (a, b) =>
      numeroCompteFec(comptes.get(a.compte)?.numero ?? "").localeCompare(numeroCompteFec(comptes.get(b.compte)?.numero ?? "")) ||
      a.tiers.localeCompare(b.tiers),
  );
  for (const s of tries) {
    if (!s.cts) continue;
    const c = comptes.get(s.compte);
    lignes.push(ligne(numeroCompteFec(c?.numero ?? ""), texteFec(c?.libelle ?? s.compte), s.tiers, s.cts));
  }
  if (resultatPrecedent) {
    // Un solde CRÉDITEUR des comptes de gestion est un bénéfice.
    const r =
      resultatPrecedent < 0
        ? compteResultat(comptes, "120", "Résultat de l'exercice - bénéfice")
        : compteResultat(comptes, "129", "Résultat de l'exercice - perte");
    lignes.push(ligne(r.numero, r.libelle, "", resultatPrecedent));
  }
  if (resultatAncien) {
    const r =
      resultatAncien < 0
        ? compteResultat(comptes, "110", "Report à nouveau - solde créditeur")
        : compteResultat(comptes, "119", "Report à nouveau - solde débiteur");
    lignes.push(ligne(r.numero, r.libelle, "", resultatAncien));
  }
  return lignes;
}

/**
 * Les lignes du fichier, sans l'en-tête — fonction PURE, éprouvée par
 * `tests/fec.test.mts` sans Frappe.
 *
 * Une ÉCRITURE est une pièce à une date : ses lignes se suivent, portent le
 * même numéro, et s'équilibrent. Les écritures se suivent dans l'ordre de leur
 * validation (création de la ligne du grand livre dans ERPNext) et sont
 * numérotées 1, 2, 3… après les à-nouveaux, qui prennent le numéro 1.
 */
export function lignesFec(entrees: EntreesFec): LigneFec[] {
  const groupes = new Map<string, DocumentFrappe[]>();
  for (const e of entrees.ecritures) {
    const cle = `${e.voucher_type}\u0000${e.voucher_no}\u0000${String(e.posting_date ?? "").slice(0, 10)}`;
    const g = groupes.get(cle);
    if (g) g.push(e);
    else groupes.set(cle, [e]);
  }

  const validation = (g: DocumentFrappe[]) => g.reduce((m, e) => (String(e.creation) < m ? String(e.creation) : m), String(g[0]!.creation));
  const ordonnees = [...groupes.entries()]
    .map(([cle, g]) => ({ cle, g, valide: validation(g), date: String(g[0]!.posting_date ?? "") }))
    .sort((a, b) => (a.valide < b.valide ? -1 : a.valide > b.valide ? 1 : a.date.localeCompare(b.date) || a.cle.localeCompare(b.cle)));

  const sortie: LigneFec[] = [];
  let numero = 0;

  const ouverture = aNouveaux(entrees);
  if (ouverture.length) {
    numero += 1;
    for (const l of ouverture) {
      l[2] = String(numero);
      sortie.push(l);
    }
  }

  for (const { g, valide } of ordonnees) {
    numero += 1;
    for (const e of g) {
      const journal = journalDe(e);
      const compte = entrees.comptes.get(String(e.account ?? ""));
      // Un montant négatif n'existe pas dans le format : il change de colonne.
      const debit = Math.max(centimes(e.debit), 0) + Math.max(-centimes(e.credit), 0);
      const credit = Math.max(centimes(e.credit), 0) + Math.max(-centimes(e.debit), 0);
      const tiers = texteFec(e.party);
      const devise = texteFec(e.transaction_currency);
      const enDevise = Boolean(devise) && devise !== entrees.devise;
      const montantDevise = Math.abs(centimes(e.debit_in_transaction_currency) - centimes(e.credit_in_transaction_currency));

      sortie.push([
        journal.code,
        journal.libelle,
        String(numero),
        dateFec(e.posting_date),
        // Le numéro vient de la fiche du compte, jamais d'un découpage du nom
        // affiché : « 4111 - Clients - Ventes de biens ou de prestations - NT »
        // se découperait mal, et le suffixe de société n'a rien à faire ici.
        numeroCompteFec(compte?.numero ?? ""),
        texteFec(compte?.libelle ?? e.account),
        tiers,
        tiers,
        texteFec(e.voucher_no),
        dateFec(e.posting_date),
        libelleEcriture(e),
        montantFec(debit),
        montantFec(credit),
        // Lettrage : ERPNext ne stocke pas de code de lettrage exploitable.
        "",
        "",
        dateFec(valide),
        // Montant en devise : celui de la TRANSACTION, renseigné seulement
        // quand elle n'est pas dans la devise de la société.
        enDevise ? montantFec(montantDevise) : "",
        enDevise ? devise : "",
      ]);
    }
  }
  return sortie;
}

export interface AnomalieFec {
  ligne: number;
  message: string;
}

/**
 * Les contrôles que fait l'outil de l'administration (Test Compta Demat), sur
 * le fichier tel qu'il partira : un fichier qui y échoue n'est pas livré.
 */
export function controlerFec(lignes: LigneFec[], debut: string, fin: string): AnomalieFec[] {
  const anomalies: AnomalieFec[] = [];
  const d = dateFec(debut);
  const f = dateFec(fin);
  const soldes = new Map<string, { premiere: number; cts: number }>();
  let precedent = 0;
  const vus = new Set<string>();

  lignes.forEach((l, i) => {
    const n = i + 2; // l'en-tête est la ligne 1
    if (l.length !== COLONNES_FEC.length) anomalies.push({ ligne: n, message: `${l.length} colonnes au lieu de 18` });
    const [journal, , num, date, compte, compteLib, , , piece, pieceDate, lib, debit, credit, , , valid] = l;
    if (!journal || !num || !piece || !lib || !compteLib) anomalies.push({ ligne: n, message: "zone obligatoire vide" });
    if (!/^[0-9]{3}/.test(compte ?? "")) anomalies.push({ ligne: n, message: `compte « ${compteLib} » sans numéro du plan comptable` });
    if (!/^\d{8}$/.test(date ?? "") || !/^\d{8}$/.test(pieceDate ?? "") || !/^\d{8}$/.test(valid ?? ""))
      anomalies.push({ ligne: n, message: "date absente ou mal formée" });
    else if (date! < d || date! > f) anomalies.push({ ligne: n, message: `écriture du ${date} hors de l'exercice` });
    if (!/^\d+,\d{2}$/.test(debit ?? "") || !/^\d+,\d{2}$/.test(credit ?? "")) anomalies.push({ ligne: n, message: "montant mal formé" });

    // Numérotation continue, lignes d'une même écriture contiguës.
    const numero = Number(num);
    if (numero !== precedent) {
      if (numero !== precedent + 1 || vus.has(num!)) anomalies.push({ ligne: n, message: `numéro d'écriture ${num} hors séquence` });
      vus.add(num!);
      precedent = numero;
    }
    const s = soldes.get(num!) ?? { premiere: n, cts: 0 };
    s.cts += centimes(String(debit).replace(",", ".")) - centimes(String(credit).replace(",", "."));
    soldes.set(num!, s);
  });

  for (const [num, s] of soldes) {
    if (s.cts !== 0) anomalies.push({ ligne: s.premiere, message: `écriture ${num} déséquilibrée de ${montantFec(s.cts)} €` });
  }
  return anomalies;
}

/** En-tête, tabulations, fin de ligne finale (certains outils rejettent un fichier sans elle). */
export function serialiserFec(lignes: LigneFec[]): string {
  return [COLONNES_FEC.join("\t"), ...lignes.map((l) => l.join("\t"))].join("\r\n") + "\r\n";
}

export interface OptionsFec {
  debut: string;
  fin: string;
  /** Début de l'exercice précédent (sinon : un an avant `debut`). */
  debutPrecedent?: string;
  /** La société exportée : un FEC est celui d'UNE entreprise, d'un SIREN. */
  societe: string;
  devise?: string;
  /** Numéro, libellé et nature par nom complet de compte ERPNext. */
  comptes: Map<string, CompteFec>;
  /** Progression, pour un export qui dure. */
  onProgres?: (lignes: number) => void;
}

/**
 * Lit tout, par tranches, dans un ordre TOTAL.
 *
 * ⚠️  La pagination n'est pas une optimisation : `get_list` plafonne les
 *     résultats, et un export tronqué en silence serait pire que pas d'export
 *     du tout. Et l'ordre doit finir par une clé unique : à valeur égale, la
 *     base ne garantit pas le même ordre d'une tranche à l'autre.
 */
async function toutLire(
  doctype: string,
  options: Omit<Parameters<typeof listerDocuments>[1], "limite" | "depart">,
  onProgres?: (n: number) => void,
): Promise<DocumentFrappe[]> {
  const PAGE = 500;
  const tout: DocumentFrappe[] = [];
  for (let depart = 0; ; depart += PAGE) {
    const page = await listerDocuments(doctype, { ...options, limite: PAGE, depart });
    tout.push(...page);
    onProgres?.(tout.length);
    if (page.length < PAGE) break;
    // Garde-fou : au-delà, c'est une boucle, pas une comptabilité.
    if (depart > 2_000_000) throw new Error("Lecture interrompue : plus de deux millions de lignes.");
  }
  return tout;
}

/** Soldes par compte et par tiers sur une plage de dates (bornes incluses). */
function soldes(societe: string, filtreDate: unknown): Promise<DocumentFrappe[]> {
  return toutLire("GL Entry", {
    champs: ["account", "party_type", "party", "sum(debit) as debit", "sum(credit) as credit"],
    filtres: { company: societe, is_cancelled: 0, posting_date: filtreDate },
    groupePar: "account, party_type, party",
    ordre: "account asc, party_type asc, party asc",
  });
}

/** Construit le fichier, le contrôle, et dit ce qui l'empêcherait d'être reçu. */
export async function construireFec(
  options: OptionsFec,
): Promise<{ contenu: string; ecritures: number; anomalies: AnomalieFec[] }> {
  const debutPrecedent =
    options.debutPrecedent ?? `${Number(options.debut.slice(0, 4)) - 1}${options.debut.slice(4)}`;

  const ecritures = await toutLire(
    "GL Entry",
    {
      champs: [
        "posting_date",
        "account",
        "party_type",
        "party",
        "voucher_type",
        "voucher_no",
        "debit",
        "credit",
        "remarks",
        "creation",
        "is_opening",
        "transaction_currency",
        "debit_in_transaction_currency",
        "credit_in_transaction_currency",
      ],
      filtres: {
        company: options.societe,
        posting_date: ["between", [options.debut, options.fin]],
        // Une écriture annulée reste en base avec son inverse ; ERPNext marque
        // les deux, et aucune n'a d'effet comptable.
        is_cancelled: 0,
      },
      ordre: "creation asc, name asc",
    },
    options.onProgres,
  );

  const [soldesAnciens, soldesPrecedent] = await Promise.all([
    soldes(options.societe, ["<", debutPrecedent]),
    soldes(options.societe, ["between", [debutPrecedent, veille(options.debut)]]),
  ]);

  const lignes = lignesFec({
    debut: options.debut,
    fin: options.fin,
    debutPrecedent,
    devise: options.devise ?? "EUR",
    comptes: options.comptes,
    ecritures,
    soldesAnciens,
    soldesPrecedent,
  });
  const numeros = new Set(lignes.map((l) => l[2]));
  return {
    contenu: serialiserFec(lignes),
    ecritures: numeros.size,
    anomalies: controlerFec(lignes, options.debut, options.fin),
  };
}

/**
 * Nom réglementaire du fichier : `<SIREN>FEC<AAAAMMJJ>.txt`, où la date est
 * celle de la CLÔTURE de l'exercice.
 *
 * Le SIREN vient de la fiche société (champ SIREN), à défaut du numéro de TVA
 * intracommunautaire (`FR` + clé + les neuf chiffres). Sans l'un ni l'autre,
 * `SIREN` reste littéral dans le nom : un fichier nommé approximativement se
 * renomme en trois secondes, alors qu'un fichier introuvable ne se produit pas.
 */
export function nomFichierFec(identifiants: { siren?: string | null; tvaIntracom?: string | null }, fin: string): string {
  const siren = premierSiren({ siren: identifiants.siren, siret: identifiants.siren, tvaIntracom: identifiants.tvaIntracom }) ?? "SIREN";
  return `${siren}FEC${dateFec(fin)}.txt`;
}
