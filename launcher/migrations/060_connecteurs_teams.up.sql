-- ════════════════════════════════════════════════════════════════════════════
-- Connecteurs : Microsoft Teams devient un genre de canal
-- ════════════════════════════════════════════════════════════════════════════
--
-- La migration 059 énumère les genres de canal dans une contrainte : c'est elle
-- qui empêche d'enregistrer un genre que le code ne sait pas servir. Teams
-- s'ajoute à la liste (« fait ce qui n'a pas encore été fait », 06/10/2026).
--
-- ── Ce qui distingue Teams, et que la base ne voit pas ─────────────────────
--
-- Slack et Discord répondent quand le message est DANS le salon. Teams répond
-- « accepté » avant de publier, et ne dit jamais si la publication a réussi.
-- Un canal Teams n'est donc enregistré qu'après que la personne a confirmé, de
-- ses yeux, que le message d'essai est arrivé. La règle vit dans le code
-- (`config/connecteurs.ts`, champ `confirmation`) ; rien ici ne la porte.
--
-- La contrainte est remplacée dans une seule transaction (c'est le cas de toute
-- migration) : à aucun instant la colonne n'est sans garde.
ALTER TABLE connecteurs_canaux DROP CONSTRAINT IF EXISTS connecteurs_canaux_genre_check;
ALTER TABLE connecteurs_canaux
  ADD CONSTRAINT connecteurs_canaux_genre_check
  CHECK (genre IN ('slack', 'discord', 'google_chat', 'teams', 'webhook'));
