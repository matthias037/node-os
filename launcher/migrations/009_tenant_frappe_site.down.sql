-- Annulation de 009.
--
-- ⚠️  Les SITES Frappe créés ne sont PAS supprimés — cette annulation ne fait
--     qu'oublier le lien vers eux. Les bases de données de chaque tenant restent
--     en place ; leur suppression se fait à la main (`bench drop-site`), et elle
--     est irréversible.
--
-- ⚠️  Les identifiants d'API chiffrés sont perdus. Les sites resteront
--     inaccessibles au launcher tant que de nouvelles clés ne seront pas
--     regénérées sur chacun.

ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

UPDATE frappe_sync_queue SET operation = 'provision_tenant' WHERE operation = 'provision_site';

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN ('provision_tenant', 'create_user', 'update_app_roles', 'deactivate_user'));

DROP TRIGGER IF EXISTS tenants_sync_site_lookup ON tenants;
DROP FUNCTION IF EXISTS sync_site_lookup();
DROP TABLE IF EXISTS site_lookup;

DROP INDEX IF EXISTS tenants_frappe_site_key;

ALTER TABLE tenants
  DROP COLUMN IF EXISTS frappe_site_created_at,
  DROP COLUMN IF EXISTS frappe_api_secret_encrypted,
  DROP COLUMN IF EXISTS frappe_api_key,
  DROP COLUMN IF EXISTS frappe_site;
