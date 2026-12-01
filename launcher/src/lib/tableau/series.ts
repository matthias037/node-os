import "server-only";

import { planAllows, type PlanId } from "@/config/plans";
import { lireLignes, type Lecteur } from "@/lib/growth/frappe";
import { AFFAIRE_EN_COURS } from "@/config/crm";
import { DEFINITIONS_SERIES, derniersMois, parCategorie, parMois, type Serie } from "@/lib/tableau/series-calcul";
import type { CleSerie } from "@/lib/tableau/disposition";

/**
 * Lire une série de graphique, avec les droits de la personne qui regarde
 * (`Lecteur` = son cookie de session Frappe) — les mêmes règles que les
 * indicateurs : un salarié ne compte que SES pistes et SES affaires.
 *
 * `credits_logiciel` ne se lit pas ici : l'écran l'a déjà, dans la charge
 * du tableau de bord.
 */

const ETATS: Record<string, string> = {
  Qualification: "Qualification",
  "Demo/Making": "Démonstration",
  "Proposal/Quotation": "Proposition",
  Negotiation: "Négociation",
  "Ready to Close": "Prête à conclure",
};

export class SerieIndisponible extends Error {}

export async function lireSerie(p: {
  lecteur: Lecteur;
  cle: CleSerie;
  plan: PlanId;
  dirigeant: boolean;
  utilisateurFrappe: string;
}): Promise<Serie> {
  const def = DEFINITIONS_SERIES.find((d) => d.cle === p.cle);
  if (!def || !def.feature) throw new SerieIndisponible("Cette série ne se lit pas ici.");
  if (!planAllows(p.plan, def.feature)) throw new SerieIndisponible("Cette série demande un logiciel que votre forfait ne comprend pas.");
  const mois = derniersMois(12);
  const depuis = `${mois[0]}-01`;
  const mien = (champ: string) => (p.dirigeant ? [] : [[champ, "=", p.utilisateurFrappe]]);

  switch (p.cle) {
    case "ca_mois": {
      const l = await lireLignes<{ posting_date?: string; base_grand_total?: number }>(
        p.lecteur, "Sales Invoice", ["posting_date", "base_grand_total"], [["docstatus", "=", 1], ["posting_date", ">=", depuis]], { limite: 5000 },
      );
      return { cle: p.cle, titre: def.titre, unite: "euros", points: parMois(l, (x) => x.posting_date, (x) => Number(x.base_grand_total ?? 0), mois), note: "Factures validées, avoirs déduits." };
    }
    case "devis_mois": {
      const l = await lireLignes<{ transaction_date?: string }>(
        p.lecteur, "Quotation", ["transaction_date"], [["docstatus", "=", 1], ["transaction_date", ">=", depuis]], { limite: 5000 },
      );
      return { cle: p.cle, titre: def.titre, unite: "nombre", points: parMois(l, (x) => x.transaction_date, () => 1, mois) };
    }
    case "pistes_mois": {
      const l = await lireLignes<{ creation?: string }>(
        p.lecteur, "CRM Lead", ["creation"], [["creation", ">=", depuis], ...mien("lead_owner")], { limite: 5000 },
      );
      return { cle: p.cle, titre: def.titre, unite: "nombre", points: parMois(l, (x) => x.creation, () => 1, mois), note: p.dirigeant ? undefined : "Vos pistes seulement." };
    }
    case "pipeline_etat": {
      const l = await lireLignes<{ status?: string; deal_value?: number }>(
        p.lecteur, "CRM Deal", ["status", "deal_value"], [["status", "in", AFFAIRE_EN_COURS], ...mien("deal_owner")], { limite: 5000 },
      );
      return { cle: p.cle, titre: def.titre, unite: "euros", points: parCategorie(l, (x) => ETATS[String(x.status)] ?? String(x.status ?? ""), (x) => Number(x.deal_value ?? 0)), note: p.dirigeant ? undefined : "Vos affaires seulement." };
    }
    default:
      throw new SerieIndisponible("Série inconnue.");
  }
}
