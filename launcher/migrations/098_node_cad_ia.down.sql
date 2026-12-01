DROP TABLE IF EXISTS node_cad_ia_conso;
DROP INDEX IF EXISTS node_cad_comptes_abonnement;
ALTER TABLE node_cad_comptes
  DROP COLUMN IF EXISTS jetons_valides_apres,
  DROP COLUMN IF EXISTS essai_demande_le,
  DROP COLUMN IF EXISTS essai_fin,
  DROP COLUMN IF EXISTS abonnement_fin,
  DROP COLUMN IF EXISTS abonnement_statut,
  DROP COLUMN IF EXISTS abonnement_id,
  DROP COLUMN IF EXISTS stripe_customer_id;
