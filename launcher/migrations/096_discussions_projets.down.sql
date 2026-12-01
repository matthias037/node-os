-- Retour de 096 : les discussions perdent leur titre libre et leur projet.
DROP INDEX IF EXISTS discussion_salons_projet;
ALTER TABLE discussion_salons
  DROP COLUMN IF EXISTS projet_libelle,
  DROP COLUMN IF EXISTS projet,
  DROP COLUMN IF EXISTS titre;
