-- Retour arrière.
--
-- ⚠️  Les canaux Teams sont SUPPRIMÉS : la contrainte d'avant ne les admet pas,
--     et la remettre échouerait tant qu'il en reste un. Rien d'autre n'est
--     perdu que le réglage — l'adresse se recolle depuis Teams.
DELETE FROM connecteurs_canaux WHERE genre = 'teams';
ALTER TABLE connecteurs_canaux DROP CONSTRAINT IF EXISTS connecteurs_canaux_genre_check;
ALTER TABLE connecteurs_canaux
  ADD CONSTRAINT connecteurs_canaux_genre_check
  CHECK (genre IN ('slack', 'discord', 'google_chat', 'webhook'));
