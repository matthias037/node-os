-- ═══════════════════════════════════════════════════════════════════════════
-- Ce qu'un débit a pris aux crédits ACHETÉS, pour qu'un remboursement le rende
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Un débit consomme d'abord les crédits du forfait, puis les crédits payés
-- (`credits_achetes`, migration 049). Le remboursement rendait le solde, mais
-- pas le compteur des crédits achetés : un appel qui échouait après avoir
-- entamé une recharge la faisait fondre en silence, et le renouvellement
-- suivant (qui repart de `credits_achetes + forfait`) effaçait la différence.
-- Relevé le 30/09/2026 en auditant les crédits de l'assistant.
--
-- Le journal reste append-only : la colonne est posée à l'écriture du débit,
-- et lue par le remboursement.
ALTER TABLE credit_transactions
  ADD COLUMN IF NOT EXISTS achetes_consommes integer NOT NULL DEFAULT 0
  CHECK (achetes_consommes >= 0);
