-- ⚠️  Rétrograder cette migration fait PERDRE la trace des impayés en cours.
--     Les tenants en défaut ne seront plus annulés au bout de 3 jours : ils
--     resteront sur leur forfait payant sans payer, jusqu'à intervention
--     manuelle. Relever les cas en cours avant :
--
--       SELECT id, name, past_due_since FROM tenants WHERE past_due_since IS NOT NULL;
DROP INDEX IF EXISTS idx_tenants_past_due;

REVOKE UPDATE (past_due_since) ON tenants FROM nodeos_worker;

ALTER TABLE tenants DROP COLUMN IF EXISTS past_due_since;
