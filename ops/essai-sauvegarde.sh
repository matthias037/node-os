#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — essai de la sauvegarde de PostgreSQL contre une VRAIE base, jetable.
#
#   cd "chemin/vers/node-os" && ./ops/essai-sauvegarde.sh
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# La nuit du 07/10/2026, la sauvegarde de PostgreSQL a été VIDE. La migration
# 059, livrée la veille, avait créé la première séquence du schéma ; le rôle de
# sauvegarde ne recevait d'office que les tables ; et `pg_dump` n'écrit rien
# s'il ne peut pas tout lire. Aucun test ne lançait la commande de sauvegarde :
# `ops/backup.sh` ne tourne qu'avec les conteneurs du serveur.
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   1-2. monte une base PostgreSQL jetable, avec les rôles du serveur et TOUTES
#        les migrations (`ops/lib/base-jetable.sh`) ;
#   3.   lance la commande de sauvegarde du serveur — le même rôle, les mêmes
#        options, lues dans le même fichier (`ops/lib/sauvegarde-postgres.sh`) ;
#   4.   la restaure dans une seconde base ;
#   5.   fait jouer à l'outil de migration une migration qui rendrait la base
#        insauvegardable, et constate qu'il la refuse sans rien en laisser ;
#   6.   rejoue la panne du 07/10 (retour arrière de la 064), puis sa réparation.
#
# ⚠️  RIEN ne touche au serveur ni à une base existante. Aucun secret n'est requis.
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# shellcheck source=lib/base-jetable.sh
. "$RACINE/ops/lib/base-jetable.sh"
# shellcheck source=lib/sauvegarde-postgres.sh
. "$RACINE/ops/lib/sauvegarde-postgres.sh"

echo "═══ Essai de la sauvegarde de PostgreSQL contre une base jetable ═══"
monter_base_jetable sauvegarde

ECHECS=0
bon() { echo "   ✔ $*"; }
mauvais() { echo "   ✘ $*" >&2; ECHECS=$((ECHECS + 1)); }
# $1 : ce qui est affirmé ; le reste : la commande qui doit réussir.
attendu() {
  local affirmation=$1
  shift
  if "$@" >/dev/null 2>&1; then bon "$affirmation"; else mauvais "$affirmation"; fi
}
sql() { psql -d "${BASE:-nodeos}" -v ON_ERROR_STOP=1 -qAt -c "$1"; }
egal() { [ "$1" = "$2" ]; }

# La commande de `ops/backup.sh`, moins le conteneur : même rôle, mêmes options.
sauvegarder() { pg_dump -U nodeos_backup -d nodeos "${OPTIONS_PG_DUMP[@]}"; }

# ── Ce que la sauvegarde doit garder, et ce qu'elle ne doit pas garder ──────
ENTREPRISE="11111111-1111-4111-8111-111111111111"
PERSONNE="22222222-2222-4222-8222-222222222222"
sql "INSERT INTO tenants (id, name, plan, frappe_site)
     VALUES ('$ENTREPRISE', 'ENTREPRISE-TEMOIN', 'starter', 'essai-sauvegarde.node-os.fr')"
sql "INSERT INTO users (id, tenant_id, email, full_name, role)
     VALUES ('$PERSONNE', '$ENTREPRISE', 'personne@essai.example', 'Personne Témoin', 'manager')"
sql "INSERT INTO contacts_imports (tenant_id, user_id, fournisseur, compte, contacts, nombre)
     VALUES ('$ENTREPRISE', '$PERSONNE', 'google', 'personne@gmail.com',
             '[{\"prenom\":\"CARNET-TEMOIN\",\"nom\":\"\",\"organisation\":\"\",\"fonction\":\"\",\"email\":\"tiers@exemple.fr\",\"telephone\":\"\"}]', 1)"

echo "3. La commande de sauvegarde du serveur, contre cette base"
ILLISIBLES=$(sql "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
                    AND NOT CASE WHEN c.relkind = 'S' THEN has_sequence_privilege('nodeos_backup', c.oid, 'SELECT')
                                 ELSE has_table_privilege('nodeos_backup', c.oid, 'SELECT') END")
SEQUENCES=$(sql "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'S'")
attendu "le rôle de sauvegarde lit toutes les tables et les $SEQUENCES séquence(s) du schéma" egal "$ILLISIBLES" 0
if [ "$SEQUENCES" -lt 1 ]; then mauvais "le schéma n'a plus aucune séquence : cet essai n'éprouve plus la panne du 07/10"; fi

DUMP="$TRAVAIL/postgres-nodeos.dump"
if sauvegarder > "$DUMP" 2> "$TRAVAIL/pg_dump.erreur"; then
  bon "pg_dump aboutit sous nodeos_backup (${OPTIONS_PG_DUMP[*]})"
else
  mauvais "pg_dump échoue sous nodeos_backup : $(head -2 "$TRAVAIL/pg_dump.erreur" | tr '\n' ' ')"
fi
pg_restore --list "$DUMP" > "$TRAVAIL/matieres" 2>/dev/null || true
pg_restore -f "$TRAVAIL/dump.sql" "$DUMP" 2>/dev/null || true
attendu "l'état de la séquence est dans la sauvegarde" grep -q ' SEQUENCE SET public connecteurs_occurrences_id_seq ' "$TRAVAIL/matieres"
attendu "contacts_imports : la table est dans la sauvegarde" grep -q ' TABLE public contacts_imports ' "$TRAVAIL/matieres"
if grep -q ' TABLE DATA public contacts_imports ' "$TRAVAIL/matieres"; then
  mauvais "contacts_imports : son CONTENU est dans la sauvegarde"
else
  bon "contacts_imports : son contenu n'y est pas"
fi
if grep -q 'CARNET-TEMOIN\|tiers@exemple.fr' "$TRAVAIL/dump.sql"; then
  mauvais "le carnet déposé se lit dans la sauvegarde"
else
  bon "le carnet déposé ne se lit nulle part dans la sauvegarde"
fi
# Sans ce témoin, les deux lignes précédentes passeraient aussi sur un fichier vide.
attendu "témoin : le reste y est (l'entreprise, la personne)" grep -q 'ENTREPRISE-TEMOIN' "$TRAVAIL/dump.sql"
attendu "témoin : la personne y est" grep -q 'personne@essai.example' "$TRAVAIL/dump.sql"
# Une table sans contenu de plus est une décision : elle se prend dans la bibliothèque, pas ici.
AUTRES_DONNEES=$(grep -c ' TABLE DATA ' "$TRAVAIL/matieres" || true)
TABLES=$(sql "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')")
attendu "toutes les autres tables y sont avec leur contenu ($AUTRES_DONNEES sur $TABLES, moins ${#TABLES_SANS_CONTENU[@]})" \
  egal "$AUTRES_DONNEES" "$((TABLES - ${#TABLES_SANS_CONTENU[@]}))"
echo

echo "4. La restauration de cette sauvegarde, dans une seconde base"
createdb restauree
pg_restore --no-owner -d restauree "$DUMP" > "$TRAVAIL/restauration.journal" 2>&1 || true
ERREURS=$(grep -c 'error\|erreur' "$TRAVAIL/restauration.journal" || true)
if [ "$ERREURS" -eq 0 ]; then
  bon "restaurée sans une erreur"
else
  mauvais "restaurée avec $ERREURS erreur(s) : $(grep -m1 'error\|erreur' "$TRAVAIL/restauration.journal")"
fi
attendu "l'entreprise et la personne sont revenues" egal "$(BASE=restauree sql "SELECT (SELECT count(*) FROM tenants) || '/' || (SELECT count(*) FROM users)")" "1/1"
attendu "contacts_imports est revenue, VIDE" egal "$(BASE=restauree sql "SELECT count(*) FROM contacts_imports")" 0
attendu "le compteur de la séquence est revenu" egal \
  "$(BASE=restauree sql "SELECT last_value FROM connecteurs_occurrences_id_seq")" \
  "$(sql "SELECT last_value FROM connecteurs_occurrences_id_seq")"
attendu "la base restaurée est elle-même sauvegardable (les droits du rôle sont revenus)" \
  pg_dump -U nodeos_backup -d restauree "${OPTIONS_PG_DUMP[@]}" -f "$TRAVAIL/seconde.dump"
echo

# ── Un exemplaire de l'outil de migration, pour lui faire jouer des migrations
#    fabriquées sans rien poser dans le dépôt. Les modules viennent du dépôt.
OUTIL="$TRAVAIL/outil"
mkdir -p "$OUTIL/scripts"
cp "$RACINE/launcher/scripts/migrate.mjs" "$OUTIL/scripts/"
cp -R "$RACINE/launcher/migrations" "$OUTIL/migrations"
ln -s "$RACINE/launcher/node_modules" "$OUTIL/node_modules"
MIGRATEUR="$OUTIL/scripts/migrate.mjs"

echo "5. L'outil de migration, devant ce qui rendrait la base insauvegardable"
cat > "$OUTIL/migrations/902_essai_illisible.up.sql" <<'SQL'
CREATE SEQUENCE essai_sequence_illisible;
REVOKE ALL ON SEQUENCE essai_sequence_illisible FROM nodeos_backup;
CREATE TABLE essai_table_illisible (id int);
REVOKE ALL ON essai_table_illisible FROM nodeos_backup;
SQL
echo 'DROP TABLE IF EXISTS essai_table_illisible; DROP SEQUENCE IF EXISTS essai_sequence_illisible;' > "$OUTIL/migrations/902_essai_illisible.down.sql"
if migrer_base_jetable up > "$TRAVAIL/refus.sortie" 2> "$TRAVAIL/refus.erreur"; then
  mauvais "une migration qui rend la base insauvegardable est ACCEPTÉE"
else
  bon "une migration qui rend la base insauvegardable est refusée"
fi
attendu "le refus nomme la séquence et la table" grep -q 'la séquence essai_sequence_illisible, la table essai_table_illisible' "$TRAVAIL/refus.erreur"
attendu "et donne la ligne à ajouter pour chacune" sh -c \
  "grep -q 'GRANT SELECT ON SEQUENCE essai_sequence_illisible TO nodeos_backup;' '$TRAVAIL/refus.erreur' && grep -q 'GRANT SELECT ON essai_table_illisible TO nodeos_backup;' '$TRAVAIL/refus.erreur'"
attendu "rien n'en reste : ni la séquence, ni la table, ni la version au registre" egal \
  "$(sql "SELECT (SELECT count(*) FROM pg_class WHERE relname IN ('essai_sequence_illisible', 'essai_table_illisible')) + (SELECT count(*) FROM schema_migrations WHERE version = '902')")" 0
attendu "la sauvegarde aboutit toujours" sauvegarder
rm "$OUTIL/migrations/902_essai_illisible.up.sql" "$OUTIL/migrations/902_essai_illisible.down.sql"

# Hors migration, il ne peut plus refuser : il prévient.
sql "CREATE SEQUENCE faite_a_la_main"
if migrer_base_jetable status > "$TRAVAIL/etat.sortie" 2> "$TRAVAIL/etat.erreur"; then
  bon "devant une séquence créée à la main, « status » n'échoue pas"
else
  mauvais "devant une séquence créée à la main, « status » échoue"
fi
attendu "mais il prévient, en la nommant" grep -q 'LA SAUVEGARDE NE PEUT PAS LIRE la séquence faite_a_la_main' "$TRAVAIL/etat.erreur"
migrer_base_jetable up > /dev/null 2> "$TRAVAIL/etat.erreur" || true
attendu "« up » aussi, quand il n'a rien à appliquer" grep -q 'LA SAUVEGARDE NE PEUT PAS LIRE la séquence faite_a_la_main' "$TRAVAIL/etat.erreur"
sql "DROP SEQUENCE faite_a_la_main"
migrer_base_jetable status > /dev/null 2> "$TRAVAIL/etat.erreur" || true
if [ -s "$TRAVAIL/etat.erreur" ]; then mauvais "« status » prévient encore alors que tout est lisible"; else bon "et se tait quand tout est lisible"; fi
echo

echo "6. La panne du 07/10/2026, rejouée, puis réparée"
# ⚠️  Le serveur a été amorcé AVANT le correctif : son script d'amorçage ne
#     rejoue pas, et la 064 y est seule à donner les séquences à la sauvegarde.
#     Le retour arrière de la 064 remet exactement cet état — plus aucun droit
#     sur les séquences, ni présentes ni futures. Tout ce qui suit éprouve donc
#     la 064 SEULE, comme en production.
migrer_base_jetable down 064 > /dev/null 2> "$TRAVAIL/retour.erreur" || true
attendu "le retour arrière de la 064 est annoncé comme une panne de sauvegarde" grep -q 'LA SAUVEGARDE NE PEUT PAS LIRE .*la séquence connecteurs_occurrences_id_seq' "$TRAVAIL/retour.erreur"
if sauvegarder > /dev/null 2> "$TRAVAIL/panne.erreur"; then
  mauvais "sans la 064, la sauvegarde aboutit : la 064 ne répare donc rien"
else
  bon "sans la 064, pg_dump échoue — comme sur le serveur cette nuit-là"
fi
attendu "sur la même séquence" grep -q 'connecteurs_occurrences_id_seq' "$TRAVAIL/panne.erreur"
attendu "la 064 se rejoue" migrer_base_jetable up
attendu "et la sauvegarde aboutit de nouveau" sauvegarder

# Ce que fera une migration ORDINAIRE demain : une table à identité, sans une
# ligne pour le rôle de sauvegarde. C'est exactement ce qu'était la 059.
cat > "$OUTIL/migrations/901_essai_ordinaire.up.sql" <<'SQL'
CREATE TABLE essai_ordinaire (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, note text);
SQL
echo 'DROP TABLE IF EXISTS essai_ordinaire;' > "$OUTIL/migrations/901_essai_ordinaire.down.sql"
attendu "une migration à séquence écrite demain est acceptée, sans une ligne pour la sauvegarde" migrer_base_jetable up
attendu "sa séquence est lisible d'office par la sauvegarde" egal "$(sql "SELECT has_sequence_privilege('nodeos_backup', 'essai_ordinaire_id_seq', 'SELECT')")" t
attendu "et la sauvegarde aboutit toujours" sauvegarder
echo

if [ "$ECHECS" -gt 0 ]; then
  echo "✘ $ECHECS vérification(s) en échec." >&2
  exit 1
fi
echo "✔ La sauvegarde de PostgreSQL lit tout, ne garde pas les carnets, et l'outil de migration tient la garde."
