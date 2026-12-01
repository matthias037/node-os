-- Défait la migration 027.
--
-- ⚠️  Détruit l'historique des abonnements, qui ne se reconstruit pas : les
--     instantanés passés sont perdus définitivement, et avec eux tout calcul de
--     churn, de NRR et de GRR sur la période couverte.

DROP TABLE IF EXISTS instantanes_abonnement;
