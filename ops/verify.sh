#!/usr/bin/env bash
#
# NØDE OS — preuve qu'un bannissement BLOQUE réellement.
#
#   sudo ./ops/fail2ban/verify.sh
#
# ── Pourquoi un script séparé de l'installation ─────────────────────────────
#
# `install.sh` vérifie que la plomberie est en place. Celui-ci vérifie que l'eau
# coule : il bannit une adresse de documentation, constate que la règle DROP
# existe bien dans la chaîne du jail, puis la débannit.
#
# C'est le seul contrôle qui distingue « fail2ban journalise des bannissements »
# de « fail2ban bloque » — la confusion entre les deux étant l'échec classique
# de fail2ban derrière Docker.
#
# L'adresse utilisée appartient à TEST-NET-3 (RFC 5737), réservée à la
# documentation : elle n'est routée nulle part, bannir ne coupe donc personne.

set -euo pipefail

# RFC 5737 — jamais attribuée, jamais routable.
IP_TEST="203.0.113.77"
JAIL="${1:-nodeos-auth}"

if [ "$(id -u)" -ne 0 ]; then
  echo "✘ À lancer en root (sudo) : lecture d'iptables." >&2
  exit 1
fi

echo "═══ Vérification du jail « $JAIL » ═══"
echo

if ! fail2ban-client status "$JAIL" >/dev/null 2>&1; then
  echo "✘ Jail « $JAIL » inconnu. Jails actifs :" >&2
  fail2ban-client status >&2
  exit 1
fi

echo "1. Le saut est-il branché dans DOCKER-USER ?"
if iptables -n -L DOCKER-USER 2>/dev/null | grep -q "f2b-$JAIL"; then
  echo "   ✔ f2b-$JAIL présent"
else
  echo "   ✘ f2b-$JAIL ABSENT : les bannissements de ce jail n'ont aucun effet."
  echo "     Cause la plus fréquente : ops/firewall.sh a été relancé depuis."
  echo "     Correctif :  systemctl restart fail2ban"
  exit 1
fi
echo

echo "2. Bannissement d'essai de $IP_TEST"
fail2ban-client set "$JAIL" banip "$IP_TEST" >/dev/null
sleep 1

if iptables -n -L "f2b-$JAIL" 2>/dev/null | grep -q "$IP_TEST"; then
  echo "   ✔ règle DROP effectivement posée dans f2b-$JAIL :"
  iptables -n -L "f2b-$JAIL" | grep "$IP_TEST" | sed 's/^/     /'
else
  echo "   ✘ AUCUNE règle iptables pour $IP_TEST."
  echo "     fail2ban a enregistré le bannissement sans le faire appliquer :"
  echo "     c'est exactement le faux positif que ce script cherche."
  fail2ban-client set "$JAIL" unbanip "$IP_TEST" >/dev/null 2>&1 || true
  exit 1
fi
echo

echo "3. Ordre des règles dans DOCKER-USER"
echo "   Le saut doit précéder les RETURN sur 80/443, sinon le trafic web"
echo "   ressort de la chaîne avant d'être filtré."
iptables -n -L DOCKER-USER --line-numbers | head -8 | sed 's/^/   /'
pos=$(iptables -n -L DOCKER-USER --line-numbers | grep "f2b-$JAIL" | awk '{print $1}' | head -1)
ret=$(iptables -n -L DOCKER-USER --line-numbers | grep -n "dpt:80" | head -1 | cut -d: -f1)
echo
if [ -n "$pos" ] && [ "$pos" -le 3 ]; then
  echo "   ✔ saut en position $pos — évalué avant les autorisations 80/443"
else
  echo "   ⚠️  saut en position ${pos:-?} : vérifier qu'aucun RETURN ne le précède"
fi
echo

echo "4. Levée du bannissement d'essai"
fail2ban-client set "$JAIL" unbanip "$IP_TEST" >/dev/null
if iptables -n -L "f2b-$JAIL" 2>/dev/null | grep -q "$IP_TEST"; then
  echo "   ✘ la règle subsiste — à retirer à la main :"
  echo "     iptables -D f2b-$JAIL -s $IP_TEST -j DROP"
  exit 1
fi
echo "   ✔ règle retirée"
echo

echo "═══ Le jail « $JAIL » bloque réellement ═══"
echo
echo "Contrôle complémentaire, depuis une AUTRE machine :"
echo "  for i in \$(seq 1 30); do curl -s -o /dev/null -X POST \\"
echo "    https://<domaine>/api/auth/login -H 'Content-Type: application/json' \\"
echo "    -d '{\"usr\":\"x@y.z\",\"pwd\":\"faux\"}'; done"
echo "  puis :  fail2ban-client status $JAIL"
echo "La machine d'essai doit ensuite tomber en timeout, pas recevoir un refus."
