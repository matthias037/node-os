-- Retour arrière.
--
-- Les demandes de lecture sont perdues : plus aucun rendez-vous n'est lu, chez
-- personne. Rien d'autre ne l'est — aucun rendez-vous n'a jamais été gardé.
--
-- ⚠️  Un compte relié POUR CELA SEULEMENT reste relié, avec une autorisation
--     dont plus rien ne se sert : la personne le délie depuis son écran, ou
--     retire NØDE OS de son compte chez le fournisseur.
DROP TABLE IF EXISTS rendezvous_lectures;

-- Les liaisons « rendezvous » en cours ne valent plus rien sans la table.
DELETE FROM comptes_relies_etats WHERE usage = 'rendezvous';
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers'));
