#!/bin/sh
# Accorde un essai gratuit de NØDE IA à un compte NØDE CAD.
#
# Usage : ops/node-cad/accorder-essai.sh <adresse> [jours]
#   ops/node-cad/accorder-essai.sh atelier@exemple.fr        # 14 jours
#   ops/node-cad/accorder-essai.sh atelier@exemple.fr 30
#
# L'essai est accordé À LA MAIN (décision de Matthias, 24/10/2026) : la personne
# le demande dans NØDE CAD ou sur /cad, l'exploitant reçoit un e-mail
# (`lib/mail/essai-node-cad.ts`) et lance cette commande. NØDE IA s'ouvre dans
# le logiciel à la demande suivante ; le plafond d'essai est celui de
# `IA_NODE_CAD.plafondEssai` (`launcher/src/config/node-cad.ts`).
#
# Un essai se donne une fois : la commande refuse un compte qui en a déjà eu un.
# Pour le prolonger exprès, `PROLONGER=1 ops/node-cad/accorder-essai.sh …`.
set -eu

ADRESSE="${1:?Usage : accorder-essai.sh <adresse> [jours]}"
JOURS="${2:-14}"
VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE="${CLE_SSH:-$HOME/.ssh/cle_serveur}"
SSH="ssh -i $CLE -o BatchMode=yes -o IPQoS=none"
PG_CONTAINER="${PG_CONTAINER:-node-os-postgres}"
PG_SUPERUSER="${PG_SUPERUSER:-nodeos_bootstrap}"
PG_DATABASE="${PG_DATABASE:-nodeos}"

# Une adresse et un nombre : rien d'autre ne part dans la requête SQL.
printf '%s' "$ADRESSE" | grep -Eq '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' \
  || { echo "Adresse illisible : $ADRESSE" >&2; exit 1; }
printf '%s' "$JOURS" | grep -Eq '^[0-9]{1,3}$' && [ "$JOURS" -ge 1 ] && [ "$JOURS" -le 90 ] \
  || { echo "Nombre de jours entre 1 et 90 : $JOURS" >&2; exit 1; }
ADRESSE=$(printf '%s' "$ADRESSE" | tr 'A-Z' 'a-z')

if [ "${PROLONGER:-0}" = 1 ]; then
  CONDITION="TRUE"
else
  CONDITION="essai_fin IS NULL"
fi

REQUETE="UPDATE node_cad_comptes
            SET essai_fin = now() + interval '$JOURS days'
          WHERE LOWER(email) = '$ADRESSE' AND $CONDITION
      RETURNING to_char(essai_fin AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI')"

FIN=$($SSH "$VPS" "docker exec -i $PG_CONTAINER psql -U $PG_SUPERUSER -d $PG_DATABASE -tAq" <<EOF
$REQUETE;
EOF
)

if [ -n "$FIN" ]; then
  echo "Essai de NØDE IA accordé à $ADRESSE jusqu'au $FIN."
  exit 0
fi

EXISTE=$($SSH "$VPS" "docker exec -i $PG_CONTAINER psql -U $PG_SUPERUSER -d $PG_DATABASE -tAq" <<EOF
SELECT CASE WHEN essai_fin IS NULL THEN 'sans essai' ELSE 'essai déjà donné, jusqu''au ' || to_char(essai_fin AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY') END
  FROM node_cad_comptes WHERE LOWER(email) = '$ADRESSE';
EOF
)
if [ -z "$EXISTE" ]; then
  echo "Aucun compte NØDE CAD pour $ADRESSE : la personne doit d'abord se connecter (page /cad ou logiciel)." >&2
else
  echo "Rien changé pour $ADRESSE : $EXISTE. PROLONGER=1 pour le prolonger exprès." >&2
fi
exit 1
