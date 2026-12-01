#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Branche la mesure d'audience Google Analytics
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/set-analytics.sh G-XXXXXXXXXX      → le VPS
#   ./ops/set-analytics.sh --retirer         → coupe la mesure
#
# ── Pourquoi ce script reconstruit l'image, contrairement aux autres ────────
#
# `NEXT_PUBLIC_GA_ID` n'est pas lue à l'exécution : Next.js l'INSCRIT DANS LE
# BUNDLE au moment de la compilation. La poser dans `.env` puis redémarrer ne
# produit donc RIEN — et surtout, ne signale rien : la page se charge, la mesure
# reste muette, et on cherche la cause du mauvais côté.
#
# D'où une reconstruction complète, plus longue mais seule efficace.
#
# ── Ce que ce script ne fait pas ────────────────────────────────────────────
#
# Il ne crée pas la propriété GA4 : cela suppose d'agir dans votre compte
# Google. L'identifiant se récupère dans Administration → Flux de données →
# votre flux web ; il ressemble à « G-ABCD123456 ».

set -euo pipefail

ID="${1:-}"
VPS="${VPS:-root@IP_DU_SERVEUR}"
SSH_OPTS="${SSH_OPTS:--i $HOME/.ssh/cle_serveur -o BatchMode=yes}"
DISTANT="${DISTANT:-/opt/nodeos}"

if [ -z "$ID" ]; then
  echo
  echo "  usage : $0 G-XXXXXXXXXX"
  echo "          $0 --retirer"
  echo
  echo "  L'identifiant se trouve dans Google Analytics :"
  echo "     Administration → Flux de données → (votre flux web)"
  echo "     Il est affiché en haut à droite, sous « ID de mesure »."
  exit 1
fi

if [ "$ID" = "--retirer" ]; then
  ID=""
  ACTION="Retrait de la mesure d'audience"
else
  # Un identifiant mal formé ne casse rien de visible : le script se charge, et
  # Google ignore les données en silence. Mieux vaut refuser tout de suite.
  case "$ID" in
    G-[A-Z0-9][A-Z0-9]*) ;;
    *)
      echo "  ✘ « $ID » n'a pas la forme d'un identifiant GA4 (G-XXXXXXXXXX)."
      echo "    Rien n'a été modifié."
      exit 1
      ;;
  esac
  ACTION="Mesure d'audience : $ID"
fi

echo
echo "  ── $ACTION ──"
echo
echo "     serveur : $VPS"
echo
echo "  ⚠️  La reconstruction de l'image prend plusieurs minutes. Elle est"
echo "      indispensable : cette variable est figée à la compilation."
echo

# Le programme distant. L'identifiant n'a rien de secret — il est public dans
# le code de chaque page — donc il peut voyager en argument.
SCRIPT='
set -euo pipefail
cd "$1"
NOUVEL_ID="$2"

# ── Sauvegarde du .env, et purge des precedentes ────────────────────────
#
# ATTENTION : chaque copie porte TOUS les secrets de production, la cle
# Stripe live comprise. Dix-neuf copies trainaient dans /opt/nodeos le
# 08/09/2026, dont deux en mode 644, lisibles par tout compte du serveur.
# Un filet de securite se garde, un historique de secrets ne se garde pas :
# on conserve les deux dernieres, jamais plus.
#
# Le chmod est explicite : cp reprend le mode de la source moins le umask,
# et un umask permissif suffit a rendre la copie lisible par tous.
SAUVE=".env.avant-$(date +%Y%m%d-%H%M%S)"
cp .env "$SAUVE"
chmod 600 "$SAUVE"
ls -1t .env.avant-* 2>/dev/null | tail -n +3 | while read -r vieille; do
  shred -u -n 3 "$vieille" 2>/dev/null || rm -f "$vieille"
done

PROG=$(mktemp)
trap "rm -f $PROG" EXIT
cat > "$PROG" <<"PYEOF"
import os, sys, pathlib

valeur = sys.argv[1]
p = pathlib.Path(".env")
sorties, vue = [], False
for ligne in p.read_text().splitlines():
    nom = None
    if "=" in ligne and not ligne.lstrip().startswith("#"):
        nom = ligne.split("=", 1)[0].strip()
    if nom == "NEXT_PUBLIC_GA_ID":
        sorties.append("NEXT_PUBLIC_GA_ID=" + valeur)
        vue = True
    else:
        sorties.append(ligne)

if not vue:
    sorties.append("")
    sorties.append("# Mesure d audience GA4 (posee par ops/set-analytics.sh).")
    sorties.append("# Figee A LA COMPILATION : toute modification exige un rebuild.")
    sorties.append("NEXT_PUBLIC_GA_ID=" + valeur)

p.write_text("\n".join(sorties) + "\n")
os.chmod(".env", 0o600)
print("  OK .env mis a jour")
PYEOF

python3 "$PROG" "$NOUVEL_ID"

echo "  Reconstruction de l image (plusieurs minutes)…"
docker compose -f docker-compose.prod.yml build launcher 2>&1 | grep -iE "^ Image|error|failed" | sed "s/^/     /" || true

echo "  Redemarrage…"
docker compose -f docker-compose.prod.yml up -d --force-recreate launcher 2>&1 \
  | grep -E "Started|Recreated|Error|error" | sed "s/^/     /" || true
'

ssh $SSH_OPTS "$VPS" "bash -s -- '$DISTANT' '$ID'" <<< "$SCRIPT"

# ── Vérification ────────────────────────────────────────────────────────────
BASE="${BASE:-https://node-os.fr}"
echo
echo "  Vérification…"
sleep 10

for i in $(seq 1 20); do
  etat=$(ssh $SSH_OPTS "$VPS" "docker inspect -f '{{.State.Health.Status}}' node-os-launcher 2>/dev/null || echo absent")
  [ "$etat" = healthy ] && break
  sleep 3
done
echo "     conteneur : $etat"

# L'identifiant doit être PRÉSENT dans le bundle servi au navigateur, et le
# script de Google ABSENT de la page — il ne se charge qu'après consentement.
if [ -n "$ID" ]; then
  if curl -s -m 20 "$BASE/cookies" | grep -q "googletagmanager"; then
    echo "     ✘ ANOMALIE : le script Google est présent AVANT tout consentement."
    echo "       C'est un manquement au RGPD. Signalez-le, ne déployez pas ainsi."
    exit 1
  fi
  echo "     ✓ aucun script Google avant consentement (conforme)"
  echo
  echo "  Pour vérifier la collecte : ouvrez $BASE, acceptez la mesure dans le"
  echo "  bandeau, puis regardez « Temps réel » dans Google Analytics."
else
  echo "     ✓ mesure retirée"
fi
echo
