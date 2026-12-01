-- Annulation de 050.
--
-- ⚠️  DESTRUCTIF : efface tous les salons, tous les messages et tous les rôles
--     de discussion de toutes les entreprises. Aucune sauvegarde intermédiaire
--     n'est faite ici.

DROP TABLE IF EXISTS discussion_evenements;
DROP TABLE IF EXISTS discussion_sequences;
DROP TABLE IF EXISTS discussion_messages;
DROP TABLE IF EXISTS discussion_exceptions;
DROP TABLE IF EXISTS discussion_attributions;
DROP TABLE IF EXISTS discussion_salons;
DROP TABLE IF EXISTS discussion_roles;
