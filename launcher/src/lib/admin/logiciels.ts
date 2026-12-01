import "server-only";

import { LOGICIELS } from "@/config/vitrine";
import { PLANS } from "@/config/plans";
import { IA_NODE_CAD } from "@/config/node-cad";
import { withAdminRead } from "@/lib/db/admin";
import type { TenantTx } from "@/lib/db/tenant";
import { completerJours, jourISO, type PointSerie } from "@/lib/admin/jours";
import {
  ACTIVITE_DU_LOGICIEL,
  APPLICATIONS_DU_LOGICIEL,
  cheminDuLogiciel,
  coutNodeIaEuros,
  logicielDeLaFonction,
  type StatutNodeIa,
} from "@/lib/admin/correspondance-logiciels";
import { accesIa } from "@/lib/node-cad/ia";

/**
 * Les statistiques de chaque logiciel, et de NØDE CAD avec ses comptes
 * (25/10/2026). Lues par `/api/admin/logiciels`, montrées sur `/admin/logiciels`.
 *
 * ⚠️  Ce que chaque chiffre vaut — dit aussi à l'écran :
 *   • NØDE OS : des ENTREPRISES actives, jamais des personnes (décision du
 *     01/09/2026) ; les écrans ouverts par `vues_ecrans` ; le coût IA MESURÉ
 *     au jeton (`llm_usage`) ; les visites de la page publique par la
 *     fréquentation maison (`audience_publique`), cookies refusés compris.
 *     Trois logiciels n'enregistrent pas d'écrans : leur activité se lit dans
 *     leurs propres tables (conversations, exécutions, bornes).
 *   • NØDE CAD : des COMPTES, c'est-à-dire des adresses — ce sont les clients
 *     directs de l'éditeur, pas les salariés d'une entreprise cliente. Leur
 *     adresse est montrée parce qu'un essai demandé s'accorde à la main
 *     (`ops/node-cad/accorder-essai.sh <adresse>`). Le revenu est THÉORIQUE
 *     (abonnés × 29 € HT), le coût de NØDE IA ESTIMÉ au tarif Mistral relevé.
 *
 * Tout en `withAdminRead` (rôle de lecture globale, SELECT seul). Les lectures
 * d'activité propres à un logiciel passent chacune par un point de reprise :
 * un droit retiré sur l'une de ces tables donne « non mesuré », pas une page
 * blanche.
 */

export const FENETRES_LOGICIELS = [7, 30, 90, 365] as const;

export interface StatLogiciel {
  id: string;
  nom: string;
  forfait: string;
  /** `ecrans` : la mesure d'écrans ; `activite` : une table propre ; `null` : rien de lisible. */
  mesure: "ecrans" | "activite" | null;
  /** Entreprises actives sur la période (écrans ouverts, ou activité propre). */
  entreprises: number | null;
  /** Écrans ouverts sur la période (logiciels mesurés par écran). */
  vues: number | null;
  /** Pour les logiciels sans écrans : ce qui se compte, et combien. */
  activite: { libelle: string; valeur: number } | null;
  /** Écrans ouverts par jour, pour la petite courbe (vide sans mesure d'écran). */
  parJour: number[];
  ia: { appels: number; coutEuros: number };
  /** Visites de sa page publique `/logiciels/<id>`. */
  visitesPage: number;
}

export interface CompteCad {
  email: string;
  creeLe: string;
  telechargements: number;
  dernierLe: string | null;
  statut: StatutNodeIa;
  /** Fin de l'essai, ou de la période payée. */
  jusquAu: string | null;
  essaiDemandeLe: string | null;
  mois: { demandes: number; jetons: number; pagesOcr: number; coutEuros: number };
}

export interface StatsLogiciels {
  jours: number;
  aujourdhui: string;
  os: {
    entreprises: number;
    entreprisesActives: number;
    /** Comptes utilisateurs, toutes entreprises confondues. `null` si illisible. */
    utilisateurs: number | null;
    logiciels: StatLogiciel[];
    /** Le coût IA qu'aucune fonction ne rattache à un logiciel. */
    iaHorsLogiciel: { appels: number; coutEuros: number };
  };
  cad: {
    comptes: number;
    nouveaux: number;
    telechargements: number;
    abonnes: number;
    essais: number;
    essaisDemandes: number;
    /** Abonnés × prix affiché : THÉORIQUE, l'encaissé est chez Stripe. */
    revenuMensuelCents: number;
    mois: { libelle: string; demandes: number; jetonsEntree: number; jetonsSortie: number; pagesOcr: number; coutEuros: number };
    /** Visites de la page /cad. La version web (/cad/app) est servie par Caddy : la fréquentation ne la voit pas. */
    visitesPage: number;
    inscriptions: PointSerie[];
    liste: CompteCad[];
  };
}

/** Une lecture facultative : un refus de droit rend `null` sans casser la transaction. */
async function facultatif<T>(tx: TenantTx, nom: string, lire: () => Promise<T>): Promise<T | null> {
  await tx.query(`SAVEPOINT ${nom}`);
  try {
    const r = await lire();
    await tx.query(`RELEASE SAVEPOINT ${nom}`);
    return r;
  } catch (error) {
    await tx.query(`ROLLBACK TO SAVEPOINT ${nom}`);
    console.error(`[admin] lecture « ${nom} » impossible`, error);
    return null;
  }
}

const n = (v: string | number | null | undefined) => Number(v ?? 0) || 0;
const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

function statutDe(
  c: { abonnement_statut: string | null; abonnement_fin: Date | null; essai_fin: Date | null; essai_demande_le: Date | null },
  maintenant: Date,
): StatutNodeIa {
  // La règle même de NØDE CAD : un compte « abonné » ici est un compte à qui
  // NØDE IA répond, ni plus ni moins.
  const acces = accesIa(
    { id: "", email: "", stripe_customer_id: null, abonnement_id: null, jetons_valides_apres: null, ...c },
    maintenant,
  );
  if (acces.formule === "abonnement") return "abonne";
  if (acces.formule === "essai") return "essai";
  if (c.abonnement_statut === "past_due") return "impaye";
  if (c.essai_fin) return "essai-termine";
  if (c.essai_demande_le) return "essai-demande";
  return "sans";
}

export async function chargerLogiciels(jours: number): Promise<StatsLogiciels> {
  return withAdminRead(async (tx) => {
    const maintenant = new Date();
    const aujourdhui = jourISO(maintenant);

    // ── NØDE OS : le parc ────────────────────────────────────────────────────
    const { rows: parc } = await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM tenants`);
    const utilisateurs = await facultatif(tx, "utilisateurs", async () => {
      const { rows } = await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM users`);
      return n(rows[0]?.n);
    });

    // ── Écrans ouverts : par application et entreprise, puis par jour ───────
    const { rows: couples } = await tx.query<{ application: string; tenant_id: string; vues: string }>(
      `SELECT application, tenant_id::text, sum(vues)::text AS vues
         FROM vues_ecrans
        WHERE jour > current_date - $1::integer
        GROUP BY 1, 2`,
      [jours],
    );
    const { rows: parJour } = await tx.query<{ application: string; jour: string; vues: string }>(
      `SELECT application, jour::text, sum(vues)::text AS vues
         FROM vues_ecrans
        WHERE jour > current_date - $1::integer
        GROUP BY 1, 2`,
      [jours],
    );
    const actives = new Set(couples.map((c) => c.tenant_id));

    // ── IA : par fonction, rangée par logiciel ───────────────────────────────
    const { rows: ia } = await tx.query<{ feature: string; appels: string; micros: string }>(
      `SELECT feature, count(*)::text AS appels, coalesce(sum(cost_micros), 0)::text AS micros
         FROM llm_usage
        WHERE created_at > now() - ($1::int || ' days')::interval
        GROUP BY 1`,
      [jours],
    );
    const iaPar = new Map<string, { appels: number; coutEuros: number }>();
    const horsLogiciel = { appels: 0, coutEuros: 0 };
    for (const r of ia) {
      const id = logicielDeLaFonction(r.feature);
      const cible = id ? (iaPar.get(id) ?? { appels: 0, coutEuros: 0 }) : horsLogiciel;
      cible.appels += n(r.appels);
      cible.coutEuros += n(r.micros) / 1e6;
      if (id) iaPar.set(id, cible);
    }

    // ── Visites des pages publiques ──────────────────────────────────────────
    const { rows: visites } = await tx.query<{ chemin: string; vues: string }>(
      `SELECT chemin, sum(vues)::text AS vues
         FROM audience_publique
        WHERE jour > current_date - $1::integer
          AND (chemin LIKE '/logiciels/%' OR chemin = '/cad')
        GROUP BY 1`,
      [jours],
    );
    const visitesDe = (chemin: string) => n(visites.find((v) => v.chemin === chemin)?.vues);

    // ── Activité des logiciels sans écrans mesurés ───────────────────────────
    const conversation = await facultatif(tx, "conversations", async () => {
      const { rows } = await tx.query<{ n: string; entreprises: string }>(
        `SELECT count(*)::text AS n, count(DISTINCT tenant_id)::text AS entreprises
           FROM ia_conversations
          WHERE module = 'conversation' AND cree_le > now() - ($1::int || ' days')::interval`,
        [jours],
      );
      return { valeur: n(rows[0]?.n), entreprises: n(rows[0]?.entreprises) };
    });
    const autopilot = await facultatif(tx, "autopilot", async () => {
      const { rows } = await tx.query<{ n: string; entreprises: string }>(
        `SELECT count(*)::text AS n, count(DISTINCT tenant_id)::text AS entreprises
           FROM autopilot_executions
          WHERE demarre_le > now() - ($1::int || ' days')::interval`,
        [jours],
      );
      return { valeur: n(rows[0]?.n), entreprises: n(rows[0]?.entreprises) };
    });
    const pointage = await facultatif(tx, "pointage", async () => {
      const { rows } = await tx.query<{ n: string; entreprises: string }>(
        `SELECT count(*) FILTER (WHERE active)::text AS n,
                count(DISTINCT tenant_id) FILTER (WHERE derniere_activite > now() - ($1::int || ' days')::interval)::text AS entreprises
           FROM pointage_bornes`,
        [jours],
      );
      return { valeur: n(rows[0]?.n), entreprises: n(rows[0]?.entreprises) };
    });
    const activites: Record<string, { valeur: number; entreprises: number } | null> = { conversation, autopilot, pointage };

    const logiciels: StatLogiciel[] = LOGICIELS.map((l) => {
      const applications = APPLICATIONS_DU_LOGICIEL[l.id] ?? [];
      const iaDuLogiciel = iaPar.get(l.id) ?? { appels: 0, coutEuros: 0 };
      const base = {
        id: l.id,
        nom: l.nom,
        forfait: PLANS[l.forfait].labelFr,
        ia: iaDuLogiciel,
        visitesPage: visitesDe(cheminDuLogiciel(l.id)),
      };
      if (applications.length > 0) {
        const lignes = couples.filter((c) => applications.includes(c.application));
        const points = completerJours(
          Object.values(
            parJour
              .filter((p) => applications.includes(p.application))
              .reduce<Record<string, PointSerie>>((acc, p) => {
                const deja = acc[p.jour] ?? { jour: p.jour, valeur: 0, secondaire: 0 };
                deja.valeur += n(p.vues);
                acc[p.jour] = deja;
                return acc;
              }, {}),
          ),
          jours,
          aujourdhui,
        );
        return {
          ...base,
          mesure: "ecrans" as const,
          entreprises: new Set(lignes.map((c) => c.tenant_id)).size,
          vues: lignes.reduce((s, c) => s + n(c.vues), 0),
          activite: null,
          parJour: points.map((p) => p.valeur),
        };
      }
      const a = activites[l.id];
      return {
        ...base,
        mesure: a ? ("activite" as const) : null,
        entreprises: a ? a.entreprises : null,
        vues: null,
        activite: a && ACTIVITE_DU_LOGICIEL[l.id] ? { libelle: ACTIVITE_DU_LOGICIEL[l.id], valeur: a.valeur } : null,
        parJour: [],
      };
    });

    // ── NØDE CAD ─────────────────────────────────────────────────────────────
    const { rows: comptes } = await tx.query<{
      id: string;
      email: string;
      cree_le: Date;
      telechargements: number;
      dernier_le: Date | null;
      abonnement_statut: string | null;
      abonnement_fin: Date | null;
      essai_fin: Date | null;
      essai_demande_le: Date | null;
    }>(
      `SELECT id::text, email, cree_le, telechargements, dernier_le,
              abonnement_statut, abonnement_fin, essai_fin, essai_demande_le
         FROM node_cad_comptes
        ORDER BY cree_le DESC`,
    );
    const { rows: conso } = await tx.query<{
      compte_id: string;
      demandes: string;
      jetons_entree: string;
      jetons_sortie: string;
      pages_ocr: string;
    }>(
      `SELECT compte_id::text, demandes::text, jetons_entree::text, jetons_sortie::text, pages_ocr::text
         FROM node_cad_ia_conso
        WHERE mois = date_trunc('month', (now() AT TIME ZONE 'Europe/Paris'))::date`,
    );
    const { rows: inscriptionsCad } = await tx.query<{ jour: string; n: string }>(
      `SELECT (cree_le AT TIME ZONE 'Europe/Paris')::date::text AS jour, count(*)::text AS n
         FROM node_cad_comptes
        WHERE cree_le > now() - ($1::int || ' days')::interval
        GROUP BY 1 ORDER BY 1`,
      [jours],
    );

    const consoDe = new Map(conso.map((c) => [c.compte_id, c]));
    const liste: CompteCad[] = comptes.map((c) => {
      const m = consoDe.get(c.id);
      const statut = statutDe(c, maintenant);
      return {
        email: c.email,
        creeLe: iso(c.cree_le) ?? "",
        telechargements: n(c.telechargements),
        dernierLe: iso(c.dernier_le),
        statut,
        jusquAu: statut === "essai" || statut === "essai-termine" ? iso(c.essai_fin) : iso(c.abonnement_fin),
        essaiDemandeLe: iso(c.essai_demande_le),
        mois: {
          demandes: n(m?.demandes),
          jetons: n(m?.jetons_entree) + n(m?.jetons_sortie),
          pagesOcr: n(m?.pages_ocr),
          coutEuros: coutNodeIaEuros(n(m?.jetons_entree), n(m?.jetons_sortie)),
        },
      };
    });
    const somme = (cle: "demandes" | "jetons_entree" | "jetons_sortie" | "pages_ocr") => conso.reduce((s, c) => s + n(c[cle]), 0);
    const abonnes = liste.filter((c) => c.statut === "abonne").length;
    const debutFenetre = maintenant.getTime() - jours * 86_400_000;

    return {
      jours,
      aujourdhui,
      os: {
        entreprises: n(parc[0]?.n),
        entreprisesActives: actives.size,
        utilisateurs,
        logiciels,
        iaHorsLogiciel: horsLogiciel,
      },
      cad: {
        comptes: liste.length,
        nouveaux: comptes.filter((c) => new Date(c.cree_le).getTime() > debutFenetre).length,
        telechargements: liste.reduce((s, c) => s + c.telechargements, 0),
        abonnes,
        essais: liste.filter((c) => c.statut === "essai").length,
        essaisDemandes: liste.filter((c) => c.statut === "essai-demande").length,
        revenuMensuelCents: abonnes * IA_NODE_CAD.prixCentimes,
        mois: {
          libelle: new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "Europe/Paris" }).format(maintenant),
          demandes: somme("demandes"),
          jetonsEntree: somme("jetons_entree"),
          jetonsSortie: somme("jetons_sortie"),
          pagesOcr: somme("pages_ocr"),
          coutEuros: coutNodeIaEuros(somme("jetons_entree"), somme("jetons_sortie")),
        },
        visitesPage: visitesDe("/cad"),
        inscriptions: completerJours(
          inscriptionsCad.map((r) => ({ jour: r.jour, valeur: n(r.n), secondaire: 0 })),
          jours,
          aujourdhui,
        ),
        liste,
      },
    };
  });
}
