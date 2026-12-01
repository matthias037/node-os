-- Retour à la contrainte d'avant : sans « import_fiches ».
--
-- ⚠️  Cette descente ÉCHOUERA s'il reste des lignes `import_fiches` dans la
--     file — et c'est voulu. PostgreSQL valide la contrainte sur les données
--     existantes ; l'ajouter en NOT VALID pour « faire passer » la migration
--     laisserait une table dont le contenu contredit sa propre contrainte.
--
--     Le geste correct avant de redescendre est de laisser la file se vider, ou
--     de traiter les lignes concernées en connaissance de cause.

ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_site',
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user',
    'apply_ai_settings',
    'install_site_apps'
  ));
