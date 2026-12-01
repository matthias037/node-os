-- Annulation de 004. Sans effet fonctionnel : seules les performances de purge
-- se dégradent.
DROP INDEX IF EXISTS user_directory_tenant_idx;
DROP INDEX IF EXISTS user_directory_user_idx;
DROP INDEX IF EXISTS invitation_lookup_tenant_idx;
DROP INDEX IF EXISTS stripe_customer_lookup_tenant_idx;
DROP INDEX IF EXISTS stripe_events_tenant_idx;
