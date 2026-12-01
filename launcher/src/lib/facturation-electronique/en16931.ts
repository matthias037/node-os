import {
  SCHEMA_ADRESSE_FR,
  SCHEMA_EMAIL,
  SCHEMA_SIREN,
  adresseFacturation,
  sirenValide,
} from "@/lib/facturation-electronique/identifiants";
import { codeUnite } from "@/lib/facturation-electronique/unites";

/**
 * Une facture au modèle sémantique EN 16931, telle que l'API de SUPER PDP
 * l'attend en JSON (schéma `en_invoice`, référence OpenAPI 1.30.0.beta lue le
 * 17/09/2026).
 *
 * ── Pourquoi du JSON et plus du XML ─────────────────────────────────────────
 *
 * `lib/erp/facturx.ts` fabriquait à la main un XML CII au profil BASIC WL : sans
 * lignes, donc refusé par la réforme, et il aurait encore fallu l'embarquer dans
 * un PDF/A-3 que ni Frappe ni wkhtmltopdf ne savent produire. La plateforme
 * agréée retenue convertit elle-même : `POST /v1.beta/invoices/convert
 * ?from=en16931&to=cii|ubl|factur-x`. Notre travail se réduit donc à ce que
 * nous seuls pouvons faire — dire JUSTE ce que contient la facture — et la
 * syntaxe, ses schematrons et le PDF/A-3 restent l'affaire de celui dont c'est
 * le métier. La même forme revient d'ailleurs en RÉCEPTION (`GET /invoices`,
 * direction `in`) : un seul modèle dans les deux sens.
 *
 * ── Ce module est PUR ───────────────────────────────────────────────────────
 *
 * Il ne lit ni ERPNext ni le réseau : il reçoit une facture déjà décrite
 * (`FactureFE`), dit ce qui empêche de l'envoyer (`controlerFacture`) et la
 * traduit (`versEnInvoice`). C'est ce qui le rend testable sans identifiants,
 * et c'est `depuis-erpnext.ts` qui fait le pont avec un `Sales Invoice`.
 *
 * ⚠️  Le juge de paix reste le validateur de la plateforme
 *     (`POST /v1.beta/validation_reports`), qui applique les schematrons en
 *     vigueur. Ce module vise à ne lui envoyer que des factures qui passent ;
 *     il ne le remplace pas.
 */

/** Catégories de TVA de la norme (UNTDID 5305), telles que l'API les énumère. */
export type CategorieTva = "S" | "Z" | "E" | "AE" | "K" | "G" | "O" | "L" | "M";

/** Ce que la facture vend : la réforme ne traite pas de la même façon. */
export type NatureFacture = "biens" | "services" | "mixte";

export interface AdresseFE {
  ligne1?: string | null;
  ligne2?: string | null;
  codePostal?: string | null;
  ville?: string | null;
  /** ISO 3166-1 alpha-2 — obligatoire dans la norme, sans valeur par défaut. */
  pays: string;
}

export interface PartieFE {
  nom: string;
  siren?: string | null;
  tvaIntracom?: string | null;
  adresse: AdresseFE;
  email?: string | null;
  telephone?: string | null;
  /**
   * Suffixe d'adresse de facturation, quand l'acheteur en a communiqué une
   * (`SIREN_SUFFIXE`). Vide dans l'immense majorité des cas : l'adresse est le
   * SIREN.
   */
  suffixeAdresse?: string | null;
}

export interface LigneFE {
  designation: string;
  description?: string | null;
  /** Référence de l'article chez le vendeur (BT-155). */
  reference?: string | null;
  quantite: number;
  /** Nom de l'unité tel qu'ERPNext le porte ; traduit en code UN/ECE. */
  unite?: string | null;
  /** Prix unitaire net hors taxe, remises de ligne déduites (BT-146). */
  prixUnitaireHT: number;
  /** Montant net hors taxe de la ligne (BT-131). */
  montantHT: number;
  categorieTva: CategorieTva;
  /** Taux en pourcentage : 20, 10, 5.5, 0. */
  tauxTva: number;
}

export interface VentilationFE {
  categorie: CategorieTva;
  taux: number;
  base: number;
  montant: number;
  /** Motif d'exonération (BT-120), exigé dès que la catégorie n'est pas `S`. */
  motif?: string | null;
  /** Code du motif (BT-121), liste VATEX. */
  codeMotif?: string | null;
}

export interface FactureFE {
  numero: string;
  /** `AAAA-MM-JJ`. */
  date: string;
  echeance?: string | null;
  /**
   * Date de livraison des biens ou de fin de la prestation (BT-72).
   *
   * Mention OBLIGATOIRE d'une facture française (CGI, ann. II, art. 242 nonies
   * A) — et, très concrètement, ce qui remplit le bloc de livraison du CII. Vide,
   * ce bloc reste dans le document (le schéma l'exige) et le validateur de la
   * plateforme relève « le document ne doit contenir aucun élément vide » : un
   * simple avertissement, mais qui suffit à lui faire conclure `is_valid: false`.
   * Relevé au premier essai en bac à sable, le 17/09/2026 : aucun échec sur 140
   * contrôles, et pourtant trois factures « invalides » pour ce seul bloc.
   *
   * À défaut, c'est la date de la facture.
   */
  dateLivraison?: string | null;
  /** 380 facture, 381 avoir (UNTDID 1001). */
  type: 380 | 381;
  devise: string;
  nature: NatureFacture;
  vendeur: PartieFE;
  acheteur: PartieFE;
  /**
   * Vrai pour une vente à un particulier. La facture n'est alors PAS acheminée
   * (un particulier n'a pas de plateforme) : la plateforme en extrait seulement
   * les données de déclaration. L'acheteur n'a pas de SIREN à fournir.
   */
  acheteurParticulier?: boolean;
  lignes: LigneFE[];
  ventilation: VentilationFE[];
  totalHT: number;
  totalTva: number;
  totalTTC: number;
  dejaPaye?: number;
  netAPayer: number;
  bonDeCommande?: string | null;
  /** Pour un avoir : la facture qu'il corrige (BT-25). */
  factureOrigine?: { numero: string; date?: string | null } | null;
  conditionsPaiement?: string | null;
  iban?: string | null;
  /**
   * Les trois mentions que le droit commercial français impose sur toute
   * facture entre professionnels, et que les règles de la réforme exigent en
   * notes codées : pénalités de retard (PMD), indemnité de recouvrement (PMT),
   * escompte (AAB). Des valeurs par défaut conformes sont posées si absentes.
   */
  mentions?: { penalites?: string; recouvrement?: string; escompte?: string };
}

/** Mention imposée au vendeur en franchise en base (art. 293 B du CGI). */
export const MOTIF_FRANCHISE = "TVA non applicable, art. 293 B du CGI";
/** Son code dans la liste VATEX. */
export const CODE_FRANCHISE = "VATEX-FR-FRANCHISE";

export const MENTIONS_PAR_DEFAUT = {
  penalites:
    "En cas de retard de paiement, pénalités au taux de trois fois l'intérêt légal.",
  recouvrement:
    "Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 euros.",
  escompte: "Pas d'escompte pour paiement anticipé.",
} as const;

/** Identifiant de spécification (BT-24) d'une facture conforme à la norme. */
export const SPECIFICATION = "urn:cen.eu:en16931:2017";

const CENTIME = 0.005;

/** Deux décimales, point décimal : la norme n'admet ni virgule ni séparateur. */
function montant(valeur: number): string {
  // `+ 0` efface le zéro négatif : « -0.00 » est refusé par les validateurs.
  return (Math.round((valeur + Number.EPSILON) * 100) / 100 + 0).toFixed(2);
}

/** Quantité : jusqu'à quatre décimales, sans zéros de remplissage. */
function quantite(valeur: number): string {
  return String(Math.round(valeur * 10000) / 10000);
}

function taux(valeur: number): string {
  return (Math.round(valeur * 100) / 100).toFixed(2);
}

function proche(a: number, b: number, tolerance = CENTIME): boolean {
  return Math.abs(a - b) <= tolerance + 1e-9;
}

/**
 * Cadre de facturation (BT-23) de la réforme française : la lettre dit ce qui
 * est vendu, le chiffre dit la situation — 1 pour une facture à payer, 2 pour
 * une facture déjà payée à l'émission.
 *
 * ⚠️  Il compte pour la déclaration : les prestations de services déclenchent
 *     une déclaration des ENCAISSEMENTS, pas les ventes de biens. Une facture
 *     « mixte » est admise en B2B, mais la plateforme ne sait pas l'exploiter
 *     pour une vente à un particulier — `controlerFacture` le refuse.
 */
export function cadreDeFacturation(f: Pick<FactureFE, "nature" | "netAPayer" | "totalTTC">): string {
  const lettre = f.nature === "biens" ? "B" : f.nature === "services" ? "S" : "M";
  const soldee = f.totalTTC > 0 && proche(f.netAPayer, 0);
  return `${lettre}${soldee ? 2 : 1}`;
}

/**
 * Ce qui EMPÊCHE d'envoyer cette facture, dit dans la langue de celui qui
 * devra le corriger. Une liste vide vaut feu vert.
 *
 * Tout est contrôlé ICI, avant le réseau : une facture rejetée par la
 * plateforme l'est après avoir été déposée, donc après avoir reçu un statut
 * qu'il faudra expliquer au client. Un refus à l'écran ne coûte rien.
 */
export function controlerFacture(f: FactureFE): string[] {
  const pb: string[] = [];

  if (!f.numero.trim()) pb.push("La facture n'a pas de numéro.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) pb.push("La date de la facture est illisible.");
  if (!/^[A-Z]{3}$/.test(f.devise)) pb.push("La devise de la facture est inconnue.");
  else if (f.devise !== "EUR") {
    // ── Une facture en devise demande une contre-valeur en euros ───────────
    //
    // La norme veut la TVA exprimée dans la devise de COMPTABILISATION, donc en
    // euros pour une entreprise française, en plus du total dans la devise de
    // la facture. Nous ne produisons pas cette contre-valeur (le taux de change
    // d'ERPNext n'est pas repris). Refuser ici, en clair, vaut mieux qu'un rejet
    // de la plateforme que personne ne saurait interpréter.
    pb.push(
      `Cette facture est en ${f.devise}. L'envoi par la plateforme n'est possible qu'en euros pour l'instant : écrivez-nous si vous facturez régulièrement en devise.`,
    );
  }

  if (!f.vendeur.nom.trim()) pb.push("Votre entreprise n'a pas de nom.");
  if (!sirenValide(f.vendeur.siren)) {
    pb.push(
      "Le SIREN de votre entreprise manque ou est faux : renseignez-le dans les paramètres de l'entreprise. C'est lui qui vous identifie dans l'annuaire de la facturation électronique.",
    );
  }
  if (!f.vendeur.adresse.pays) pb.push("L'adresse de votre entreprise n'indique pas de pays.");

  if (!f.acheteur.nom.trim()) pb.push("Le client n'a pas de nom.");
  if (!f.acheteur.adresse.pays) {
    pb.push(`L'adresse de ${f.acheteur.nom || "ce client"} n'indique pas de pays.`);
  }
  if (f.acheteurParticulier) {
    if (f.nature === "mixte") {
      pb.push(
        "Une facture à un particulier doit porter soit des biens, soit des services, pas les deux : la déclaration à l'administration ne sait pas ventiler une facture mixte. Faites deux factures.",
      );
    }
  } else if (f.acheteur.adresse.pays === "FR" && !sirenValide(f.acheteur.siren)) {
    pb.push(
      `Le SIREN de ${f.acheteur.nom || "ce client"} manque ou est faux. Sans lui, la facture ne peut pas être acheminée : c'est son adresse dans l'annuaire. Renseignez-le sur la fiche du client.`,
    );
  }

  if (f.lignes.length === 0) pb.push("La facture n'a aucune ligne.");
  f.lignes.forEach((l, i) => {
    const n = i + 1;
    if (!l.designation.trim()) pb.push(`La ligne ${n} n'a pas de désignation.`);
    if (l.montantHT < 0 || l.quantite < 0) {
      pb.push(
        `La ligne ${n} est négative. Une facture électronique ne porte que des montants positifs : ce qui est rendu au client passe par un avoir.`,
      );
    }
    if (l.categorieTva === "S" && l.tauxTva <= 0) {
      pb.push(`La ligne ${n} est soumise à la TVA mais son taux est nul.`);
    }
  });

  const sommeLignes = f.lignes.reduce((s, l) => s + l.montantHT, 0);
  if (!proche(sommeLignes, f.totalHT, 0.01)) {
    pb.push(
      `Le total hors taxe (${montant(f.totalHT)}) ne correspond pas à la somme des lignes (${montant(sommeLignes)}).`,
    );
  }
  const sommeTva = f.ventilation.reduce((s, v) => s + v.montant, 0);
  if (!proche(sommeTva, f.totalTva, 0.01)) {
    pb.push(
      `La TVA détaillée par taux (${montant(sommeTva)}) ne retombe pas sur la TVA de la facture (${montant(f.totalTva)}).`,
    );
  }
  if (!proche(f.totalHT + f.totalTva, f.totalTTC, 0.01)) {
    pb.push("Le total toutes taxes n'est pas la somme du hors taxe et de la TVA.");
  }
  for (const v of f.ventilation) {
    if (v.categorie !== "S" && !v.motif) {
      pb.push(
        `La part de la facture sans TVA (${montant(v.base)} hors taxe) n'indique pas pourquoi elle en est dispensée.`,
      );
    }
    if (v.categorie === "S" && !proche(v.base * (v.taux / 100), v.montant, 0.01)) {
      pb.push(
        `La TVA à ${taux(v.taux)} % (${montant(v.montant)}) ne correspond pas à sa base (${montant(v.base)}).`,
      );
    }
  }

  if (f.type === 381 && !f.factureOrigine?.numero) {
    pb.push("Un avoir doit citer la facture qu'il corrige.");
  }

  return pb;
}

function adresse(a: AdresseFE) {
  return {
    ...(a.ligne1 ? { address_line1: a.ligne1 } : {}),
    ...(a.ligne2 ? { address_line2: a.ligne2 } : {}),
    ...(a.ville ? { city: a.ville } : {}),
    ...(a.codePostal ? { post_code: a.codePostal } : {}),
    country_code: a.pays,
  };
}

function contact(p: PartieFE) {
  if (!p.email && !p.telephone) return {};
  return {
    contact: {
      ...(p.email ? { email_address: p.email } : {}),
      ...(p.telephone ? { phone_number: p.telephone } : {}),
    },
  };
}

function partie(p: PartieFE, particulier = false) {
  const siren = sirenValide(p.siren) ? (p.siren as string).replace(/\D/g, "") : null;
  const adresseElectronique = siren
    ? { scheme: SCHEMA_ADRESSE_FR, value: adresseFacturation(siren, p.suffixeAdresse) }
    : particulier && p.email
      ? { scheme: SCHEMA_EMAIL, value: p.email }
      : null;
  return {
    name: p.nom,
    postal_address: adresse(p.adresse),
    ...(adresseElectronique ? { electronic_address: adresseElectronique } : {}),
    ...(siren ? { legal_registration_identifier: { scheme: SCHEMA_SIREN, value: siren } } : {}),
    ...(p.tvaIntracom ? { vat_identifier: p.tvaIntracom.replace(/\s/g, "").toUpperCase() } : {}),
    ...contact(p),
  };
}

/** La forme exacte du schéma `en_invoice`. Typée large : c'est un document. */
export type EnInvoice = Record<string, unknown>;

/**
 * Traduit une facture contrôlée en document `en_invoice`.
 *
 * ⚠️  À n'appeler qu'après `controlerFacture` : la traduction ne refuse rien,
 *     elle suppose les montants cohérents et les identifiants présents.
 */
export function versEnInvoice(f: FactureFE): EnInvoice {
  const mentions = { ...MENTIONS_PAR_DEFAUT, ...(f.mentions ?? {}) };

  const notes: Array<{ note: string; subject_code: string }> = [
    { subject_code: "PMD", note: mentions.penalites },
    { subject_code: "PMT", note: mentions.recouvrement },
    { subject_code: "AAB", note: mentions.escompte },
  ];
  // Détection d'une vente à un particulier, côté plateforme : la note `BAR`
  // de valeur `B2C` (documentation SUPER PDP, « E-reporting »).
  if (f.acheteurParticulier) notes.push({ subject_code: "BAR", note: "B2C" });

  return {
    number: f.numero,
    issue_date: f.date,
    type_code: f.type,
    currency_code: f.devise,
    ...(f.echeance ? { payment_due_date: f.echeance } : {}),
    delivery_information: { delivery_date: f.dateLivraison || f.date },
    process_control: {
      specification_identifier: SPECIFICATION,
      business_process_type: cadreDeFacturation(f),
    },
    seller: partie(f.vendeur),
    buyer: partie(f.acheteur, f.acheteurParticulier),
    ...(f.bonDeCommande ? { purchase_order_reference: f.bonDeCommande } : {}),
    ...(f.factureOrigine?.numero
      ? {
          preceding_invoice_references: [
            {
              reference: f.factureOrigine.numero,
              ...(f.factureOrigine.date ? { issue_date: f.factureOrigine.date } : {}),
            },
          ],
        }
      : {}),
    ...(f.conditionsPaiement ? { payment_terms: f.conditionsPaiement } : {}),
    ...(f.iban
      ? {
          payment_instructions: {
            // 30 = virement (UNTDID 4461).
            payment_means_type_code: "30",
            credit_transfers: [
              {
                payment_account_identifier: {
                  scheme: "IBAN",
                  value: f.iban.replace(/\s/g, "").toUpperCase(),
                },
              },
            ],
          },
        }
      : {}),
    notes,
    lines: f.lignes.map((l, i) => {
      const unite = codeUnite(l.unite).code;
      return {
        identifier: String(i + 1),
        invoiced_quantity: quantite(l.quantite),
        invoiced_quantity_code: unite,
        net_amount: montant(l.montantHT),
        item_information: {
          name: l.designation,
          ...(l.description && l.description !== l.designation
            ? { description: l.description }
            : {}),
          ...(l.reference ? { seller_identifier: l.reference } : {}),
        },
        price_details: {
          item_net_price: montant(l.prixUnitaireHT),
          quantity_unit_code: unite,
        },
        vat_information: {
          invoiced_item_vat_category_code: l.categorieTva,
          invoiced_item_vat_rate: taux(l.tauxTva),
        },
      };
    }),
    vat_break_down: f.ventilation.map((v) => ({
      vat_category_code: v.categorie,
      vat_category_rate: taux(v.taux),
      vat_category_taxable_amount: montant(v.base),
      vat_category_tax_amount: montant(v.montant),
      ...(v.motif ? { vat_exemption_reason: v.motif } : {}),
      ...(v.codeMotif ? { vat_exemption_reason_code: v.codeMotif } : {}),
    })),
    totals: {
      sum_invoice_lines_amount: montant(f.totalHT),
      total_without_vat: montant(f.totalHT),
      total_vat_amount: { value: montant(f.totalTva), currency_code: f.devise },
      total_with_vat: montant(f.totalTTC),
      ...(f.dejaPaye ? { paid_amount: montant(f.dejaPaye) } : {}),
      amount_due_for_payment: montant(f.netAPayer),
    },
  };
}

/** Les unités qu'on n'a pas su traduire — à signaler, jamais à bloquer. */
export function unitesInconnues(f: FactureFE): string[] {
  const vues = new Set<string>();
  for (const l of f.lignes) {
    if (l.unite && !codeUnite(l.unite).connue) vues.add(l.unite);
  }
  return [...vues];
}
