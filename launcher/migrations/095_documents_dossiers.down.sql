-- Retour de 095 : les documents reviennent à la racine, les dossiers disparaissent.
ALTER TABLE documents_entreprise DROP CONSTRAINT IF EXISTS documents_entreprise_dossier_fk;
DROP INDEX IF EXISTS documents_entreprise_dossier_idx;
ALTER TABLE documents_entreprise DROP COLUMN IF EXISTS dossier_id;
DROP TABLE IF EXISTS documents_dossiers_acces;
DROP TABLE IF EXISTS documents_dossiers;
