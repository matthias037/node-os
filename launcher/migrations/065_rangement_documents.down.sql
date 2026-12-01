-- Retour arrière.
--
-- Le réglage du rangement et la mémoire de ce qui a été déposé sont perdus. Les
-- fichiers, eux, sont chez les personnes (Google Drive, OneDrive) et y restent :
-- rien ne les en retire.
DROP TABLE IF EXISTS rangement_fichiers;
DROP TABLE IF EXISTS rangements;

-- Les liaisons « fichiers » en cours ne valent plus rien sans les tables.
DELETE FROM comptes_relies_etats WHERE usage = 'fichiers';
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts'));
