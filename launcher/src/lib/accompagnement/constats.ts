import "server-only";

import type { ConstatDeBase, EtapeAccompagnement } from "@/config/accompagnement";
import { withTenant } from "@/lib/db/tenant";
import { lireConnexion } from "@/lib/facturation-electronique/connexion";
import { callMethodOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { metierDeLEntreprise } from "@/lib/metier/depot";
import { lireEntreprise } from "@/lib/tenancy/entreprise";
import { resolveTenantTarget, type FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * Ce qui est FAIT, constaté dans les données de l'entreprise — sans rien
 * demander à la personne.
 *
 * ── Trois réponses, et la troisième compte ─────────────────────────────────
 *
 *   • `fait: true`  — c'est là : « 3 clients enregistrés » ;
 *   • `fait: false` — on a regardé, il n'y a rien ;
 *   • `fait: null`  — on n'a pas pu regarder (Frappe injoignable, site encore
 *     en préparation). L'écran ne dit alors NI « fait » NI « à faire » : dire
 *     « vous n'avez aucun client » sur une panne de lecture serait affirmer au
 *     client que ses données n'existent pas (la règle du tableau de bord).
 */

export interface Constatation {
  fait: boolean | null;
  /** Ce qui a été vu : « 3 clients enregistrés ». */
  detail?: string;
}

export interface Personne {
  tenantId: string;
  tenantName: string;
  userId: string;
}

const nombre = (n: number) => new Intl.NumberFormat("fr-FR").format(n);

/** Le résultat d'un compte : fait dès la première fiche. */
function compte(n: number, [un, plusieurs]: readonly [string, string]): Constatation {
  return n > 0 ? { fait: true, detail: `${nombre(n)} ${n > 1 ? plusieurs : un}` } : { fait: false };
}

async function compterEnBase(p: Personne, sql: string, params: unknown[] = []): Promise<number> {
  return withTenant(p.tenantId, async (tx) => {
    const { rows } = await tx.query<{ n: string | number }>(sql, params);
    return Number(rows[0]?.n ?? 0);
  });
}

async function constatDeBase(cle: ConstatDeBase, p: Personne): Promise<Constatation> {
  switch (cle) {
    case "entreprise": {
      const e = await lireEntreprise(p.tenantName);
      if (!e) return { fait: null };
      // L'identité qui part sur chaque devis et chaque facture : le SIREN, et de
      // quoi joindre l'entreprise.
      const fait = Boolean(e.siren && (e.telephone || e.email));
      return fait ? { fait, detail: `SIREN ${e.siren}` } : { fait };
    }
    case "metier": {
      const metier = await metierDeLEntreprise(p.tenantId);
      return metier ? { fait: true } : { fait: false };
    }
    case "facturation-electronique": {
      const c = await lireConnexion(p.tenantId);
      return c && !c.rompue ? { fait: true, ...(c.entrepriseNom ? { detail: `Reliée : ${c.entrepriseNom}` } : {}) } : { fait: false };
    }
    case "equipe": {
      // Un deuxième compte, ou une invitation en attente : l'équipe est en route.
      // Une invitation acceptée est devenue un compte — elle ne compte qu'une fois.
      const n = await compterEnBase(
        p,
        "SELECT (SELECT count(*) FROM users) - 1 + (SELECT count(*) FROM invitations WHERE accepted_at IS NULL) AS n",
      );
      return compte(n, ["collaborateur invité", "collaborateurs invités"]);
    }
    case "messagerie":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM mail_boites"), ["boîte reliée", "boîtes reliées"]);
    case "pointage":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM pointage_bornes WHERE active"), ["borne installée", "bornes installées"]);
    case "planning":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM planning_creneaux"), ["créneau posé", "créneaux posés"]);
    case "assistant":
      // SES conversations : c'est à lui qu'on apprend à s'en servir. Avec
      // n'importe quel assistant — celui du CRM (`atelier_conversations`) comme
      // ceux de la gestion, des RH ou la Conversation IA (`ia_conversations`).
      return compte(
        await compterEnBase(
          p,
          "SELECT (SELECT count(*) FROM atelier_conversations WHERE auteur = $1) + (SELECT count(*) FROM ia_conversations WHERE auteur = $1) AS n",
          [p.userId],
        ),
        ["conversation avec un assistant", "conversations avec un assistant"],
      );
    case "preferences-ia":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM ai_preferences"), ["réglage enregistré", "réglages enregistrés"]);
    case "sessions":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM ia_sessions"), ["session enregistrée", "sessions enregistrées"]);
    case "autopilot":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM autopilot_taches"), ["tâche programmée", "tâches programmées"]);
    case "marches":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM marches_suivis WHERE etat = 'suivie'"), ["marché suivi", "marchés suivis"]);
    case "agenda":
      // SON lien : chacun branche son propre agenda.
      return compte(
        await compterEnBase(p, "SELECT count(*) AS n FROM agenda_abonnements WHERE user_id = $1 AND actif", [p.userId]),
        ["lien d'agenda créé", "liens d'agenda créés"],
      );
    case "marketseek":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM marketseek_etudes"), ["étude lancée", "études lancées"]);
    case "growth":
      return compte(await compterEnBase(p, "SELECT count(*) AS n FROM growth_sequences"), ["séquence préparée", "séquences préparées"]);
  }
}

async function constatFrappe(
  cible: Promise<FrappeTarget>,
  doctype: string,
  filtres: unknown[],
  mot: readonly [string, string],
): Promise<Constatation> {
  const n = await callMethodOnTarget<number>(await cible, "frappe.client.get_count", { doctype, filters: filtres });
  return compte(Number(n) || 0, mot);
}

/**
 * Lectures simultanées dans Frappe, au plus.
 *
 * Le logiciel de gestion d'un espace sert ses pages avec quelques processus.
 * Vingt comptes lancés d'un coup, au chargement d'une page, les occupaient
 * tous — et la liste que la personne venait d'ouvrir attendait derrière.
 */
export const LECTURES_FRAPPE_SIMULTANEES = 3;

/** Une file : `n` tâches au plus en même temps, les autres attendent leur tour. */
export function file(n: number): <T>(tache: () => Promise<T>) => Promise<T> {
  let actives = 0;
  const attente: (() => void)[] = [];
  return async (tache) => {
    if (actives >= n) await new Promise<void>((r) => attente.push(r));
    actives++;
    try {
      return await tache();
    } finally {
      actives--;
      attente.shift()?.();
    }
  };
}

/**
 * Constate chacune de ces étapes. Une lecture qui échoue rend `fait: null` pour
 * SON étape seulement : les autres répondent.
 */
export async function constater(
  etapes: readonly EtapeAccompagnement[],
  p: Personne,
): Promise<Record<string, Constatation>> {
  // Une seule résolution du site pour toutes les lectures dans Frappe — et
  // seulement s'il y en a une à faire.
  let cible: Promise<FrappeTarget> | null = null;
  const leSite = () => (cible ??= resolveTenantTarget(p.tenantId));
  const aSonTour = file(LECTURES_FRAPPE_SIMULTANEES);

  const resultats = await Promise.allSettled(
    etapes.map(async (e): Promise<[string, Constatation]> => {
      const c = e.constat;
      if (!c) return [e.id, { fait: false }];
      if ("base" in c) return [e.id, await constatDeBase(c.base, p)];
      return [e.id, await aSonTour(() => constatFrappe(leSite(), c.frappe, c.filtres ?? [], c.mot))];
    }),
  );

  const parEtape: Record<string, Constatation> = {};
  resultats.forEach((r, i) => {
    if (r.status === "fulfilled") parEtape[r.value[0]] = r.value[1];
    else {
      parEtape[etapes[i].id] = { fait: null };
      console.error(`[accompagnement] constat impossible : ${etapes[i].id}`, r.reason);
    }
  });
  return parEtape;
}
