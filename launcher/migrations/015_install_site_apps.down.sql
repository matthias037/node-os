-- Les lignes `install_site_apps` violeraient l'ancienne contrainte quel que
-- soit leur statut : l'ALTER échouerait sur les enregistrements existants. Il
-- faut donc les retirer avant de la reposer.
--
-- ⚠️  Une montée de forfait encore en attente est PERDUE par cette
--     rétrogradation — le client aura payé sans recevoir ses logiciels, et rien
--     ne le rattrapera tout seul. Avant de rétrograder, relever les lignes
--     concernées et rejouer l'installation à la main :
--
--       SELECT tenant_id, payload FROM frappe_sync_queue
--        WHERE operation = 'install_site_apps' AND status <> 'done';
--
--     Les réécrire sous une autre opération serait pire : le worker les
--     traiterait comme une création d'utilisateur ou un changement de rôles.
DELETE FROM frappe_sync_queue WHERE operation = 'install_site_apps';

ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_site',
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user',
    'apply_ai_settings'
  ));
