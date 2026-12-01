-- Annulation de 001. Ordre inverse des dépendances.
--
-- ⚠️  Destructif : supprime toutes les données tenants/utilisateurs/crédits.
--     À n'exécuter qu'après sauvegarde vérifiée.

DROP TABLE IF EXISTS rate_limits;
DROP TABLE IF EXISTS stripe_events;
DROP TABLE IF EXISTS credit_transactions;
DROP TABLE IF EXISTS frappe_sync_queue;
DROP TABLE IF EXISTS invitations;
DROP TABLE IF EXISTS user_app_roles;
DROP TABLE IF EXISTS app_role_catalog;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS tenants;

DROP FUNCTION IF EXISTS app_current_tenant();

-- Les rôles sont conservés : ils peuvent être référencés par d'autres bases de
-- l'instance, et les révoquer casserait les chaînes de connexion en cours.
-- Pour les retirer explicitement :
--   REASSIGN OWNED BY nodeos_app TO nodeos_owner; DROP OWNED BY nodeos_app;
--   DROP ROLE nodeos_app;
