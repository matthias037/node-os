#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Pose le mot de passe d'un compte Frappe — sans qu'il s'affiche nulle part
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/set-admin-password.sh <site> <adresse>
#   ex. : ./ops/set-admin-password.sh node-os.fr vous@exemple.fr
#
# ── Pourquoi un script plutôt que `bench set-password` ──────────────────────
#
# `bench set-password <user> <mdp>` prend le mot de passe EN ARGUMENT. Un
# argument est visible dans `ps` de tout utilisateur de la machine pendant
# l'exécution, et reste dans l'historique du shell. Sur un compte
# super-administrateur, c'est exactement ce qu'il ne faut pas faire.
#
# Ici, le mot de passe ne quitte jamais l'ENTRÉE STANDARD : `read -rs` en
# local, puis stdin de ssh, puis stdin de l'interpréteur Python distant. Le
# programme, lui, est déposé dans un fichier — il n'a rien de secret.
#
# ⚠️  `bench console` ne convient pas : il lit SON PROGRAMME sur stdin, qui
#     porte déjà le mot de passe. D'où l'appel direct à l'interpréteur du
#     bench, avec `frappe.init()` explicite.

set -euo pipefail

SITE="${1:-}"
ADRESSE="${2:-}"
VPS="${VPS:-root@IP_DU_SERVEUR}"
SSH_OPTS="${SSH_OPTS:--i $HOME/.ssh/cle_serveur -o BatchMode=yes}"
CONTENEUR="${CONTENEUR:-crm-frappe-1}"

if [ -z "$SITE" ] || [ -z "$ADRESSE" ]; then
  echo "  usage : $0 <site> <adresse>" >&2
  exit 1
fi

echo
echo "  ── Mot de passe d'un compte Frappe ──"
echo
echo "     serveur : $VPS"
echo "     site    : $SITE"
echo "     compte  : $ADRESSE"
echo
echo "  ⚠️  Un compte Frappe existe séparément sur CHAQUE site. Le mot de passe"
echo "      posé ici ne vaut que pour « $SITE » — celui de votre espace"
echo "      d'entreprise reste inchangé."
echo
printf "  Nouveau mot de passe\n    → "
read -rs MOTDEPASSE || true
echo
printf "  Confirmation\n    → "
read -rs CONFIRME || true
echo

if [ -z "$MOTDEPASSE" ]; then
  echo
  echo "  Aucun mot de passe saisi — rien n'a été modifié."
  exit 0
fi
if [ "$MOTDEPASSE" != "$CONFIRME" ]; then
  echo
  echo "  ✘ Les deux saisies diffèrent — rien n'a été modifié."
  exit 1
fi
case "$MOTDEPASSE" in
  *[[:space:]]*)
    echo "  ✘ Le mot de passe contient une espace — collage incomplet ? Rien n'a été fait."
    exit 1
    ;;
esac

# Programme distant : le site et l'adresse y sont injectés, le mot de passe non.
PROG=$(cat <<PY
import sys, frappe
mdp = sys.stdin.readline().rstrip("\n")
if not mdp:
    raise SystemExit("mot de passe vide")
frappe.init(site="$SITE", sites_path="/home/frappe/frappe-bench/sites")
frappe.connect()
if not frappe.db.exists("User", "$ADRESSE"):
    raise SystemExit("COMPTE_INTROUVABLE")
from frappe.utils.password import update_password
update_password("$ADRESSE", mdp)
frappe.db.commit()
print("MOT_DE_PASSE_POSE")
PY
)
B64=$(printf '%s' "$PROG" | base64 | tr -d '\n')

printf '%s\n' "$MOTDEPASSE" | ssh $SSH_OPTS "$VPS" \
  "docker exec -i $CONTENEUR bash -lc \"printf %s '$B64' | base64 -d > /tmp/poser-mdp.py; cd /home/frappe/frappe-bench/sites && ../env/bin/python /tmp/poser-mdp.py; r=\\\$?; rm -f /tmp/poser-mdp.py; exit \\\$r\"" \
  | tail -2

unset MOTDEPASSE CONFIRME
echo
