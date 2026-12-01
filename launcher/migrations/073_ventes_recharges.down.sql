-- Retour arrière : l'écran d'exploitation ne montre plus les recharges vendues,
-- et les montants gardés ici sont perdus. Les paiements, eux, restent chez
-- Stripe, et les crédits livrés dans `credit_transactions`.
DROP TABLE IF EXISTS ventes_recharges;
