-- Défait la migration 028.
--
-- Détruit l'historique de fréquentation des pages publiques. Contrairement aux
-- instantanés d'abonnement, cette perte est moins grave : Google Analytics
-- couvre partiellement la même période — mais seulement pour les visiteurs qui
-- avaient accepté les cookies.

DROP TABLE IF EXISTS audience_publique;
