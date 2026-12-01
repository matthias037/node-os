/**
 * Factur-X — métadonnées de facture électronique.
 *
 * ── Ce que ce fichier est, et ce qu'il n'est pas ────────────────────────────
 *
 * Il PRÉPARE Factur-X : il construit le XML `factur-x.xml` normalisé à partir
 * d'une facture ERPNext, et rien de plus. Il ne fabrique aucun PDF, et surtout
 * il n'en produit pas un de format PDF/A-3.
 *
 * La distinction est essentielle et il ne faut pas la laisser dans le flou :
 * une facture Factur-X est un PDF/A-3 dans lequel ce XML est EMBARQUÉ comme
 * pièce jointe, avec les métadonnées XMP qui le déclarent. Ni `wkhtmltopdf`
 * (notre générateur actuel, cf. `lib/mail/envoi.ts`) ni Frappe ne savent
 * produire du PDF/A-3 : cette étape demandera une bibliothèque dédiée, côté
 * serveur.
 *
 * Ce module existe donc pour deux usages immédiats :
 *
 *   • livrer dès aujourd'hui le XML seul, exploitable par un client dont
 *     l'expert-comptable ou le portail de dématérialisation l'attend ;
 *   • figer la correspondance champs ERPNext → BT (Business Terms) de la norme,
 *     qui est le vrai travail, pour que l'embarquement dans le PDF ne soit
 *     ensuite qu'un problème de plomberie.
 *
 * ── Le profil retenu : BASIC WL, et pourquoi pas MINIMUM ────────────────────
 *
 * Factur-X définit cinq profils, du plus pauvre au plus riche : MINIMUM, BASIC
 * WL, BASIC, EN 16931, EXTENDED.
 *
 *   • MINIMUM ne porte que des totaux — il ne suffit pas à une déclaration de
 *     TVA et l'administration ne l'accepte pas comme facture à part entière ;
 *   • BASIC WL (« without lines ») porte l'identification complète des parties,
 *     les totaux ET la ventilation de TVA par taux. C'est le plancher utile.
 *   • BASIC et au-delà exigent le détail des lignes, avec leurs codes d'unité
 *     normalisés (UN/ECE Rec 20) — qu'ERPNext ne renseigne pas de façon fiable
 *     sur des UOM créées à la main.
 *
 * On produit donc du BASIC WL : complet sur ce qui engage, sans inventer des
 * codes d'unité que nos données ne portent pas.
 *
 * Référence : EN 16931-1, et la spécification Factur-X 1.0.07 du FNFE-MPE.
 */

/** Profil déclaré dans le document. */
export const PROFIL_FACTURX =
  "urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basicwl";

/**
 * Code du type de document (UNTDID 1001).
 *
 * `380` = facture commerciale, `381` = avoir. ERPNext ne distingue pas les deux
 * par un type mais par le signe : `is_return` marque un avoir.
 */
export type TypeFacture = "380" | "381";

export interface PartieFacturx {
  nom: string;
  /** N° de TVA intracommunautaire (BT-31 / BT-48). */
  tvaIntracom?: string | null;
  adresse?: string | null;
  codePostal?: string | null;
  ville?: string | null;
  /** ISO 3166-1 alpha-2. La norme l'exige, il n'a pas de valeur par défaut. */
  pays: string;
}

export interface VentilationTva {
  /** Taux en pourcentage : 20, 10, 5.5… */
  taux: number;
  /** Base hors taxe soumise à ce taux (BT-116). */
  base: number;
  /** Montant de taxe (BT-117). */
  montant: number;
  /**
   * Catégorie de TVA (UNTDID 5305).
   *
   * `S` = taux normal ou réduit, `Z` = taux zéro, `E` = exonéré,
   * `AE` = autoliquidation, `K` = livraison intracommunautaire,
   * `G` = exportation hors UE.
   */
  categorie: "S" | "Z" | "E" | "AE" | "K" | "G";
  /**
   * Motif d'exonération (BT-120), OBLIGATOIRE dès que la catégorie n'est pas
   * `S`. Une facture exonérée sans motif est rejetée par les portails.
   */
  motifExoneration?: string | null;
}

export interface FactureFacturx {
  /** Numéro de la facture (BT-1). */
  numero: string;
  /** Date d'émission (BT-2), au format ISO `AAAA-MM-JJ`. */
  date: string;
  type: TypeFacture;
  /** Code devise ISO 4217 (BT-5). */
  devise: string;
  vendeur: PartieFacturx;
  acheteur: PartieFacturx;
  /** Total HT (BT-109). */
  totalHT: number;
  /** Total de TVA (BT-110). */
  totalTva: number;
  /** Total TTC (BT-112). */
  totalTTC: number;
  /** Reste à payer (BT-115). */
  netAPayer: number;
  /** Échéance (BT-9). */
  echeance?: string | null;
  ventilation: VentilationTva[];
}

/** Échappement XML. Les libellés viennent de saisies clients. */
function echapperXml(valeur: string): string {
  return valeur
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** `2026-08-31` → `20260831`, format 102 de la norme. */
function dateNorme(iso: string): string {
  return iso.slice(0, 10).replaceAll("-", "");
}

/** Deux décimales, point décimal — la norme n'admet pas la virgule. */
function montant(valeur: number): string {
  return valeur.toFixed(2);
}

function blocPartie(partie: PartieFacturx, balise: string): string {
  const tva = partie.tvaIntracom
    ? `        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">${echapperXml(partie.tvaIntracom)}</ram:ID>
        </ram:SpecifiedTaxRegistration>
`
    : "";

  return `      <ram:${balise}>
        <ram:Name>${echapperXml(partie.nom)}</ram:Name>
        <ram:PostalTradeAddress>
${partie.codePostal ? `          <ram:PostcodeCode>${echapperXml(partie.codePostal)}</ram:PostcodeCode>\n` : ""}${partie.adresse ? `          <ram:LineOne>${echapperXml(partie.adresse)}</ram:LineOne>\n` : ""}${partie.ville ? `          <ram:CityName>${echapperXml(partie.ville)}</ram:CityName>\n` : ""}          <ram:CountryID>${echapperXml(partie.pays)}</ram:CountryID>
        </ram:PostalTradeAddress>
${tva}      </ram:${balise}>`;
}

/**
 * Construit le document `factur-x.xml`.
 *
 * ⚠️  Le fichier produit doit s'appeler EXACTEMENT `factur-x.xml` une fois
 *     embarqué : les lecteurs le cherchent par ce nom dans les pièces jointes
 *     du PDF. Un autre nom rend la facture illisible pour eux, alors même que
 *     son contenu est correct.
 */
export function construireFacturX(facture: FactureFacturx): string {
  const ventilations = facture.ventilation
    .map((v) => {
      // BT-120 : une catégorie autre que « S » sans motif est refusée par les
      // portails de dématérialisation. On préfère un motif générique explicite
      // à une balise absente, qui ferait rejeter la facture entière.
      const motif =
        v.categorie === "S"
          ? ""
          : `        <ram:ExemptionReason>${echapperXml(
              v.motifExoneration ?? "Exonération de TVA",
            )}</ram:ExemptionReason>\n`;

      return `      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>${montant(v.montant)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
${motif}        <ram:BasisAmount>${montant(v.base)}</ram:BasisAmount>
        <ram:CategoryCode>${v.categorie}</ram:CategoryCode>
        <ram:RateApplicablePercent>${v.taux.toFixed(2)}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>`;
    })
    .join("\n");

  const echeance = facture.echeance
    ? `      <ram:SpecifiedTradePaymentTerms>
        <ram:DueDateDateTime>
          <udt:DateTimeString format="102">${dateNorme(facture.echeance)}</udt:DateTimeString>
        </ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
`
    : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>${PROFIL_FACTURX}</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${echapperXml(facture.numero)}</ram:ID>
    <ram:TypeCode>${facture.type}</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">${dateNorme(facture.date)}</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
${blocPartie(facture.vendeur, "SellerTradeParty")}
${blocPartie(facture.acheteur, "BuyerTradeParty")}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>${echapperXml(facture.devise)}</ram:InvoiceCurrencyCode>
${ventilations}
${echeance}      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>${montant(facture.totalHT)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>${montant(facture.totalHT)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="${echapperXml(facture.devise)}">${montant(facture.totalTva)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>${montant(facture.totalTTC)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>${montant(facture.netAPayer)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}

/**
 * Traduit une facture ERPNext en entrée Factur-X.
 *
 * ── Ce qui manque encore, et il faut le savoir ──────────────────────────────
 *
 * Le numéro de TVA du VENDEUR vient de `Company.tax_id`, vide sur les sociétés
 * provisionnées aujourd'hui. Sans lui, la facture n'est pas valide au sens de
 * la norme : BT-31 est obligatoire dès qu'il y a de la TVA. La fonction ne
 * l'invente pas — elle laisse le champ absent, et l'appelant doit le dire.
 */
export interface SourceErpNext {
  facture: Record<string, unknown>;
  /** Lignes de la table `taxes` du document. */
  taxes: Record<string, unknown>[];
  societe: { nom: string; tvaIntracom?: string | null; pays: string };
  client: {
    nom: string;
    tvaIntracom?: string | null;
    adresse?: string | null;
    codePostal?: string | null;
    ville?: string | null;
    pays: string;
  };
}

export function depuisErpNext(source: SourceErpNext): FactureFacturx {
  const f = source.facture;
  const nombre = (cle: string) => (typeof f[cle] === "number" ? (f[cle] as number) : 0);

  const totalHT = nombre("net_total");
  const totalTva = nombre("total_taxes_and_charges");

  // ── Ventilation : une ligne par TAUX, pas par ligne de taxe ───────────────
  //
  // ERPNext peut porter plusieurs lignes au même taux (deux modèles cumulés,
  // une taxe ajoutée à la main). La norme, elle, veut UNE ventilation par
  // couple (catégorie, taux) : deux entrées à 20 % feraient échouer le
  // contrôle de cohérence des portails.
  const parTaux = new Map<number, VentilationTva>();
  for (const t of source.taxes) {
    const taux = typeof t.rate === "number" ? t.rate : Number(t.rate) || 0;
    const montantTaxe =
      typeof t.tax_amount === "number" ? t.tax_amount : Number(t.tax_amount) || 0;
    const existant = parTaux.get(taux);
    if (existant) {
      existant.montant += montantTaxe;
    } else {
      parTaux.set(taux, {
        taux,
        // La base est le total HT du document : en BASIC WL, sans détail de
        // lignes, il n'existe pas de base par taux plus fine.
        base: totalHT,
        montant: montantTaxe,
        categorie: taux > 0 ? "S" : "E",
        motifExoneration: taux > 0 ? null : "Exonération de TVA",
      });
    }
  }

  // Aucune ligne de taxe : le document est exonéré ou hors champ. On le déclare
  // explicitement plutôt que de livrer une facture sans ventilation, que la
  // norme refuse.
  if (parTaux.size === 0) {
    parTaux.set(0, {
      taux: 0,
      base: totalHT,
      montant: 0,
      categorie: "E",
      motifExoneration: "Exonération de TVA",
    });
  }

  return {
    numero: String(f.name ?? ""),
    date: String(f.posting_date ?? ""),
    type: f.is_return ? "381" : "380",
    devise: String(f.currency ?? "EUR"),
    vendeur: {
      nom: source.societe.nom,
      tvaIntracom: source.societe.tvaIntracom ?? null,
      pays: source.societe.pays,
    },
    acheteur: {
      nom: source.client.nom,
      tvaIntracom: source.client.tvaIntracom ?? null,
      adresse: source.client.adresse ?? null,
      codePostal: source.client.codePostal ?? null,
      ville: source.client.ville ?? null,
      pays: source.client.pays,
    },
    totalHT,
    totalTva,
    totalTTC: nombre("grand_total"),
    netAPayer: nombre("outstanding_amount") || nombre("grand_total"),
    echeance: (f.due_date as string | null) ?? null,
    ventilation: [...parTaux.values()],
  };
}
