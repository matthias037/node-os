-- Retour arrière.
--
-- Les carnets en attente sont perdus avec la table : ce sont des copies, la
-- personne peut relire son carnet. Les pistes déjà créées dans le CRM restent.
DROP TABLE IF EXISTS contacts_imports;

-- Les liaisons « contacts » en cours ne valent plus rien sans la table.
DELETE FROM comptes_relies_etats WHERE usage = 'contacts';
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier'));
