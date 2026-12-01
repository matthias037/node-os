-- ═════════════════════════════════════════════════════════════════════════════
-- 064 — La sauvegarde lit aussi les séquences.
--
-- ── Ce qui s'est passé ───────────────────────────────────────────────────────
--
-- La migration 059 a créé la PREMIÈRE séquence du schéma : l'identité de
-- `connecteurs_occurrences` (`GENERATED ALWAYS AS IDENTITY`). Jusque-là aucune
-- table n'en avait — la 050 numérote dans une table, exprès.
--
-- Or le rôle de sauvegarde ne recevait d'office que les TABLES
-- (`ALTER DEFAULT PRIVILEGES … ON TABLES`, posé à l'amorçage de la base). Et
-- `pg_dump` lit l'état de chaque séquence :
--
--   pg_dump: error: query failed: ERROR:  permission denied for sequence
--            connecteurs_occurrences_id_seq
--
-- Une seule lecture refusée, et `pg_dump` n'écrit RIEN. La sauvegarde de la
-- nuit suivante (07/10/2026, 03:17) n'a donc contenu aucun PostgreSQL : un
-- fichier de 0 octet, une sauvegarde marquée incomplète. Vu le lendemain
-- après-midi, par hasard, en éprouvant une autre modification de la sauvegarde
-- sur une base jetable.
--
-- ── Ce que fait cette migration ──────────────────────────────────────────────
--
--   1. elle donne à `nodeos_backup` la lecture des séquences existantes ;
--   2. elle la lui donne d'office sur celles qui viendront. Sans `FOR ROLE` : le
--      réglage vaut pour le rôle qui joue les migrations, donc pour celui qui
--      créera les suivantes.
--
-- Le rôle reste en lecture seule : `SELECT` sur une séquence permet de lire son
-- compteur, pas de l'avancer (`USAGE`) ni de le déplacer (`UPDATE`).
--
-- ⚠️  Le même défaut ne peut plus revenir en silence : à partir de cette
--     version, `scripts/migrate.mjs` REFUSE toute migration qui laisse une table
--     ou une séquence illisible par la sauvegarde (`illisiblesParLaSauvegarde`),
--     et `ops/essai-sauvegarde.sh` rejoue la vraie commande de sauvegarde sur
--     une base jetable.
-- ═════════════════════════════════════════════════════════════════════════════

GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO nodeos_backup;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO nodeos_backup;
