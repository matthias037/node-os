-- Retour en arrière : les automatisations et leur historique disparaissent.
--
-- ⚠️  IRRÉVERSIBLE. Le journal d'exécution n'existe nulle part ailleurs, et les
--     clés d'API restent posées côté Frappe : les révoquer là-bas est un geste
--     distinct, que ce fichier ne peut pas faire.
DROP TABLE IF EXISTS autopilot_executions;
DROP TABLE IF EXISTS autopilot_planifications;
DROP TABLE IF EXISTS autopilot_taches;
DROP TABLE IF EXISTS autopilot_cles;
