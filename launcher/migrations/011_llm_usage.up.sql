-- ═════════════════════════════════════════════════════════════════════════════
-- 011 — Consommation LLM et coût réel
--
-- ── Ce qui manquait ─────────────────────────────────────────────────────────
--
-- `credit_transactions` enregistre ce que le CLIENT paie en crédits, et retient
-- le modèle utilisé. Mais pas les jetons. Or c'est le nombre de jetons — et lui
-- seul — qui détermine ce que NOUS payons au fournisseur : deux requêtes sur le
-- même modèle facturées 2 crédits chacune peuvent coûter dix fois plus l'une que
-- l'autre selon la longueur du contexte.
--
-- Sans cette table, la marge n'est pas calculable. Elle ne l'est pas non plus
-- rétroactivement : la réponse de Mistral porte `usage`, mais elle était jetée.
-- Le comptage démarre donc à cette migration, et le tableau de bord annonce sa
-- période de couverture plutôt que de laisser croire à un historique complet.
--
-- ── Pourquoi le coût est FIGÉ à l'écriture ──────────────────────────────────
--
-- Les tarifs des fournisseurs changent. Recalculer un coût passé avec le tarif
-- du jour donnerait une marge historique fausse — et qui bougerait toute seule à
-- chaque évolution de prix. `cost_micros` est donc calculé une fois, au moment
-- de l'appel, et ne bouge plus.
--
-- L'unité est le MICRO-EURO (1e-6 €) : un appel de quelques centaines de jetons
-- coûte une fraction de centime, que des centimes entiers arrondiraient à zéro.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE llm_usage (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Conservé même si le compte disparaît : le coût, lui, a bien été engagé.
  user_id           uuid REFERENCES users(id) ON DELETE SET NULL,

  feature           varchar(64)  NOT NULL,
  provider          varchar(32)  NOT NULL DEFAULT 'mistral',
  model             varchar(128) NOT NULL,

  prompt_tokens     integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),

  -- Coût en micro-euros, figé au tarif en vigueur lors de l'appel.
  cost_micros       bigint NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),

  -- Faux si le modèle n'était pas au catalogue tarifaire. Le coût vaut alors 0,
  -- et le tableau de bord doit le DIRE au lieu de présenter un total minoré
  -- comme s'il était complet.
  price_known       boolean NOT NULL DEFAULT true,

  latency_ms        integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
  created_at        timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE llm_usage IS
  'Consommation LLM par appel : jetons et coût fournisseur figé au tarif du '
  'moment. Distincte de credit_transactions, qui enregistre ce que le client '
  'paie ; la marge est la différence entre les deux.';

COMMENT ON COLUMN llm_usage.cost_micros IS
  'Coût fournisseur en micro-euros (1e-6 €), figé à l''écriture. Ne jamais '
  'recalculer a posteriori : les tarifs changent et l''historique deviendrait faux.';

-- Le tableau de bord agrège sur toute la population par période : c'est l'accès
-- dominant, et sans cet index il ferait un parcours complet à chaque affichage.
CREATE INDEX llm_usage_created_idx ON llm_usage (created_at DESC);
-- Consommation d'un client donné, pour son propre suivi.
CREATE INDEX llm_usage_tenant_idx  ON llm_usage (tenant_id, created_at DESC);
-- Répartition par modèle, pour savoir lequel pèse sur la facture.
CREATE INDEX llm_usage_model_idx   ON llm_usage (model, created_at DESC);

-- ── Cloisonnement ───────────────────────────────────────────────────────────
--
-- Même régime que le reste : un client ne voit que sa consommation. FORCE, pour
-- que le propriétaire des tables y soit soumis lui aussi.
ALTER TABLE llm_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE llm_usage FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON llm_usage
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- L'application écrit et lit sa propre consommation. Aucune suppression : une
-- ligne de coût ne s'efface pas, c'est une pièce comptable.
GRANT SELECT, INSERT ON llm_usage TO nodeos_app;
GRANT SELECT ON llm_usage TO nodeos_worker;
