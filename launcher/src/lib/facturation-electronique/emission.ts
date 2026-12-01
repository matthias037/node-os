import "server-only";

import type { ServerSession } from "@/lib/auth/session";
import { readAsUser } from "@/lib/frappe-server";
import { lireEntreprise } from "@/lib/tenancy/entreprise";
import { jetonValide } from "@/lib/facturation-electronique/connexion";
import {
  confirmerEnvoi,
  factureEmise,
  marquerEnvoiEchoue,
  reserverEnvoi,
  type FactureSuivie,
} from "@/lib/facturation-electronique/depot";
import {
  depuisSalesInvoice,
  type SalesInvoiceErpnext,
} from "@/lib/facturation-electronique/depuis-erpnext";
import {
  controlerFacture,
  unitesInconnues,
  versEnInvoice,
  type AdresseFE,
  type PartieFE,
} from "@/lib/facturation-electronique/en16931";
import { premierSiren } from "@/lib/facturation-electronique/identifiants";
import { enFranchise, natureFacture } from "@/lib/facturation-electronique/societe";
import {
  convertirEnCii,
  envoyerXml,
  ErreurPlateforme,
  factureDeReference,
  validerXml,
} from "@/lib/facturation-electronique/superpdp";

/**
 * Envoyer une facture de vente par la plateforme agréée.
 *
 * ── L'ordre des opérations, et pourquoi ─────────────────────────────────────
 *
 *   1. lire la facture AVEC LA SESSION de la personne : elle n'envoie que ce
 *      qu'ERPNext lui laisse voir ;
 *   2. la contrôler CHEZ NOUS, en clair — un refus à l'écran ne coûte rien, un
 *      rejet de la plateforme laisse une facture déposée qu'il faut expliquer ;
 *   3. la faire convertir puis VALIDER par la plateforme, dont les schematrons
 *      restent le juge ;
 *   4. RÉSERVER sa place dans le registre, puis seulement l'envoyer.
 *
 * ── Pourquoi la réservation vient AVANT le dépôt ───────────────────────────
 *
 * En production, une facture déposée part réellement au client ET à
 * l'administration, et chaque dépôt est facturé. Enregistrer APRÈS l'appel
 * laissait une fenêtre : la plateforme reçoit, puis la transaction est perdue
 * (lien coupé, processus tué, délai dépassé de notre côté alors qu'elle a bien
 * reçu). Rien ne disait plus que la facture était partie, et le clic suivant la
 * renvoyait.
 *
 * La ligne est donc posée d'abord, sans identifiant de plateforme. Ensuite :
 *   • dépôt accepté      → on y inscrit l'identifiant rendu ;
 *   • refus NET (4xx)    → rien n'est parti, la ligne passe en échec et la
 *                          personne peut réessayer ;
 *   • issue INCERTAINE   → la ligne reste « en cours », et personne ne renvoie.
 *     (délai, 5xx)         C'est la plateforme qui tranchera, à la passe de
 *                          fond, en disant si elle a notre facture.
 *
 * ── Le bac à sable ──────────────────────────────────────────────────────────
 *
 * Les entreprises fictives de la plateforme n'ont pas de SIREN : leur numéro est
 * de schéma `sandbox`, leur adresse a la forme `315143296_XXX`. Une vraie
 * facture de l'espace ne peut donc pas y être acheminée telle quelle. En bac à
 * sable, et là seulement, le vendeur et l'acheteur sont ceux de la facture de
 * référence de la plateforme ; tout le reste — lignes, TVA, totaux, mentions —
 * est celui de la facture envoyée. L'écran le dit en toutes lettres.
 */

export class FactureIncomplete extends Error {
  readonly problemes: string[];
  constructor(problemes: string[]) {
    super("La facture ne peut pas être envoyée en l'état.");
    this.name = "FactureIncomplete";
    this.problemes = problemes;
  }
}

export class FactureRefusee extends Error {
  readonly remarques: string[];
  constructor(remarques: string[]) {
    super("La plateforme agréée refuse cette facture.");
    this.name = "FactureRefusee";
    this.remarques = remarques;
  }
}

/** Un envoi est déjà parti et son issue n'est pas connue : on n'en lance pas un second. */
export class EnvoiEnCours extends Error {
  constructor() {
    super(
      "Un envoi de cette facture est déjà en cours. La plateforme n'a pas encore confirmé : patientez quelques minutes, l'écran se mettra à jour tout seul.",
    );
    this.name = "EnvoiEnCours";
  }
}

export interface ResultatEnvoi {
  dejaEnvoyee: boolean;
  facture: FactureSuivie;
  /** Unités qu'on n'a pas su traduire : partie en « unité », à signaler. */
  unitesInconnues: string[];
  bacASable: boolean;
}

type Doc = Record<string, unknown>;

function texte(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

async function lireDoc(doctype: string, nom: string): Promise<Doc> {
  const r = await readAsUser<{ data: Doc }>(
    `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nom)}`,
  );
  return r.data;
}

/** Code ISO d'un pays nommé comme ERPNext le nomme (« France » → `FR`). */
async function codePays(nom: string): Promise<string> {
  if (!nom || nom === "France") return "FR";
  try {
    const pays = await lireDoc("Country", nom);
    const code = texte(pays.code).toUpperCase();
    return /^[A-Z]{2}$/.test(code) ? code : "";
  } catch {
    return "";
  }
}

/** L'adresse principale d'un tiers, s'il en a une. */
async function adresseDe(doctype: "Customer" | "Company", nom: string): Promise<AdresseFE | null> {
  try {
    const filtres = JSON.stringify([
      ["Dynamic Link", "link_doctype", "=", doctype],
      ["Dynamic Link", "link_name", "=", nom],
    ]);
    const champs = JSON.stringify(["address_line1", "address_line2", "city", "pincode", "country"]);
    const r = await readAsUser<{ data: Doc[] }>(
      `/api/resource/Address?filters=${encodeURIComponent(filtres)}&fields=${encodeURIComponent(champs)}` +
        `&order_by=${encodeURIComponent("is_primary_address desc, modified desc")}&limit_page_length=1`,
    );
    const a = r.data?.[0];
    if (!a) return null;
    return {
      ligne1: texte(a.address_line1) || null,
      ligne2: texte(a.address_line2) || null,
      ville: texte(a.city) || null,
      codePostal: texte(a.pincode) || null,
      pays: await codePays(texte(a.country)),
    };
  } catch {
    return null;
  }
}

export async function envoyerFacture(
  session: ServerSession,
  nomFacture: string,
): Promise<ResultatEnvoi> {
  const { jeton, environnement } = await jetonValide(session.tenantId);
  const bacASable = environnement === "sandbox";

  const deja = await factureEmise(session.tenantId, environnement, "Sales Invoice", nomFacture);
  if (deja) return { dejaEnvoyee: true, facture: deja, unitesInconnues: [], bacASable };

  // ── 1. Ce que dit ERPNext, lu avec les droits de la personne ──────────────
  const facture = (await lireDoc("Sales Invoice", nomFacture)) as unknown as SalesInvoiceErpnext &
    Doc;
  if (Number(facture.docstatus) !== 1) {
    throw new FactureIncomplete([
      "Seule une facture validée peut être envoyée : un brouillon n'est pas encore une facture.",
    ]);
  }

  const entreprise = await lireEntreprise(session.tenantName);
  if (!entreprise) {
    throw new FactureIncomplete(["Aucune société n'est configurée sur cet espace."]);
  }
  const client = await lireDoc("Customer", texte(facture.customer));

  const reglages: string[] = [];
  const nature = natureFacture(entreprise.natureActivite);
  if (!nature) {
    reglages.push(
      "Précisez ce que vend votre entreprise (biens, services ou les deux) dans les paramètres de l'entreprise : c'est ce qui décide de ce que la facture déclare.",
    );
  }
  if (!entreprise.regimeTva) {
    reglages.push("Précisez votre régime de TVA dans les paramètres de l'entreprise.");
  }

  const adresseVendeur = (await adresseDe("Company", entreprise.nom)) ?? {
    pays: await codePays(entreprise.pays),
  };
  const vendeur: PartieFE = {
    nom: entreprise.raisonSociale,
    siren: premierSiren({ siren: entreprise.siren, tvaIntracom: entreprise.numeroTva }),
    tvaIntracom: entreprise.numeroTva || null,
    adresse: adresseVendeur,
    email: entreprise.email || null,
    telephone: entreprise.telephone || null,
  };

  const particulier = texte(client.customer_type) === "Individual";
  const sirenClient = premierSiren({ siren: texte(client.siren), tvaIntracom: texte(client.tax_id) });
  const adresseClient = (await adresseDe("Customer", texte(client.name))) ?? {
    // Sans adresse, un client qui a un SIREN est français par définition.
    pays: sirenClient || particulier ? "FR" : "",
  };
  const acheteur: PartieFE = {
    nom: texte(client.customer_name) || texte(facture.customer_name) || texte(facture.customer),
    siren: sirenClient,
    tvaIntracom: texte(client.tax_id) || null,
    adresse: adresseClient,
    email: texte(client.email_id) || null,
  };

  let dateOrigine: string | null = null;
  if (facture.is_return && facture.return_against) {
    try {
      dateOrigine = texte((await lireDoc("Sales Invoice", String(facture.return_against))).posting_date) || null;
    } catch {
      dateOrigine = null;
    }
  }

  // ── 2. Notre contrôle ─────────────────────────────────────────────────────
  //
  // En bac à sable, les identités seront remplacées : on contrôle donc la
  // facture avec des parties factices valides, pour juger TOUT LE RESTE.
  const factice: PartieFE = { nom: "—", siren: "853322915", adresse: { pays: "FR" } };
  const modele = depuisSalesInvoice(facture, {
    vendeur: bacASable ? factice : vendeur,
    acheteur: bacASable ? { ...factice, siren: "303265045" } : acheteur,
    nature: nature ?? "services",
    franchiseTva: enFranchise(entreprise.regimeTva),
    acheteurParticulier: bacASable ? false : particulier,
    dateFactureOrigine: dateOrigine,
  });
  // ── La remise appliquée au TOTAL TTC ──────────────────────────────────────
  //
  // ERPNext propose la remise de pied sur le net ou sur le total TTC, et le
  // second est son réglage par défaut. Dans ce cas la remise est retranchée
  // APRÈS les taxes : les lignes et la TVA restent cohérentes, mais le total
  // toutes taxes ne vaut plus « hors taxe + TVA ». Le contrôle le refusait donc
  // avec « Le total toutes taxes n'est pas la somme… », ce qui n'indiquait ni
  // la cause ni le remède.
  const remiseSurTtc =
    String(facture.apply_discount_on ?? "") === "Grand Total" &&
    Math.abs(Number(facture.discount_amount ?? 0)) > 0.005;

  const problemes = [
    ...reglages,
    ...(remiseSurTtc
      ? [
          "Cette facture porte une remise appliquée au total TTC. La norme européenne veut une remise appliquée au total HT : rouvrez la facture, repassez la remise sur le total hors taxes, puis renvoyez-la.",
        ]
      : []),
    ...controlerFacture(modele),
  ];
  if (problemes.length) throw new FactureIncomplete(problemes);

  // ── 3. Conversion et validation par la plateforme ─────────────────────────
  const document = versEnInvoice(modele);
  if (bacASable) {
    const reference = await factureDeReference(jeton);
    document.seller = reference.seller;
    document.buyer = reference.buyer;
    // Deux essais de la même facture ne doivent pas se heurter à l'unicité du
    // numéro côté plateforme.
    document.number = `${nomFacture}-ESSAI-${Date.now().toString(36).toUpperCase()}`;
  }
  const xml = await convertirEnCii(jeton, document);
  const verdict = await validerXml(jeton, xml, `${nomFacture}.xml`);
  if (!verdict.valide) throw new FactureRefusee(verdict.remarques);

  // ── 4. Réservation, dépôt, confirmation ──────────────────────────────────
  const place = await reserverEnvoi({
    tenantId: session.tenantId,
    environnement,
    doctype: "Sales Invoice",
    document: nomFacture,
    numero: String(document.number),
    tiers: acheteur.nom,
    totalTTC: modele.totalTTC,
    devise: modele.devise,
    dateFacture: modele.date,
  });
  if (place.etat === "deja_envoyee") {
    return { dejaEnvoyee: true, facture: place.facture, unitesInconnues: [], bacASable };
  }
  if (place.etat === "en_cours") throw new EnvoiEnCours();

  try {
    const envoi = await envoyerXml(jeton, xml, nomFacture);
    await confirmerEnvoi(session.tenantId, place.id, envoi.id);
  } catch (err) {
    // Refus NET de la plateforme : la requête a été rejetée, rien n'est en
    // route. On rend la main pour un nouvel essai.
    //
    // ⚠️  Tout le reste — délai dépassé (statut 0), panne de la plateforme
    //     (5xx) — est INCERTAIN : la facture est peut-être partie. On laisse
    //     alors la ligne « en cours », et la réconciliation ira le demander à
    //     la plateforme. Deviner ici, c'est risquer le double envoi.
    const net = err instanceof ErreurPlateforme && err.statut >= 400 && err.statut < 500;
    if (net) {
      await marquerEnvoiEchoue(session.tenantId, place.id, messageCourt(err)).catch(() => undefined);
    }
    throw err;
  }

  const suivie = await factureEmise(session.tenantId, environnement, "Sales Invoice", nomFacture);
  if (!suivie) throw new Error("La facture a été envoyée mais son suivi n'a pas pu être relu.");
  return { dejaEnvoyee: false, facture: suivie, unitesInconnues: unitesInconnues(modele), bacASable };
}

function messageCourt(err: unknown): string {
  return err instanceof Error ? err.message : "La plateforme a refusé le dépôt.";
}
