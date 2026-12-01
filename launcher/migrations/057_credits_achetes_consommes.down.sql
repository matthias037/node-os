-- Retour arrière : les remboursements rendront de nouveau le solde seul.
ALTER TABLE credit_transactions DROP COLUMN IF EXISTS achetes_consommes;
