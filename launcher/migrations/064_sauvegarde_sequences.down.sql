-- Retour arrière.
--
-- ⚠️  APRÈS CE RETOUR, LA SAUVEGARDE DE POSTGRESQL ÉCHOUE DE NOUVEAU, en
--     entier, tant qu'il reste une séquence dans le schéma — et il en reste une
--     depuis la migration 059. `pg_dump` n'écrit rien s'il ne peut pas tout
--     lire. Ne l'annuler que pour annuler aussi la 059, ou sur une base jetable.
--     L'outil de migration le rappelle à chaque commande tant que c'est le cas.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE SELECT ON SEQUENCES FROM nodeos_backup;

REVOKE SELECT ON ALL SEQUENCES IN SCHEMA public FROM nodeos_backup;
