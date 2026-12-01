-- Annulation de 008. Sans effet fonctionnel : la colonne ne porte qu'une
-- intention commerciale, jamais un droit.
ALTER TABLE tenants DROP COLUMN IF EXISTS requested_plan;
