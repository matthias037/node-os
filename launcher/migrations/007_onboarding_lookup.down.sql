-- Annulation de 007.
--
-- ⚠️  Sans `onboarding_lookup`, l'écran de suivi du provisionnement ne peut plus
--     résoudre son jeton et affichera « lien invalide » pour tous les nouveaux
--     inscrits. Sans le GRANT, le worker échouera sur
--     « permission denied for table tenants » à chaque provisionnement.

REVOKE UPDATE (frappe_company, onboarding_completed_at, updated_at)
  ON tenants FROM nodeos_worker;

DROP TRIGGER IF EXISTS tenants_sync_onboarding_lookup ON tenants;
DROP FUNCTION IF EXISTS sync_onboarding_lookup();
DROP TABLE IF EXISTS onboarding_lookup;
