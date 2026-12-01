DROP TRIGGER IF EXISTS trg_sync_past_due_lookup ON tenants;
DROP FUNCTION IF EXISTS sync_past_due_lookup();
-- ⚠️ Sans cet index, la tâche d'annulation ne verra plus AUCUN impayé (la RLS
--    de `tenants` masque tout hors contexte tenant) : les abonnements en défaut
--    resteront actifs indéfiniment.
DROP TABLE IF EXISTS past_due_lookup;
