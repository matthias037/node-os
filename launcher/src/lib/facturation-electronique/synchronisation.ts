import "server-only";

import {
  createDocOnTarget,
  getDocOnTarget,
  listDocsOnTarget,
} from "@/lib/frappe-sync/frappe-writer";
import { resolveTenantTarget, type FrappeTarget } from "@/lib/tenancy/frappe-target";
import { FrappeWriteError } from "@/lib/frappe-sync/frappe-writer";
import { proposerFactureAchat, type FactureAchatProposee } from "@/lib/facturation-electronique/achats";
import {
  ConnexionAbsente,
  entreprisesConnectees,
  jetonValide,
  lireCurseurs,
  noterSynchro,
  prendreLaReleve,
  rendreLaReleve,
} from "@/lib/facturation-electronique/connexion";
import {
  appliquerEvenements,
  confirmerEnvoi,
  dernierIdEmis,
  emisesDe,
  enregistrerReception,
  enregistrerReceptionIllisible,
  envoisIncertains,
  marquerEnvoiEchoue,
  noterFactureAchat,
  poserEvenementLocal,
  receptionsSansDocument,
  type Environnement,
} from "@/lib/facturation-electronique/depot";
import {
  estClose,
  porteEvenement,
  type EvenementFacture,
} from "@/lib/facturation-electronique/etats";
import { decisionAcces } from "@/lib/facturation-electronique/ouverture";
import {
  evenementsApres,
  factureComplete,
  facturesEmisesApres,
  facturesRecuesApres,
  signalerEvenement,
} from "@/lib/facturation-electronique/superpdp";

/**
 * La passe de fond : suivre les factures émises, recevoir celles des
 * fournisseurs.
 *
 * ── Pas de notification : on interroge ──────────────────────────────────────
 *
 * La plateforme n'appelle personne. Elle garantit en revanche des identifiants
 * STRICTEMENT croissants pour les factures comme pour les événements : demander
 * « tout ce qui suit le dernier que je connais » ne peut donc rien manquer. Les
 * deux curseurs vivent sur la ligne de connexion de l'entreprise.
 *
 * ── Une facture reçue n'est pas une facture acceptée ────────────────────────
 *
 * Elle devient une facture d'achat EN BROUILLON, que quelqu'un relit, impute et
 * valide. Si ERPNext refuse le brouillon, la facture reste dans le registre,
 * avec son contenu et la raison du refus : rien n'est perdu, et la création se
 * retente à la passe suivante ou à la demande.
 *
 * ── Les espaces Freemium ────────────────────────────────────────────────────
 *
 * Un espace redescendu en Freemium garde sa ligne de connexion — on ne détruit
 * rien sur une rétrogradation — mais il n'a plus d'ERP où ranger une facture :
 * la passe l'ignore.
 */

export interface BilanSynchro {
  entreprises: number;
  ignorees: number;
  evenements: number;
  recues: number;
  brouillons: number;
  encaissements: number;
  /** Envois en suspens dont le sort a été tranché par la plateforme. */
  reconciliees: number;
  erreurs: Array<{ tenantId: string; message: string }>;
}

interface ContexteAchat {
  societe: string;
  compteDeCharge: string | null;
  /** Compte de TVA déductible par taux, tiré des modèles de taxes de la société. */
  comptesTva: Map<number, string>;
}

async function contexteAchat(target: FrappeTarget): Promise<ContexteAchat> {
  const societes = await listDocsOnTarget<{ name: string; default_expense_account: string | null }>(
    target,
    "Company",
    { fields: ["name", "default_expense_account"], limit: 2 },
  );
  const societe = societes[0];
  if (!societe) throw new Error("Aucune société n'est configurée sur cet espace.");

  const comptesTva = new Map<number, string>();
  const modeles = await listDocsOnTarget<{ name: string }>(
    target,
    "Purchase Taxes and Charges Template",
    { fields: ["name"], filters: [["company", "=", societe.name]], limit: 20 },
  );
  for (const m of modeles) {
    const doc = await getDocOnTarget<{ taxes?: Array<{ account_head?: string; rate?: number }> }>(
      target,
      "Purchase Taxes and Charges Template",
      m.name,
    );
    for (const t of doc?.taxes ?? []) {
      const taux = Number(t.rate);
      if (t.account_head && taux > 0 && !comptesTva.has(taux)) comptesTva.set(taux, t.account_head);
    }
  }
  return { societe: societe.name, compteDeCharge: societe.default_expense_account, comptesTva };
}

async function fournisseurPour(target: FrappeTarget, p: FactureAchatProposee): Promise<string> {
  const { nom, siren, tvaIntracom } = p.fournisseur;
  if (siren) {
    const parSiren = await listDocsOnTarget<{ name: string }>(target, "Supplier", {
      fields: ["name"],
      filters: [["siren", "=", siren]],
      limit: 1,
    });
    if (parSiren[0]) return parSiren[0].name;
  }
  // ── Le nom ne rattache QU'À un fournisseur sans SIREN ────────────────────
  //
  // Le nom du vendeur est écrit par l'émetteur lui-même, dans le corps de la
  // facture : s'y fier seul, c'est accepter qu'un tiers se nomme exactement
  // comme un fournisseur connu et voie sa facture rattachée au compte de
  // celui-là. Un fournisseur identifié par son SIREN n'est donc jamais
  // rapproché par le nom — on crée une fiche distincte, que le Dirigeant
  // fusionnera s'il le juge bon.
  const parNom = await listDocsOnTarget<{ name: string; siren?: string | null }>(
    target,
    "Supplier",
    { fields: ["name", "siren"], filters: [["supplier_name", "=", nom]], limit: 1 },
  );
  if (parNom[0] && !parNom[0].siren) return parNom[0].name;

  // Un fournisseur qui vous facture EXISTE : le créer n'invente rien, et sans
  // lui ERPNext refuse le brouillon. `supplier_name` est un champ `Data` de
  // Frappe : au-delà de 140 caractères, la création échouerait et le brouillon
  // ne serait jamais créé.
  const cree = await createDocOnTarget(target, "Supplier", {
    supplier_name: nom.slice(0, 140),
    supplier_type: "Company",
    ...(siren ? { siren } : {}),
    ...(tvaIntracom ? { tax_id: tvaIntracom } : {}),
  });
  if (!cree) throw new Error("Frappe n'a pas rendu le nom du fournisseur créé.");
  return cree;
}

/** Crée la facture d'achat en BROUILLON. Forme éprouvée par bench le 17/09/2026. */
export async function creerFactureAchat(
  target: FrappeTarget,
  contenu: Record<string, unknown>,
  idPlateforme: number,
  environnement: Environnement = "production",
): Promise<string> {
  const p = proposerFactureAchat(contenu);
  if (p.avoir) {
    throw new Error(
      "C'est un avoir : il se saisit à la main, contre la facture qu'il corrige.",
    );
  }
  if (p.lignes.length === 0) throw new Error("La facture reçue ne porte aucune ligne.");

  const ctx = await contexteAchat(target);
  const fournisseur = await fournisseurPour(target, p);

  const sansCompte: number[] = [];
  const taxes = p.taxes.flatMap((t) => {
    const compte = ctx.comptesTva.get(t.taux);
    if (!compte) {
      sansCompte.push(t.taux);
      return [];
    }
    return [
      {
        charge_type: "Actual",
        account_head: compte,
        description: `TVA ${String(t.taux).replace(".", ",")} %`,
        tax_amount: t.montant,
        category: "Total",
        add_deduct_tax: "Add",
      },
    ];
  });

  const remarques = [
    // Une facture du bac à sable vient d'une entreprise FICTIVE : le brouillon le
    // dit, pour que personne ne la valide en croyant devoir la payer.
    ...(environnement === "sandbox" ? ["ESSAI — bac à sable de la plateforme : facture fictive, à supprimer."] : []),
    `Reçue par la plateforme agréée${idPlateforme ? ` (n° ${idPlateforme})` : ""}. Brouillon à relire avant validation.`,
    ...(sansCompte.length
      ? [`TVA à ${sansCompte.join(" % et ")} % non imputée : aucun modèle de TVA déductible à ce taux.`]
      : []),
  ].join(" ");

  return createDocOnTarget(target, "Purchase Invoice", {
    supplier: fournisseur,
    company: ctx.societe,
    posting_date: p.date,
    set_posting_time: 1,
    bill_no: p.numero,
    bill_date: p.date,
    due_date: p.echeance,
    currency: p.devise,
    update_stock: 0,
    items: p.lignes.map((l) => ({
      item_name: l.item_name,
      description: l.description,
      qty: l.qty,
      rate: l.rate,
      uom: l.uom,
      stock_uom: l.uom,
      conversion_factor: 1,
      ...(ctx.compteDeCharge ? { expense_account: ctx.compteDeCharge } : {}),
    })),
    taxes,
    remarks: remarques,
  });
}

/**
 * « Encaissée » (`fr:212`) : ce que la plateforme attend pour déclarer le
 * PAIEMENT d'une prestation de services à l'administration.
 *
 * ── Pourquoi ici, et pas au clic sur « Encaisser » ──────────────────────────
 *
 * Un encaissement s'enregistre par plusieurs chemins — la fiche, un paiement
 * saisi à part et rapproché ensuite, le Desk d'ERPNext. S'accrocher à un bouton
 * en manquerait la moitié. On regarde donc le FAIT : une facture envoyée dont le
 * reste à payer est tombé à zéro est encaissée, d'où qu'elle l'ait été.
 *
 * Pour une vente de biens le signal est sans effet côté plateforme ; l'envoyer
 * toujours évite de deviner la nature de chaque facture.
 */
async function signalerEncaissements(
  tenantId: string,
  jeton: string,
  environnement: Environnement,
  target: () => Promise<FrappeTarget>,
  bilan: BilanSynchro,
): Promise<void> {
  const ouvertes = (await emisesDe(tenantId, environnement)).filter(
    (f) => !porteEvenement(f.evenements, "fr:212") && !estClose(f.evenements),
  );
  if (ouvertes.length === 0) return;
  const cible = await target();
  for (const f of ouvertes) {
    try {
      const doc = await getDocOnTarget<{ docstatus?: number; outstanding_amount?: number; is_return?: number }>(
        cible,
        "Sales Invoice",
        String(f.document),
      );
      if (!doc || Number(doc.docstatus) !== 1 || doc.is_return) continue;
      // `emisesDe` ne rend que des factures déposées, mais le type admet le nul :
      // un envoi dont l'issue est inconnue ne se signale surtout pas encaissé.
      if (f.idPlateforme === null) continue;
      if (Math.abs(Number(doc.outstanding_amount ?? 1)) > 0.005) continue;
      await signalerEvenement(jeton, f.idPlateforme, "fr:212");
      await poserEvenementLocal(tenantId, f, "fr:212");
      bilan.encaissements += 1;
    } catch (err) {
      // Une facture en échec ne prive pas les autres ; elle sera retentée.
      console.error(
        `[facturation-electronique] encaissement de ${f.document} non signalé :`,
        err instanceof Error ? err.message : err,
      );
    }
  }
}

function messageDe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function synchroniserEntreprise(tenantId: string, bilan: BilanSynchro): Promise<void> {
  const curseurs = await lireCurseurs(tenantId);
  if (!curseurs) return;

  // Une seule relève à la fois par entreprise. Sans cela, un clic sur
  // « Synchroniser » pendant la passe de fond créait DEUX brouillons d'achat
  // pour la même facture — deux dettes fournisseur — et signalait deux fois
  // l'encaissement à l'administration.
  if (!(await prendreLaReleve(tenantId))) {
    bilan.ignorees += 1;
    return;
  }
  try {
    await releve(tenantId, curseurs, bilan);
  } finally {
    await rendreLaReleve(tenantId);
  }
}

async function releve(
  tenantId: string,
  curseurs: { facture: number; evenement: number },
  bilan: BilanSynchro,
): Promise<void> {
  const { jeton, environnement } = await jetonValide(tenantId);

  // ── 1. Événements : la frise des factures que nous suivons ────────────────
  const evenements = await evenementsApres(jeton, curseurs.evenement);
  const parFacture = new Map<number, EvenementFacture[]>();
  let curseurEvenement = curseurs.evenement;
  for (const e of evenements) {
    curseurEvenement = Math.max(curseurEvenement, Number(e.id));
    const liste = parFacture.get(Number(e.invoice_id)) ?? [];
    liste.push({ id: Number(e.id), code: e.status_code, texte: e.status_text, le: e.created_at });
    parFacture.set(Number(e.invoice_id), liste);
  }

  // ── 1 bis. Les envois dont l'issue est inconnue ──────────────────────────
  await reconcilierEnvois(tenantId, jeton, environnement, bilan);

  // ── 2. Factures reçues ────────────────────────────────────────────────────
  const recues = await facturesRecuesApres(jeton, curseurs.facture);
  let curseurFacture = curseurs.facture;
  for (const apercu of recues) {
    const complete = await factureComplete(jeton, Number(apercu.id));
    const contenu = (complete.en_invoice ?? {}) as Record<string, unknown>;
    const p = proposerFactureAchat(contenu);
    try {
      const id = await enregistrerReception({
        tenantId,
        environnement,
        idPlateforme: Number(apercu.id),
        numero: p.numero || `Facture ${apercu.id}`,
        tiers: p.fournisseur.nom,
        totalTTC: p.totalTTC,
        devise: p.devise,
        dateFacture: p.date || null,
        contenu,
      });
      if (id) bilan.recues += 1;
    } catch (err) {
      // ── Une facture illisible ne doit pas retenir celles qui la suivent ───
      //
      // N'importe qui peut nous adresser une facture : c'est le principe même
      // de la réforme. Une date impossible, un montant démesuré, un octet nul
      // dans une chaîne, et l'enregistrement échoue. Tant que le curseur ne
      // dépasse pas cette facture, la plateforme la rend en premier à chaque
      // passage et la relève re-échoue au même endroit : plus AUCUNE facture
      // n'arrive dans l'espace, indéfiniment.
      //
      // On l'inscrit donc au minimum — identifiant et motif — pour qu'elle
      // existe, qu'elle se voie à l'écran, et que la suite puisse avancer.
      // Rien n'est perdu : elle reste consultable chez la plateforme.
      const motif = messageDe(err);
      await enregistrerReceptionIllisible(tenantId, environnement, Number(apercu.id), motif).catch(
        () => undefined,
      );
      bilan.erreurs.push({ tenantId, message: `facture reçue ${apercu.id} illisible : ${motif}` });
    }
    // Le curseur n'avance qu'APRÈS l'enregistrement : une panne ici fait
    // reprendre cette facture au prochain passage, jamais la sauter.
    curseurFacture = Math.max(curseurFacture, Number(apercu.id));
  }

  // Les événements s'appliquent APRÈS les réceptions : une facture reçue à
  // l'instant a déjà des événements, et ils doivent trouver sa ligne.
  const issue = await appliquerEvenements(tenantId, environnement, parFacture);
  bilan.evenements += issue.touchees;

  // ── Le curseur ne dépasse JAMAIS un événement qu'on n'a pas su appliquer ──
  //
  // Un événement d'une facture que le registre ne connaît pas encore — envoi
  // dont la confirmation n'est pas encore écrite — était jeté, et le curseur
  // passait outre : la facture restait « Déposée » à l'écran pour toujours,
  // alors qu'elle avait peut-être été refusée par le client.
  //
  // On s'arrête donc juste avant le premier orphelin, et l'on repassera. La
  // fusion dédoublonne par identifiant : rejouer ne coûte rien.
  if (issue.orphelins.length) {
    curseurEvenement = Math.min(curseurEvenement, Math.min(...issue.orphelins) - 1);
  }

  // La cible ERPNext n'est résolue qu'une fois, et seulement s'il y a de quoi.
  let cible: FrappeTarget | null = null;
  const target = async () => (cible ??= await resolveTenantTarget(tenantId));

  // ── 3. Brouillons d'achat, pour tout ce qui n'en a pas encore ─────────────
  const enAttente = await receptionsSansDocument(tenantId);
  if (enAttente.length) {
    for (const r of enAttente) {
      try {
        const document = await creerFactureAchat(await target(), r.contenu, r.idPlateforme, environnement);
        // Sans nom, la ligne sortirait de la file en affichant « Rangée dans
        // vos achats : » suivi de rien, et un lien qui ne mène nulle part.
        if (!document) throw new Error("Frappe n'a pas rendu le nom du brouillon créé.");
        await noterFactureAchat(tenantId, r.id, { document });
        bilan.brouillons += 1;
      } catch (err) {
        // Une panne PASSAGÈRE de Frappe (redémarrage, délai dépassé, 502) n'est
        // pas une donnée à corriger : la geler jusqu'à un clic humain, facture
        // par facture, ferait manquer l'obligation de réception pour trente
        // secondes d'indisponibilité. Elle sera retentée au prochain passage.
        const reessayable = err instanceof FrappeWriteError && err.retryable;
        if (reessayable) {
          bilan.erreurs.push({ tenantId, message: `brouillon d'achat différé : ${messageDe(err)}` });
        } else {
          await noterFactureAchat(tenantId, r.id, { erreur: messageDe(err) });
        }
      }
    }
  }

  // ── 4. Encaissements à signaler ───────────────────────────────────────────
  await signalerEncaissements(tenantId, jeton, environnement, target, bilan);

  await noterSynchro(tenantId, { facture: curseurFacture, evenement: curseurEvenement }, null);
}

/**
 * Demande à la PLATEFORME ce qu'il est advenu des envois restés en suspens.
 *
 * ── Pourquoi c'est elle qui tranche, et personne d'autre ───────────────────
 *
 * Quand un envoi s'interrompt entre le dépôt et la confirmation — délai dépassé
 * de notre côté alors qu'elle a bien reçu, processus tué, lien coupé — nous ne
 * savons pas si la facture est partie. Deviner « non » la renverrait : une
 * seconde pièce comptable chez le client et à l'administration. Deviner « oui »
 * la donnerait pour émise alors qu'elle ne l'est peut-être pas.
 *
 * On lit donc ses factures sortantes et l'on cherche notre `external_id` — son
 * API ne sait pas chercher par ce champ, mais elle sait lister depuis un
 * identifiant, et nous connaissons le dernier qui soit à nous. Trouvée : la
 * ligne est complétée, rien n'est renvoyé. Absente au bout d'un quart d'heure :
 * elle n'est jamais arrivée, la ligne passe en échec et l'envoi redevient
 * possible.
 */
async function reconcilierEnvois(
  tenantId: string,
  jeton: string,
  environnement: Environnement,
  bilan: BilanSynchro,
): Promise<void> {
  const enSuspens = await envoisIncertains(tenantId, environnement);
  if (!enSuspens.length) return;

  const sortantes = await facturesEmisesApres(jeton, await dernierIdEmis(tenantId, environnement));
  const parExterne = new Map<string, number>();
  for (const f of sortantes) if (f.externalId) parExterne.set(f.externalId, f.id);

  for (const envoi of enSuspens) {
    const idPlateforme = parExterne.get(envoi.document);
    if (idPlateforme !== undefined) {
      await confirmerEnvoi(tenantId, envoi.id, idPlateforme);
      bilan.reconciliees += 1;
      continue;
    }
    // Pas encore trouvée : la plateforme met parfois un instant à la faire
    // apparaître dans sa liste. On ne conclut qu'au bout d'un quart d'heure.
    if (Date.now() - envoi.creeLe.getTime() < 15 * 60 * 1000) continue;
    await marquerEnvoiEchoue(
      tenantId,
      envoi.id,
      "La plateforme n'a pas reçu cette facture : l'envoi n'a pas abouti. Vous pouvez le relancer.",
    );
    bilan.reconciliees += 1;
  }
}

/** Une entreprise, à la demande (bouton « Synchroniser maintenant »). */
export async function synchroniserMaintenant(tenantId: string): Promise<BilanSynchro> {
  const bilan: BilanSynchro = { entreprises: 1, ignorees: 0, evenements: 0, recues: 0, brouillons: 0, encaissements: 0, reconciliees: 0, erreurs: [] };
  await synchroniserEntreprise(tenantId, bilan);
  return bilan;
}

/** Toutes les entreprises connectées dont le forfait inclut la gestion. */
export async function synchroniserTout(): Promise<BilanSynchro> {
  const bilan: BilanSynchro = { entreprises: 0, ignorees: 0, evenements: 0, recues: 0, brouillons: 0, encaissements: 0, reconciliees: 0, erreurs: [] };
  for (const { tenantId, plan } of await entreprisesConnectees()) {
    // Ni forfait sans gestion, ni espace sorti de l'ouverture progressive : la
    // connexion reste en base, intacte, mais plus rien ne se relève pour elle.
    if (decisionAcces(plan, tenantId) !== "ouvert") {
      bilan.ignorees += 1;
      continue;
    }
    bilan.entreprises += 1;
    try {
      await synchroniserEntreprise(tenantId, bilan);
    } catch (err) {
      // Une entreprise en panne ne doit pas priver les autres de leur passe.
      const message = messageDe(err);
      bilan.erreurs.push({ tenantId, message });
      if (!(err instanceof ConnexionAbsente)) {
        await noterSynchro(tenantId, {}, message.slice(0, 400)).catch(() => undefined);
      }
    }
  }
  return bilan;
}

/**
 * Une seule passe de fond à la fois, par processus.
 *
 * L'ordonnanceur appelle toutes les quelques minutes ; une passe qui s'attarde
 * (une plateforme lente, vingt brouillons à créer) ne doit pas en voir démarrer
 * une seconde par-dessus : les curseurs avanceraient deux fois sur les mêmes
 * factures. Rend `null` quand une passe tourne déjà.
 */
let passeEnCours: Promise<BilanSynchro> | null = null;

export function lancerPasse(): Promise<BilanSynchro> | null {
  if (passeEnCours) return null;
  passeEnCours = synchroniserTout().finally(() => {
    passeEnCours = null;
  });
  return passeEnCours;
}
