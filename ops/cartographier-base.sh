#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Cartographie de la base de données — relevée sur la VRAIE base, pas de mémoire
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/cartographier-base.sh                 → le VPS, écrit docs/base-de-donnees.md
#   CIBLE=local ./ops/cartographier-base.sh     → la pile locale
#
# ── Pourquoi un script plutôt qu'un document écrit à la main ────────────────
#
# Une carte de base de données écrite une fois est fausse à la migration
# suivante, et une carte fausse est pire que pas de carte : on s'y fie. Celle-ci
# se REGÉNÈRE : la structure (tables, colonnes, clés, cloisonnement, tailles)
# vient du catalogue de PostgreSQL ; seul le classement par domaine et la phrase
# qui dit à quoi sert une table sont écrits à la main, dans
# `ops/cartographier-base.py`. Une table absente de ce classement apparaît dans
# une section « À classer » : l'oubli se voit.
#
# LECTURE SEULE : un seul SELECT sur le catalogue, aucune donnée de client lue
# (les nombres de lignes viennent des statistiques de PostgreSQL).

set -euo pipefail

CIBLE="${CIBLE:-vps}"
VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS="${SSH_OPTS:--i $CLE_VPS -o BatchMode=yes}"
PG_CONTAINER="${PG_CONTAINER:-node-os-postgres}"
PG_SUPERUSER="${PG_SUPERUSER:-nodeos_bootstrap}"
PG_DATABASE="${PG_DATABASE:-nodeos}"

RACINE="$(cd "$(dirname "$0")/.." && pwd)"
SORTIE="${SORTIE:-$RACINE/docs/base-de-donnees.md}"
RELEVE="$(mktemp)"
trap 'rm -f "$RELEVE"' EXIT

SQL=$(cat <<'SQL'
SELECT json_build_object(
 'version', version(),
 'taille_base', pg_size_pretty(pg_database_size(current_database())),
 'tables', (SELECT json_agg(t ORDER BY t.nom) FROM (
    SELECT c.relname AS nom, c.relrowsecurity AS rls, c.relforcerowsecurity AS rls_forcee,
           (SELECT n_live_tup FROM pg_stat_user_tables s WHERE s.relid = c.oid) AS lignes,
           pg_size_pretty(pg_total_relation_size(c.oid)) AS taille,
           (SELECT json_agg(json_build_object('nom', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'nul', NOT a.attnotnull,
                     'defaut', pg_get_expr(d.adbin, d.adrelid)) ORDER BY a.attnum)
              FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS colonnes,
           (SELECT json_agg(json_build_object('nom', con.conname, 'genre', con.contype, 'definition', pg_get_constraintdef(con.oid),
                     'vers', CASE WHEN con.confrelid <> 0 THEN con.confrelid::regclass::text END) ORDER BY con.contype, con.conname)
              FROM pg_constraint con WHERE con.conrelid = c.oid) AS contraintes,
           (SELECT json_agg(json_build_object('nom', p.polname, 'using', pg_get_expr(p.polqual, p.polrelid)))
              FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
           (SELECT count(*) FROM pg_index x WHERE x.indrelid = c.oid) AS nb_index,
           (SELECT json_agg(json_build_object('role', g.grantee, 'droits', g.droits)) FROM (
                SELECT grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS droits
                  FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = c.relname GROUP BY grantee) g) AS droits
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r') t),
 'fonctions', (SELECT json_agg(json_build_object('nom', p.proname, 'securite_definer', p.prosecdef) ORDER BY p.proname)
                 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'),
 'declencheurs', (SELECT json_agg(DISTINCT jsonb_build_object('table', event_object_table, 'nom', trigger_name)) FROM information_schema.triggers WHERE trigger_schema = 'public'),
 'roles', (SELECT json_agg(json_build_object('nom', rolname, 'super', rolsuper, 'bypassrls', rolbypassrls, 'connexion', rolcanlogin) ORDER BY rolname)
             FROM pg_roles WHERE rolname NOT LIKE 'pg\_%'),
 'migrations', (SELECT count(*) FROM schema_migrations)
);
SQL
)

echo "  Relevé du catalogue PostgreSQL ($CIBLE)…"
if [ "$CIBLE" = "local" ]; then
  printf '%s\n' "$SQL" | docker exec -i "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tA > "$RELEVE"
else
  printf '%s\n' "$SQL" | ssh $SSH_OPTS "$VPS" "docker exec -i $PG_CONTAINER psql -U $PG_SUPERUSER -d $PG_DATABASE -tA" > "$RELEVE"
fi

python3 "$RACINE/ops/cartographier-base.py" "$RELEVE" "$SORTIE" "$CIBLE"
echo "  ✓ $SORTIE"
