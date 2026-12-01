import "server-only";

import { withTenant, withoutTenant } from "@/lib/db/tenant";
import { identifiantValide } from "@/lib/marches/annonce";
import type { AvisConnu } from "@/lib/marches/assistant/passe";
import { lireFaits, metierEnClairPropre } from "@/lib/marches/fiche";
import { AVIS_POUR_VOUS, type AvisPourVous, type FicheDeMarche, type Pertinence } from "@/lib/marches/fiche-type";

/**
 * Ce que l'assistant des marchés a écrit, en base (migration 079).
 *
 * Trois tables, deux régimes :
 *
 *   • `marches_fiches` — une ligne par AVIS, la même pour toutes les
 *     entreprises : rien d'un client n'y figure, elle se lit et s'écrit SANS
 *     contexte d'entreprise (`withoutTenant`) ;
 *   • `marches_pertinences` et `marches_metiers` — par entreprise, cloisonnées
 *     comme le reste (`withTenant`).
 *
 * ⚠️  Rien n'est supprimé d'ici, sauf le métier qu'un Dirigeant efface : c'est
 *     la purge (`ops/purger-donnees-perimees.sh`) qui retire les fiches, quatre
 *     mois après la date limite du marché.
 */

export interface FicheGardee {
  /** Les textes sont VIDES quand l'assistant n'a pas su écrire une fiche qu'on puisse garder ; les faits, eux, sont là. */
  fiche: FicheDeMarche;
  /** Le numéro de la consigne qui l'a écrite. */
  version: number;
  /** Combien de fois elle a été demandée au modèle, pour cette consigne. */
  essais: number;
}

const surs = (ids: readonly string[]): string[] => [...new Set(ids.filter(identifiantValide))];

/** Les fiches gardées de ces avis, par numéro — toutes consignes confondues : à l'appelant de voir si elle est à refaire. */
export async function lireLesFiches(ids: readonly string[]): Promise<Map<string, FicheGardee>> {
  const voulus = surs(ids);
  if (voulus.length === 0) return new Map();
  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ annonce: string; titre: string; en_clair: string; pour_qui: string; faits: unknown; version: number; essais: number }>(
      `SELECT annonce, titre, en_clair, pour_qui, faits, version, essais FROM marches_fiches WHERE annonce = ANY($1::varchar[])`,
      [voulus],
    );
    return new Map(rows.map((r) => [r.annonce, { fiche: { titre: r.titre, enClair: r.en_clair, pourQui: r.pour_qui, faits: lireFaits(r.faits) }, version: Number(r.version), essais: Number(r.essais) }]));
  });
}

/**
 * Garde la fiche d'un avis — ou, quand ses textes sont vides, le fait qu'on l'a
 * demandée sans rien obtenir de gardable (les faits lus par le code restent).
 *
 * Réécrite pour la même consigne, elle compte un essai de plus ; pour une
 * consigne nouvelle, le compte repart.
 */
export async function garderLaFiche(annonce: string, fiche: FicheDeMarche, version: number, echeance: string | null): Promise<void> {
  if (!identifiantValide(annonce)) return;
  await withoutTenant((tx) =>
    tx.query(
      `INSERT INTO marches_fiches (annonce, titre, en_clair, pour_qui, faits, echeance, version, essais, ecrite_le)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 1, now())
       ON CONFLICT (annonce) DO UPDATE
         SET titre = EXCLUDED.titre, en_clair = EXCLUDED.en_clair, pour_qui = EXCLUDED.pour_qui,
             faits = EXCLUDED.faits, echeance = EXCLUDED.echeance,
             essais = CASE WHEN marches_fiches.version = EXCLUDED.version THEN LEAST(marches_fiches.essais + 1, 9) ELSE 1 END,
             version = EXCLUDED.version, ecrite_le = now()`,
      [annonce, fiche.titre, fiche.enClair, fiche.pourQui, JSON.stringify(fiche.faits), echeance && /^\d{4}-\d{2}-\d{2}$/.test(echeance) ? echeance : null, version],
    ),
  );
}

/** Combien de fiches ont été demandées au modèle depuis minuit (heure de la base) : de quoi tenir un plafond de dépense par jour. */
export async function fichesDemandeesAujourdHui(): Promise<number> {
  return withoutTenant(async (tx) => {
    const { rows } = await tx.query<{ n: string }>(`SELECT count(*) AS n FROM marches_fiches WHERE ecrite_le >= date_trunc('day', now())`);
    return Number(rows[0]?.n ?? 0);
  });
}

const estUnAvis = (v: string): v is AvisPourVous => (AVIS_POUR_VOUS as readonly string[]).includes(v);
/** Ce que la base écrit d'un marché soumis au modèle dont aucun avis utilisable n'est revenu. */
const SANS_AVIS = "aucun";

/**
 * Ce qu'on sait des avis « votre métier ? » de cette entreprise sur ces
 * marchés, par numéro — y compris ceux qui ont été demandés sans réponse
 * utilisable (`pertinence` nul) : c'est ce qui empêche de les redemander sans fin.
 */
export async function lireLesPertinences(tenantId: string, ids: readonly string[]): Promise<Map<string, AvisConnu>> {
  const voulus = surs(ids);
  if (voulus.length === 0) return new Map();
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ annonce: string; avis: string; raison: string; empreinte: string; essais: number }>(
      `SELECT annonce, avis, raison, empreinte, essais FROM marches_pertinences WHERE tenant_id = $1 AND annonce = ANY($2::varchar[])`,
      [tenantId, voulus],
    );
    return new Map(rows.map((r) => [r.annonce, { pertinence: estUnAvis(r.avis) ? { avis: r.avis, raison: r.raison } : null, empreinte: r.empreinte, essais: Number(r.essais) }]));
  });
}

/**
 * Garde — ou remplace — ce que l'assistant a rendu d'après CE métier
 * (`empreinte`). Un marché resté sans avis est gardé aussi, comme tel : demandé
 * de nouveau sans plus de succès pour le même métier, il compte un essai de
 * plus ; pour un autre métier, ou dès qu'un avis est rendu, le compte repart.
 */
export async function garderLesPertinences(tenantId: string, empreinte: string, avis: readonly { annonce: string; pertinence: Pertinence | null }[]): Promise<void> {
  const gardes = avis.filter((a) => identifiantValide(a.annonce));
  if (gardes.length === 0) return;
  await withTenant(tenantId, async (tx) => {
    for (const a of gardes) {
      await tx.query(
        `INSERT INTO marches_pertinences (tenant_id, annonce, avis, raison, empreinte, essais, juge_le)
         VALUES ($1, $2, $3, $4, $5, 1, now())
         ON CONFLICT (tenant_id, annonce) DO UPDATE
           SET avis = EXCLUDED.avis, raison = EXCLUDED.raison,
               essais = CASE WHEN marches_pertinences.empreinte = EXCLUDED.empreinte AND marches_pertinences.avis = '${SANS_AVIS}' AND EXCLUDED.avis = '${SANS_AVIS}'
                             THEN LEAST(marches_pertinences.essais + 1, 9) ELSE 1 END,
               empreinte = EXCLUDED.empreinte, juge_le = now()
           WHERE marches_pertinences.tenant_id = EXCLUDED.tenant_id`,
        [tenantId, a.annonce, a.pertinence?.avis ?? SANS_AVIS, a.pertinence?.raison ?? "", empreinte],
      );
    }
  });
}

/** La phrase par laquelle le Dirigeant dit son métier ; vide tant qu'il n'a rien écrit. */
export async function lireLeMetier(tenantId: string): Promise<string> {
  return withTenant(tenantId, async (tx) => {
    const { rows } = await tx.query<{ phrase: string }>(`SELECT phrase FROM marches_metiers WHERE tenant_id = $1`, [tenantId]);
    return metierEnClairPropre(rows[0]?.phrase ?? "");
  });
}

/**
 * Écrit — ou efface, quand elle est vide — la phrase du métier, et rend ce qui
 * est gardé.
 *
 * Les avis déjà rendus ne sont pas touchés ici : ils portent l'empreinte de
 * l'ancien métier, et la tâche de fond les rejuge.
 */
export async function ecrireLeMetier(tenantId: string, brut: unknown): Promise<string> {
  const phrase = metierEnClairPropre(brut);
  await withTenant(tenantId, (tx) =>
    phrase
      ? tx.query(
          `INSERT INTO marches_metiers (tenant_id, phrase, modifie_le) VALUES ($1, $2, now())
           ON CONFLICT (tenant_id) DO UPDATE SET phrase = EXCLUDED.phrase, modifie_le = now()
           WHERE marches_metiers.tenant_id = EXCLUDED.tenant_id`,
          [tenantId, phrase],
        )
      : tx.query(`DELETE FROM marches_metiers WHERE tenant_id = $1`, [tenantId]),
  );
  return phrase;
}
