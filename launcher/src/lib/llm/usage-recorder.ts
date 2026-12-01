import { withTenant } from "@/lib/db/tenant";
import { computeCost, type CostEstimate } from "@/config/llm-pricing";
import { isDatabaseConfigured } from "@/lib/db/pool";

/**
 * Enregistrement de la consommation LLM.
 *
 * ── Où c'est appelé, et pourquoi là ─────────────────────────────────────────
 *
 * Depuis `callLlm`, le point de sortie unique. C'est la seule position d'où le
 * comptage est exhaustif par construction : un futur appel ajouté ailleurs
 * serait déjà refusé par l'architecture du bouclier PII, donc aucun appel ne
 * peut échapper à la mesure sans d'abord contourner la protection des données.
 *
 * Compter dans la route HTTP aurait raté les appels internes du pipeline
 * (routage, planification), qui coûtent aussi.
 *
 * ── Un échec d'enregistrement ne doit jamais faire échouer l'appel ──────────
 *
 * La réponse du modèle est déjà obtenue et déjà facturée par le fournisseur.
 * Lever ici transformerait un défaut de comptabilité en panne visible pour le
 * client, et — pire — déclencherait le remboursement de crédits d'une réponse
 * parfaitement valide. On journalise donc bruyamment et on continue : la seule
 * conséquence est un trou dans la mesure, signalé dans les journaux.
 */

export interface LlmUsageRecord {
  tenantId: string;
  userId: string | null;
  feature: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  /**
   * Les jetons d'entrée servis depuis le cache du fournisseur, COMPRIS dans
   * `promptTokens`. Facturés à 10 % : sans eux le coût est surestimé (relevé du
   * 13/10/2026 : 43 % des jetons d'entrée). Absent = aucun.
   *
   * ⚠️  Ils entrent dans le COÛT, pas dans une colonne : la table garde le total
   *     des jetons d'entrée, cache compris.
   */
  cachedTokens?: number;
  latencyMs: number | null;
}

export async function recordLlmUsage(record: LlmUsageRecord): Promise<void> {
  if (!isDatabaseConfigured()) return;

  const { costMicros, priceKnown } = computeCost(
    record.model,
    record.promptTokens,
    record.completionTokens,
    record.cachedTokens ?? 0,
  );

  if (!priceKnown) {
    // Signalé une fois par appel : c'est le symptôme d'un modèle ajouté au code
    // sans l'être au catalogue tarifaire, et il rend la marge sous-estimée.
    console.warn(
      `[llm-usage] modèle « ${record.model} » absent du catalogue tarifaire : ` +
        `coût non calculé. Compléter config/llm-pricing.ts.`,
    );
  }

  try {
    await withTenant(record.tenantId, (tx) =>
      tx.query(
        `INSERT INTO llm_usage (
           tenant_id, user_id, feature, provider, model,
           prompt_tokens, completion_tokens, cost_micros, price_known, latency_ms
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          record.tenantId,
          record.userId,
          record.feature,
          record.provider,
          record.model,
          record.promptTokens,
          record.completionTokens,
          costMicros,
          priceKnown,
          record.latencyMs,
        ],
      ),
    );
  } catch (err) {
    console.error(
      `[llm-usage] ENREGISTREMENT PERDU — tenant=${record.tenantId} ` +
        `modèle=${record.model} jetons=${record.promptTokens}+${record.completionTokens}. ` +
        `Le coût est engagé mais ne sera pas compté dans la marge.`,
      err,
    );
  }
}

/**
 * Enregistre une dépense qui ne se compte PAS en jetons : la transcription d'une
 * réunion (à la minute d'audio), la lecture d'un PDF (à la page).
 *
 * ── Pourquoi elle manquait ─────────────────────────────────────────────────
 *
 * Ces deux appels ne passent pas par `callLlm` — on ne masque ni un son ni une
 * image — et n'étaient donc comptés nulle part. L'espace d'exploitation
 * annonçait un « coût de l'IA » auquel il manquait la dépense la plus régulière
 * d'un client de Sessions : une heure de réunion (relevé du 04/10/2026).
 *
 * La ligne va dans la MÊME table, avec zéro jeton et le coût calculé par
 * l'appelant (`coutAudio`, `coutPages`) : le coût par modèle et le total la
 * comptent sans qu'une requête change.
 *
 * Mêmes règles que `recordLlmUsage` : un échec d'enregistrement ne fait jamais
 * échouer le travail — il se journalise, bruyamment.
 */
export async function recordServiceUsage(record: {
  tenantId: string;
  userId: string | null;
  feature: string;
  provider: string;
  model: string;
  cost: CostEstimate;
  latencyMs?: number | null;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;

  if (!record.cost.priceKnown) {
    console.warn(
      `[llm-usage] service « ${record.model} » absent du catalogue tarifaire : ` +
        `coût non calculé. Compléter config/llm-pricing.ts.`,
    );
  }

  try {
    await withTenant(record.tenantId, (tx) =>
      tx.query(
        `INSERT INTO llm_usage (
           tenant_id, user_id, feature, provider, model,
           prompt_tokens, completion_tokens, cost_micros, price_known, latency_ms
         ) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, $7, $8)`,
        [
          record.tenantId,
          record.userId,
          record.feature,
          record.provider,
          record.model,
          record.cost.costMicros,
          record.cost.priceKnown,
          record.latencyMs ?? null,
        ],
      ),
    );
  } catch (err) {
    console.error(
      `[llm-usage] ENREGISTREMENT PERDU — tenant=${record.tenantId} service=${record.model}. ` +
        `Le coût est engagé mais ne sera pas compté dans la marge.`,
      err,
    );
  }
}
