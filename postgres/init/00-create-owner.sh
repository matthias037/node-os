#!/bin/bash
# ═════════════════════════════════════════════════════════════════════════════
# Amorçage PostgreSQL — création du propriétaire NON superutilisateur.
#
# Exécuté une seule fois par l'entrypoint de l'image, à l'initialisation du
# volume de données.
#
# ── Pourquoi ce script existe ────────────────────────────────────────────────
#
# L'image `postgres` crée POSTGRES_USER en SUPERUTILISATEUR, et un
# superutilisateur contourne la RLS inconditionnellement — `FORCE ROW LEVEL
# SECURITY` ne s'applique qu'au propriétaire des tables, jamais à un superuser.
#
# Si les migrations tournaient avec ce compte, il posséderait les tables et
# pourrait lire tous les tenants sans contexte. Un rôle ne peut pas non plus se
# retirer son propre attribut SUPERUSER (« permission denied to alter role »),
# donc le corriger après coup est impossible.
#
# D'où la répartition :
#   nodeos_bootstrap  superutilisateur créé par l'image. Sert UNIQUEMENT à
#                     exécuter ce script, puis n'est plus jamais utilisé.
#   nodeos_owner      propriétaire des tables, NON superutilisateur. Exécute les
#                     migrations, et reste soumis aux policies RLS.
#   nodeos_backup     lecture seule avec BYPASSRLS. Sauvegardes UNIQUEMENT :
#                     `FORCE ROW LEVEL SECURITY` empêche nodeos_owner de faire un
#                     `pg_dump` (le COPY serait filtré par les policies).
# ═════════════════════════════════════════════════════════════════════════════
set -euo pipefail

if [ -z "${OWNER_DB_PASSWORD:-}" ]; then
  echo "[init] OWNER_DB_PASSWORD manquant : impossible de créer nodeos_owner." >&2
  exit 1
fi

# ⚠️  UN ÉCHEC ICI LAISSE UN VOLUME DÉFINITIVEMENT À MOITIÉ MONTÉ.
#
#     Ce script ne tourne qu'une fois, à la création du volume. S'il sort en
#     erreur, PostgreSQL a déjà écrit `PG_VERSION` : le conteneur meurt, puis
#     `restart: unless-stopped` le relance, il voit le volume « initialisé » et
#     démarre normalement — sans aucun des rôles. Mesuré : `RestartCount=1`,
#     un conteneur en parfaite santé, et le seul rôle `nodeos_bootstrap`.
#
#     Rien ne le signale ensuite : ce sont les migrations qui échoueront, plus
#     tard, sur un rôle absent. Le rattrapage impose de DÉTRUIRE le volume.
#
#     C'est pourquoi les composes exigent ces variables en `${VAR:?}` : le seul
#     moment sûr pour refuser, c'est avant que le conteneur ne démarre.
if [ -z "${BACKUP_DB_PASSWORD:-}" ]; then
  echo "[init] BACKUP_DB_PASSWORD manquant : impossible de créer nodeos_backup." >&2
  exit 1
fi

if [ -z "${ADMIN_DB_PASSWORD:-}" ]; then
  echo "[init] ADMIN_DB_PASSWORD manquant : impossible de créer nodeos_admin." >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" \
     --dbname "$POSTGRES_DB" \
     -v owner_password="$OWNER_DB_PASSWORD" \
     -v backup_password="$BACKUP_DB_PASSWORD" \
     -v admin_password="$ADMIN_DB_PASSWORD" \
     -v db_name="$POSTGRES_DB" <<-'EOSQL'
  -- CREATEROLE : nécessaire pour que la migration 001 crée nodeos_app et
  -- nodeos_worker. NOSUPERUSER + NOBYPASSRLS : c'est tout l'objet du script.
  CREATE ROLE nodeos_owner
    LOGIN
    NOSUPERUSER
    NOBYPASSRLS
    NOCREATEDB
    CREATEROLE
    PASSWORD :'owner_password';

  -- Le propriétaire doit pouvoir créer ses objets dans public. La migration 001
  -- révoque ensuite CREATE à PUBLIC, ce qui ne le concerne pas.
  GRANT CREATE, USAGE ON SCHEMA public TO nodeos_owner;
  ALTER SCHEMA public OWNER TO nodeos_owner;

  -- Les objets créés plus tard par nodeos_owner lui appartiendront ; ce réglage
  -- couvre le cas où une migration serait jouée par le compte d'amorçage.
  ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nodeos_owner;

  -- ── Rôle de SAUVEGARDE ─────────────────────────────────────────────────────
  --
  -- `FORCE ROW LEVEL SECURITY` s'applique aussi au propriétaire des tables.
  -- Conséquence NON ÉVIDENTE, découverte en tentant une sauvegarde réelle :
  --
  --   pg_dump: error: query would be affected by row-level security policy
  --            for table "credit_transactions"
  --
  -- Autrement dit, la base durcie n'est PAS sauvegardable par nodeos_owner. Une
  -- isolation parfaite sans sauvegarde possible est un mauvais compromis.
  --
  -- D'où ce rôle, taillé pour ce seul usage :
  --   • BYPASSRLS   — indispensable : une sauvegarde doit tout lire ;
  --   • NOSUPERUSER — il ne peut RIEN écrire ni modifier le schéma, contrairement
  --                   au compte d'amorçage qu'on aurait pu employer par facilité ;
  --   • SELECT seul — accordé plus bas, y compris sur les objets futurs.
  --
  -- Si ce mot de passe fuite, un tiers peut LIRE toutes les données de tous les
  -- tenants. Il est donc à traiter comme la sauvegarde elle-même : coffre-fort.
  CREATE ROLE nodeos_backup
    LOGIN
    NOSUPERUSER
    BYPASSRLS
    NOCREATEDB
    NOCREATEROLE
    PASSWORD :'backup_password';

  GRANT CONNECT ON DATABASE :"db_name" TO nodeos_backup;
  GRANT USAGE ON SCHEMA public TO nodeos_backup;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO nodeos_backup;

  -- Les tables créées ensuite par les migrations doivent l'être aussi, sinon la
  -- sauvegarde se met à échouer silencieusement à la migration suivante.
  ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public
    GRANT SELECT ON TABLES TO nodeos_backup;

  -- Les SÉQUENCES aussi : pg_dump lit l'état de chacune, et une seule qu'il ne
  -- peut pas lire suffit à ce qu'il n'écrive rien. Oubliées ici jusqu'au
  -- 07/10/2026 — le schéma n'en avait aucune avant la migration 059, et la
  -- sauvegarde de la nuit suivante a été vide. La migration 064 pose le même
  -- réglage sur les bases déjà créées, où ce script ne rejoue pas.
  GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO nodeos_backup;
  ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public
    GRANT SELECT ON SEQUENCES TO nodeos_backup;

  -- ── nodeos_admin — le tableau de bord d'exploitation ──────────────────────
  --
  -- Le tableau de bord global compte les entreprises, les utilisateurs et les
  -- coûts SUR L'ENSEMBLE de la population. C'est exactement ce que la RLS
  -- interdit : sous contexte de tenant, il ne verrait qu'un seul client ; sans
  -- contexte, il ne verrait rien.
  --
  -- ── Pourquoi un rôle séparé plutôt qu'une exception dans les policies ─────
  --
  -- On aurait pu ajouter « OU mode admin » à chaque policy, piloté par un second
  -- paramètre de session. Ce serait le pire des deux mondes : le pool applicatif
  -- — celui qui sert TOUTES les requêtes des clients — aurait alors le pouvoir
  -- de désactiver son propre cloisonnement. La RLS est précisément la défense de
  -- dernier recours contre une faille dans ce pool ; l'affaiblir pour un écran
  -- d'administration serait échanger la protection contre le confort.
  --
  -- Un rôle distinct garde la frontière nette : identifiants séparés, révocables
  -- seuls, et immédiatement identifiables dans les journaux de la base.
  --
  --   • BYPASSRLS   — c'est l'objet même du rôle ;
  --   • NOSUPERUSER — aucune écriture, aucune modification de schéma ;
  --   • SELECT seul — un tableau de bord LIT, il ne corrige rien. Une action
  --                   d'administration devra passer par le rôle applicatif et
  --                   ses règles, pas par ce raccourci.
  --
  -- Ce mot de passe donne la lecture de toutes les données de tous les clients :
  -- même traitement que celui de la sauvegarde.
  CREATE ROLE nodeos_admin
    LOGIN
    NOSUPERUSER
    BYPASSRLS
    NOCREATEDB
    NOCREATEROLE
    PASSWORD :'admin_password';

  GRANT CONNECT ON DATABASE :"db_name" TO nodeos_admin;
  GRANT USAGE ON SCHEMA public TO nodeos_admin;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO nodeos_admin;

  ALTER DEFAULT PRIVILEGES FOR ROLE nodeos_owner IN SCHEMA public
    GRANT SELECT ON TABLES TO nodeos_admin;
EOSQL

echo "[init] nodeos_owner créé (NOSUPERUSER, NOBYPASSRLS, CREATEROLE)."
echo "[init] nodeos_backup créé (NOSUPERUSER, BYPASSRLS, SELECT seul)."
echo "[init] nodeos_admin créé (NOSUPERUSER, BYPASSRLS, SELECT seul)."
