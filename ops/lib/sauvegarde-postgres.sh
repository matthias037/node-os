# shellcheck shell=bash
# ══════════════════════════════════════════════════════════════════
# Les options de `pg_dump` pour la sauvegarde de PostgreSQL.
#
# Une seule définition, lue par `ops/backup.sh` (le serveur, chaque nuit) et par
# `ops/essai-sauvegarde.sh` (une base jetable) : l'essai éprouve ainsi la
# commande qui tourne réellement, et non une copie qui aurait dérivé.
#
# ── Format `custom` (-Fc) ───────────────────────────────────────────────────
#
# Compressé, et restaurable table par table avec `pg_restore`, ce qu'un dump SQL
# brut ne permet pas.
#
# ── Les tables sauvegardées SANS leur contenu ───────────────────────────────
#
# `contacts_imports` porte les carnets d'adresses que des personnes viennent de
# faire lire chez Google ou Microsoft, le temps de choisir qui devient une
# piste. Ce sont des données de TIERS, et l'écran comme la politique de
# confidentialité disent « vingt-quatre heures au plus ». Une sauvegarde prise
# pendant ces vingt-quatre heures les aurait gardées quatorze jours sur le
# serveur et soixante hors du serveur. Il n'y a rien à restaurer non plus : c'est
# un brouillon, la personne relit son carnet d'un clic.
#
# La table elle-même reste dans la sauvegarde — une restauration rend un schéma
# complet, avec une table vide.
#
# ⚠️  N'ajouter ici qu'une table dont la perte ne coûte rien à personne. La
#     liste est verrouillée par un test (`launcher/tests/sauvegarde.test.mts`) :
#     l'allonger est une décision, pas une commodité.
# ══════════════════════════════════════════════════════════════════

TABLES_SANS_CONTENU=(contacts_imports)

OPTIONS_PG_DUMP=(-Fc --no-owner)
for _table in "${TABLES_SANS_CONTENU[@]}"; do
  OPTIONS_PG_DUMP+=("--exclude-table-data=$_table")
done
unset _table
