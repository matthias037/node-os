-- Retour arrière : la liste de NØDE Mail ne distingue plus les messages
-- nouveaux de ceux déjà ouverts. Aucun message n'est touché : la table ne
-- porte que cet état.
DROP TABLE IF EXISTS mail_lectures;
ALTER TABLE mail_vus DROP COLUMN IF EXISTS decouverte_le;
