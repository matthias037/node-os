-- Annulation de 003.
--
-- ⚠️  Sans ces index, aucune session ne peut plus s'ouvrir et aucune invitation
--     ne peut plus être acceptée : la résolution e-mail → tenant et
--     jeton → tenant devient impossible sous RLS. À n'annuler que si le
--     mécanisme d'amorçage est remplacé dans le même mouvement.

DROP TRIGGER IF EXISTS tenants_sync_stripe_lookup ON tenants;
DROP FUNCTION IF EXISTS sync_stripe_customer_lookup();
DROP TABLE IF EXISTS stripe_customer_lookup;

DROP TRIGGER IF EXISTS invitations_sync_lookup ON invitations;
DROP FUNCTION IF EXISTS sync_invitation_lookup();
DROP TABLE IF EXISTS invitation_lookup;

DROP TRIGGER IF EXISTS users_sync_directory ON users;
DROP FUNCTION IF EXISTS sync_user_directory();
DROP TABLE IF EXISTS user_directory;
