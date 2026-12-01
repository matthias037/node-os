-- 084 (retour) — la borne ne pointe plus que sur des projets et des tâches.
--
-- ⚠️  AUCUN `DELETE` ici, à dessein : les migrations tournent sous un rôle SOUMIS
--     à la RLS forcée, qui ne voit aucune ligne (voir 036). Un « DELETE … WHERE
--     affaire_type = 'fiche' » n'effacerait rien, et la contrainte reposée
--     ÉCHOUERAIT ensuite sur les lignes restées.
--
--     La contrainte revient donc `NOT VALID` : les nouvelles lignes ne peuvent
--     plus viser une fiche, celles déjà écrites restent — ce sont des pièces et
--     des heures réellement déclarées à la borne. Le temps et les pièces posés
--     sur les fiches de travail, eux, sont chez ERPNext et n'en bougent pas.

ALTER TABLE pointage_declarations DROP CONSTRAINT pointage_declarations_affaire_type_check;
ALTER TABLE pointage_declarations
  ADD CONSTRAINT pointage_declarations_affaire_type_check
  CHECK (affaire_type IN ('projet', 'tache')) NOT VALID;

ALTER TABLE pointage_temps_masque DROP CONSTRAINT pointage_temps_masque_affaire_type_check;
ALTER TABLE pointage_temps_masque
  ADD CONSTRAINT pointage_temps_masque_affaire_type_check
  CHECK (affaire_type IN ('projet', 'tache')) NOT VALID;
