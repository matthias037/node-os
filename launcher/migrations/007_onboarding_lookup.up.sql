-- ═════════════════════════════════════════════════════════════════════════════
-- 007 — Amorçage du suivi d'onboarding, et droits d'écriture du worker
--
-- ── Défaut 1 : le jeton de suivi était illisible ─────────────────────────────
--
-- La migration 006 a placé `onboarding_token` sur `tenants`… qui est protégée
-- par RLS avec FORCE. Or l'utilisateur qui consulte l'avancement de son
-- provisionnement n'a PAS de session — c'est tout l'objet du jeton. La lecture
-- se faisait donc sans contexte de tenant et renvoyait systématiquement zéro
-- ligne : « Ce lien de suivi n'est plus valide », pour un jeton parfaitement bon.
--
-- C'est le même problème d'amorçage que pour `user_directory`,
-- `invitation_lookup` et `stripe_customer_lookup` (migration 003). La réponse
-- est la même : un index minimal, sans RLS, ne contenant que la correspondance
-- nécessaire.
--
-- ── Défaut 2 : le worker ne pouvait pas clore l'onboarding ───────────────────
--
--   [frappe-sync] provision_tenant … — permission denied for table tenants
--
-- `nodeos_worker` n'a que `SELECT` sur `tenants`, alors qu'il doit y inscrire la
-- société créée et l'horodatage de fin. On lui accorde l'écriture sur CES
-- COLONNES uniquement : PostgreSQL sait restreindre un GRANT à des colonnes, et
-- un `GRANT UPDATE` global lui aurait aussi permis de changer le forfait ou le
-- solde de crédits d'un tenant.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE onboarding_lookup (
  token      TEXT PRIMARY KEY,
  tenant_id  UUID NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

COMMENT ON TABLE onboarding_lookup IS
  'Index d''amorçage du suivi d''onboarding (jeton → tenant). Sans RLS, comme '
  'user_directory : l''utilisateur qui consulte n''a pas encore de session. '
  'Maintenu par trigger sur `tenants`.';

CREATE INDEX onboarding_lookup_tenant_idx ON onboarding_lookup (tenant_id);
CREATE INDEX onboarding_lookup_expiry_idx ON onboarding_lookup (expires_at);

GRANT SELECT ON onboarding_lookup TO nodeos_app;

CREATE OR REPLACE FUNCTION sync_onboarding_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM onboarding_lookup WHERE tenant_id = OLD.id;
    RETURN OLD;
  END IF;

  -- Jeton retiré, expiré, ou onboarding terminé : l'entrée n'a plus lieu d'être.
  -- Réduire la durée de vie du jeton réduit d'autant la fenêtre d'utilisation.
  IF NEW.onboarding_token IS NULL THEN
    DELETE FROM onboarding_lookup WHERE tenant_id = NEW.id;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.onboarding_token IS NOT NULL
     AND OLD.onboarding_token IS DISTINCT FROM NEW.onboarding_token THEN
    DELETE FROM onboarding_lookup WHERE token = OLD.onboarding_token;
  END IF;

  INSERT INTO onboarding_lookup (token, tenant_id, expires_at)
  VALUES (NEW.onboarding_token, NEW.id,
          COALESCE(NEW.onboarding_token_expires_at, now() + interval '1 hour'))
  ON CONFLICT (token) DO UPDATE
    SET tenant_id = EXCLUDED.tenant_id,
        expires_at = EXCLUDED.expires_at;

  RETURN NEW;
END
$$;

CREATE TRIGGER tenants_sync_onboarding_lookup
  AFTER INSERT OR UPDATE OR DELETE ON tenants
  FOR EACH ROW EXECUTE FUNCTION sync_onboarding_lookup();

-- Rattrapage des tenants déjà créés avec un jeton actif.
INSERT INTO onboarding_lookup (token, tenant_id, expires_at)
SELECT onboarding_token, id,
       COALESCE(onboarding_token_expires_at, now() + interval '1 hour')
  FROM tenants
 WHERE onboarding_token IS NOT NULL
ON CONFLICT (token) DO NOTHING;

-- ── Droits du worker, restreints aux colonnes qu'il doit écrire ──────────────
GRANT UPDATE (frappe_company, onboarding_completed_at, updated_at)
  ON tenants TO nodeos_worker;
