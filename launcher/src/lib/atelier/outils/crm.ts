import "server-only";

import { callMethodOnTarget, getDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import {
  enregistrerOutil,
  OutilRefuseError,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { cheminDeFiche, ecranRetire } from "@/lib/atelier/comme-l-ecran";

/**
 * Convertir une piste en affaire — le geste que la fiche offre d'un bouton.
 *
 * ── Pourquoi un outil, et pas « creer_document » sur une affaire ──────────
 *
 * Une affaire créée à la main ne fait rien de ce que la conversion fait : elle
 * ne retrouve pas l'interlocuteur qui porte déjà cet e-mail, n'inscrit pas
 * l'entreprise au carnet, et laisse la piste « à traiter » alors qu'elle est
 * devenue une vente. Le CRM porte ces règles dans SA méthode ; on l'appelle,
 * avec les droits de la personne, plutôt que de les réécrire à moitié.
 *
 * ⚠️  Le chemin de la méthode est écrit EN DUR. Il ne vient jamais du modèle :
 *     une méthode nommée par une requête laisserait appeler n'importe quelle
 *     fonction exposée du site.
 */
const CONVERTIR: Outil = {
  nom: "convertir_piste",
  titre: "Convertir une piste en affaire",
  exige: "crm",
  origines: ["atelier", "crm"],
  description:
    "Convertit une piste en affaire : crée l'affaire, retrouve ou crée l'interlocuteur et " +
    "l'entreprise, et marque la piste convertie. À utiliser quand une piste devient une vraie " +
    "opportunité — jamais « creer_document » sur une affaire pour cela.",
  parametres: {
    type: "object",
    properties: {
      piste: { type: "string", description: "L'identifiant de la piste. Ex. « CRM-LEAD-2026-00012 »." },
      montant: { type: "number", description: "Facultatif : le montant attendu de la vente, en euros." },
      echeance: { type: "string", description: "Facultatif : la date de conclusion attendue, AAAA-MM-JJ." },
    },
    required: ["piste"],
  },
  // Interne et rattrapable : l'affaire se supprime, la piste se rouvre. Le
  // montant attendu n'est pas un engagement — c'est une estimation de vente.
  portee: () => "reversible",
  apercu: (p) => `Convertir la piste « ${String(p.piste ?? "")} » en affaire`,
  lienApres: (_p, donnee) => {
    const nom = String((donnee as { affaire?: unknown } | null)?.affaire ?? "");
    const href = cheminDeFiche("CRM Deal", nom);
    return href ? { href, libelle: "Ouvrir l'affaire" } : undefined;
  },

  async executer(p, ctx): Promise<ResultatOutil> {
    if (ecranRetire("CRM Deal", ctx.ecransRetires) || ecranRetire("CRM Lead", ctx.ecransRetires)) {
      throw new OutilRefuseError("Cet écran ne fait pas partie de ceux qui vous sont ouverts.");
    }
    const piste = String(p.piste ?? "").trim();
    // ⚠️  Un IDENTIFIANT, pas un nom : « Durand SARL » n'en est pas un, et Frappe
    //     refuserait toute la conversion par un message illisible.
    if (!/^CRM-LEAD-\d{4}-\d+$/.test(piste)) {
      throw new OutilRefuseError(
        "La piste doit être désignée par son identifiant (CRM-LEAD-…). Retrouvez-le avec « chercher_fiche ».",
      );
    }

    const affaire: Record<string, unknown> = {};
    if (Number(p.montant) > 0) affaire.expected_deal_value = Number(p.montant);
    const echeance = String(p.echeance ?? "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(echeance)) affaire.expected_closure_date = echeance;

    const nom = await callMethodOnTarget<unknown>(
      ctx.cible,
      "crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal",
      { lead: piste, deal: affaire },
    );
    if (typeof nom !== "string" || !nom) {
      throw new OutilRefuseError("La conversion n'a rendu aucune affaire : rien ne prouve qu'elle a eu lieu.");
    }

    // Relue, comme toute écriture : l'affaire existe-t-elle, la piste est-elle convertie ?
    const [cree, relue] = await Promise.all([
      getDocOnTarget<Record<string, unknown>>(ctx.cible, "CRM Deal", nom, ["name", "organization", "status"]).catch(() => null),
      getDocOnTarget<Record<string, unknown>>(ctx.cible, "CRM Lead", piste, ["name", "converted", "status"]).catch(() => null),
    ]);
    const conforme = Boolean(cree) && Number(relue?.converted ?? 0) === 1;

    return {
      donnee: {
        affaire: nom,
        piste,
        ...(cree?.organization ? { entreprise: cree.organization } : {}),
        verification: conforme ? "conforme" : "ECART : l'affaire ou l'état de la piste n'a pas pu être confirmé à la relecture",
      },
      resume: `Piste convertie en affaire « ${nom} » — ${conforme ? "relu, conforme" : "à vérifier"}.`,
    };
  },
};

enregistrerOutil(CONVERTIR);
