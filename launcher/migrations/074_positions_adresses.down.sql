-- Retour arrière : la carte du CRM redemandera chaque adresse au service de
-- géocodage. Rien d'autre n'est perdu — les adresses restent sur les pistes.
DROP TABLE IF EXISTS positions_adresses;
