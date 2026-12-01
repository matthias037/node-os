import "server-only";

import type { Mission } from "@/config/growth-missions";
import { inscritsDeSequence, desinscrits, emailsInscrits } from "@/lib/growth/depot";
import { destinataires } from "@/lib/growth/audience";
import { lireLignes, type Lecteur } from "@/lib/growth/frappe";
import type { Destinataire, Inscrit, Sequence } from "@/lib/growth/types";

/**
 * Ce qu'une mission a devant elle, et ce qu'elle a déjà rapporté.
 *
 * ── Ce qui est compté, et pourquoi c'est lu dans Frappe ─────────────────────
 *
 * Une réponse arrête la séquence d'un destinataire (`repondu`) : s'il signe le
 * devis le lendemain, la séquence ne le voit plus. Le résultat ne se lit donc
 * PAS dans les statuts des inscrits, mais dans les documents eux-mêmes, au
 * moment où l'on regarde : parmi les devis relancés, lesquels sont acceptés
 * aujourd'hui ; parmi les clients relancés, lesquels ont été facturés depuis.
 * C'est un constat — « après relance » —, pas une preuve de cause, et l'écran
 * le dit ainsi.
 *
 * Tout se lit avec les droits de la personne qui regarde (`Lecteur`).
 */

export interface Resultat {
  gagnes: number;
  /** En euros ; `null` quand la mission ne compte pas de montant (pistes, affaires). */
  montant: number | null;
}

export interface EtatMission {
  /** Destinataires qu'une relance toucherait maintenant (hors désinscrits et déjà relancés). */
  candidats: number;
  /** Ce qui est en jeu, en euros — les devis seulement. */
  enJeu: number | null;
  exemples: Destinataire[];
  resultat: Resultat | null;
}

function lots<T>(liste: T[], taille = 100): T[][] {
  const sortie: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) sortie.push(liste.slice(i, i + taille));
  return sortie;
}

const montant = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export async function etatMission(params: {
  lecteur: Lecteur;
  tenantId: string;
  mission: Mission;
  sequence: Sequence | null;
  nbExemples?: number;
}): Promise<EtatMission> {
  const { lecteur, tenantId, mission, sequence } = params;
  const [tous, exclus, deja] = await Promise.all([
    destinataires(lecteur, mission.audience),
    desinscrits(tenantId),
    sequence ? emailsInscrits(tenantId, sequence.id) : Promise.resolve(new Set<string>()),
  ]);
  const candidats = tous.filter((d) => !exclus.has(d.email) && !deja.has(d.email));
  const enJeu =
    mission.cle === "devis"
      ? candidats.reduce((t, d) => t + montant(d.donnees.devis_montant_brut), 0)
      : null;

  const resultat = sequence
    ? await resultatMission(lecteur, mission, await inscritsDeSequence(tenantId, sequence.id, 1000))
    : null;

  return { candidats: candidats.length, enJeu, exemples: candidats.slice(0, params.nbExemples ?? 0), resultat };
}

/** Ce que la mission a obtenu parmi ceux qu'elle a relancés. */
export async function resultatMission(l: Lecteur, mission: Mission, inscrits: Inscrit[]): Promise<Resultat> {
  const relances = inscrits.filter((i) => i.refNom && i.dernierEnvoiLe);
  if (relances.length === 0) return { gagnes: 0, montant: mission.cle === "devis" || mission.cle === "clients" ? 0 : null };
  const refs = [...new Set(relances.map((i) => i.refNom!))];

  switch (mission.cle) {
    case "devis": {
      let gagnes = 0;
      let total = 0;
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ name: string; status?: string; grand_total?: number }>(
          l, "Quotation", ["name", "status", "grand_total"], [["name", "in", lot]], { limite: lot.length },
        );
        for (const x of lignes) {
          if (x.status === "Ordered" || x.status === "Partially Ordered") {
            gagnes += 1;
            total += montant(x.grand_total);
          }
        }
      }
      return { gagnes, montant: total };
    }
    case "clients": {
      const depuis = new Map(relances.map((i) => [i.refNom!, (i.dernierEnvoiLe ?? i.inscritLe).slice(0, 10)]));
      const plusAncienne = [...depuis.values()].sort()[0];
      const revenus = new Set<string>();
      let total = 0;
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ customer: string; posting_date?: string; grand_total?: number }>(
          l, "Sales Invoice", ["customer", "posting_date", "grand_total"],
          [["docstatus", "=", 1], ["customer", "in", lot], ["posting_date", ">=", plusAncienne]],
          { limite: 2000 },
        );
        for (const x of lignes) {
          const seuil = depuis.get(x.customer);
          if (seuil && String(x.posting_date ?? "").slice(0, 10) >= seuil) {
            revenus.add(x.customer);
            total += montant(x.grand_total);
          }
        }
      }
      return { gagnes: revenus.size, montant: total };
    }
    case "affaires": {
      let gagnes = 0;
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ name: string; status?: string }>(
          l, "CRM Deal", ["name", "status"], [["name", "in", lot]], { limite: lot.length },
        );
        gagnes += lignes.filter((x) => x.status === "Won").length;
      }
      return { gagnes, montant: null };
    }
    case "pistes": {
      let gagnes = 0;
      for (const lot of lots(refs)) {
        const lignes = await lireLignes<{ name: string; status?: string; converted?: number }>(
          l, "CRM Lead", ["name", "status", "converted"], [["name", "in", lot]], { limite: lot.length },
        );
        gagnes += lignes.filter((x) => x.status === "Qualified" || Number(x.converted) === 1).length;
      }
      return { gagnes, montant: null };
    }
  }
}
