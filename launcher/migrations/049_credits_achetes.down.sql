-- Annulation de 049.
--
-- ⚠️  DESTRUCTIF DANS UN SENS QUI NE SE VOIT PAS. Supprimer cette colonne
--     rétablit le défaut qu'elle corrige : au renouvellement suivant, tout
--     client détenant des crédits achetés et ayant entamé son forfait les
--     perdra, sans erreur ni trace. Ne redescendre que si aucune recharge n'a
--     été vendue depuis la migration.

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_credits_achetes_check;
ALTER TABLE tenants DROP COLUMN IF EXISTS credits_achetes;
