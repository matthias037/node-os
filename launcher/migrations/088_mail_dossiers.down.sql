-- Retour en arrière : les dossiers disparaissent.
--
-- ⚠️  Les messages gardent leur étiquette `nodeos-dossier-…` chez Frappe : sans
--     cette table, la réception les CACHE encore (elle exclut toute étiquette
--     de dossier). Avant de redescendre, sortir les messages de leurs dossiers
--     depuis l'écran (supprimer chaque dossier le fait).
DROP TABLE IF EXISTS mail_dossiers;
