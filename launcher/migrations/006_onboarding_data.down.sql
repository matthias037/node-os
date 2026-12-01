-- Annulation de 006.
--
-- ⚠️  Destructif : les modules retenus par chaque tenant et le rattachement à
--     leur société ERPNext sont perdus. Les sociétés créées côté Frappe, elles,
--     subsistent — cette annulation ne les supprime pas, et le lien vers elles
--     devra être reconstruit à la main.

ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

-- Les lignes `provision_tenant` deviendraient invalides sous l'ancienne
-- contrainte : on les convertit en `create_user`, l'opération d'origine, qui
-- reste idempotente.
UPDATE frappe_sync_queue SET operation = 'create_user' WHERE operation = 'provision_tenant';

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN ('create_user', 'update_app_roles', 'deactivate_user'));

DROP TABLE IF EXISTS tenant_modules;

DROP INDEX IF EXISTS tenants_frappe_company_idx;
DROP INDEX IF EXISTS tenants_onboarding_token_key;

ALTER TABLE tenants
  DROP COLUMN IF EXISTS onboarding_completed_at,
  DROP COLUMN IF EXISTS onboarding_token_expires_at,
  DROP COLUMN IF EXISTS onboarding_token,
  DROP COLUMN IF EXISTS currency,
  DROP COLUMN IF EXISTS country,
  DROP COLUMN IF EXISTS company_abbr,
  DROP COLUMN IF EXISTS frappe_company,
  DROP COLUMN IF EXISTS declared_team_size,
  DROP COLUMN IF EXISTS industry;
