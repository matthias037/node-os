-- Retour arrière.
--
-- Les deux compteurs sont perdus (refus par motif, visites par provenance), et
-- les lignes du parcours oublient ce qui avait été tenté et d'où l'on venait.
-- L'entonnoir d'origine — étape la plus avancée, abouti ou non — reste intact.
DROP TABLE IF EXISTS audience_sources;
DROP TABLE IF EXISTS inscription_refus;

ALTER TABLE parcours_inscription
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS fournisseur_tente,
  DROP COLUMN IF EXISTS adresse_envoyee;
