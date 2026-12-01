-- Retour arrière.
--
-- La liste des dossiers ouverts est perdue : plus aucun assistant ne lit de
-- dossier, chez personne. Rien d'autre ne l'est — aucun fichier n'a jamais été
-- gardé ici. Ce que des conversations ont déjà lu y reste, jusqu'à leur
-- suppression.
--
-- ⚠️  Un compte relié POUR CELA SEULEMENT reste relié, avec une autorisation
--     dont plus rien ne se sert : la personne le délie depuis son écran, ou
--     retire NØDE OS de son compte chez le fournisseur.
DROP TABLE IF EXISTS dossiers_ouverts;

ALTER TABLE comptes_relies DROP CONSTRAINT IF EXISTS comptes_relies_id_personne_key;

-- Les liaisons « dossiers » en cours ne valent plus rien sans la table.
-- (`comptes_relies_etats` n'est pas cloisonnée : cette suppression voit tout.)
DELETE FROM comptes_relies_etats WHERE usage = 'dossiers';
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous', 'reception'));
