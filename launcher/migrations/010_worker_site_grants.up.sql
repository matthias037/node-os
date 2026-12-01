-- ═════════════════════════════════════════════════════════════════════════════
-- 010 — Le worker doit pouvoir enregistrer le site qu'il vient de créer
--
-- La migration 007 a donné au worker un GRANT UPDATE **par colonne** sur
-- `tenants`, limité à ce dont il avait alors besoin (`frappe_company`,
-- `onboarding_completed_at`, `updated_at`). C'est délibéré : le worker tourne
-- sans session utilisateur, et restreindre ses écritures aux seules colonnes
-- qu'il a une raison de toucher évite qu'un défaut dans une opération de file
-- puisse modifier un forfait ou un solde de crédits.
--
-- La création de site lui donne quatre colonnes de plus à écrire. On les ajoute
-- une par une, pour la même raison — surtout pas un GRANT UPDATE sur la table.
-- ═════════════════════════════════════════════════════════════════════════════

GRANT UPDATE (
  frappe_site,
  frappe_api_key,
  frappe_api_secret_encrypted,
  frappe_site_created_at
) ON tenants TO nodeos_worker;
