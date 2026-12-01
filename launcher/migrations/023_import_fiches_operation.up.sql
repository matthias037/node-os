-- ═══════════════════════════════════════════════════════════════════════════
-- « import_fiches » manquait au CHECK de la file de synchronisation
-- ═══════════════════════════════════════════════════════════════════════════
--
-- L'inscription enfile `import_fiches` quand le visiteur a déposé des fichiers
-- à l'étape Découverte (api/auth/register/route.ts), et le worker sait la
-- traiter (frappe-sync/worker.ts). Mais la contrainte, dont la dernière
-- définition date de la migration 015 — ANTÉRIEURE à l'assistant d'onboarding —
-- ne la liste pas : l'INSERT viole le CHECK.
--
-- ⚠️  Et l'échec est SILENCIEUX, par conception : l'inscription enveloppe cette
--     étape d'un try/catch parce que « perdre un import est infiniment moins
--     grave que perdre le client ». Conséquence mesurée du trou : le compte se
--     crée normalement, le brouillon est rattaché au tenant, l'import n'est
--     jamais enfilé, et les fiches — la promesse phare de la démonstration —
--     sont purgées 7 jours plus tard sans qu'aucun écran ne l'ait signalé.
--
-- Trouvé par la cartographie du 30/08/2026 (écart type TypeScript / CHECK SQL).
-- Le type `SyncOperation` de queue.ts et cette liste doivent évoluer ENSEMBLE.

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
    'install_site_apps',
    'import_fiches'
  ));
