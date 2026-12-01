-- ═══════════════════════════════════════════════════════════════════════════
-- Index d'amorçage des impayés (hors RLS)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le mur rencontré par la migration 016 ───────────────────────────────────
--
-- La tâche d'annulation devait balayer `tenants` à la recherche des impayés de
-- plus de trois jours. Impossible : la politique RLS de `tenants` est
-- `id = app_current_tenant()`, et une tâche de fond n'a par nature AUCUN tenant
-- courant. Mesuré — `nodeos_worker` voyait 0 ligne, sans erreur ni avertissement.
-- La règle des 3 jours n'aurait donc jamais rien annulé, en silence.
--
-- C'est exactement le piège déjà documenté pour la suppression d'entreprise :
-- hors contexte, la ligne est invisible et l'opération porte sur zéro ligne.
--
-- ── Le motif retenu : celui qui existe déjà ─────────────────────────────────
--
-- `stripe_customer_lookup` résout le même problème pour les webhooks : une
-- petite table SANS RLS, maintenue par trigger, qui ne contient QUE des
-- identifiants — aucune donnée métier, donc aucune fuite inter-clients possible
-- même si elle était lue en entier.
--
-- On s'y conforme plutôt que d'affaiblir la RLS de `tenants` ou d'accorder
-- `BYPASSRLS` au worker, deux solutions qui ouvriraient bien plus que ce
-- problème ne l'exige.
CREATE TABLE IF NOT EXISTS past_due_lookup (
  tenant_id              UUID PRIMARY KEY,
  stripe_subscription_id TEXT,
  past_due_since         TIMESTAMPTZ NOT NULL
);

COMMENT ON TABLE past_due_lookup IS
  'Index des abonnements impayés (tenant → date du premier échec). SANS RLS, '
  'comme stripe_customer_lookup : une tâche de fond n''a pas de tenant courant '
  'et ne verrait rien autrement. Ne contient QUE des identifiants. '
  'Maintenu par trigger sur tenants — ne jamais écrire dedans à la main.';

GRANT SELECT ON past_due_lookup TO nodeos_worker;
GRANT SELECT ON past_due_lookup TO nodeos_app;

CREATE OR REPLACE FUNCTION sync_past_due_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM past_due_lookup WHERE tenant_id = OLD.id;
    RETURN OLD;
  END IF;

  IF NEW.past_due_since IS NULL THEN
    -- Régularisation : la ligne disparaît de l'index, donc du balayage.
    DELETE FROM past_due_lookup WHERE tenant_id = NEW.id;
  ELSE
    INSERT INTO past_due_lookup (tenant_id, stripe_subscription_id, past_due_since)
    VALUES (NEW.id, NEW.stripe_subscription_id, NEW.past_due_since)
    ON CONFLICT (tenant_id) DO UPDATE SET
      stripe_subscription_id = EXCLUDED.stripe_subscription_id,
      -- La DATE n'est jamais écrasée : elle marque le PREMIER échec, et chaque
      -- relance Stripe repousserait sinon l'échéance à l'infini.
      past_due_since = past_due_lookup.past_due_since;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_past_due_lookup ON tenants;
CREATE TRIGGER trg_sync_past_due_lookup
  AFTER INSERT OR UPDATE OF past_due_since, stripe_subscription_id OR DELETE ON tenants
  FOR EACH ROW EXECUTE FUNCTION sync_past_due_lookup();

-- Rattrapage des lignes déjà marquées avant la création de l'index.
INSERT INTO past_due_lookup (tenant_id, stripe_subscription_id, past_due_since)
SELECT id, stripe_subscription_id, past_due_since
  FROM tenants WHERE past_due_since IS NOT NULL
ON CONFLICT (tenant_id) DO NOTHING;
