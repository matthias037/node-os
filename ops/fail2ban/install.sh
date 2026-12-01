#!/usr/bin/env bash
#
# NØDE OS — installation de fail2ban sur le VPS (Debian/Ubuntu).
#
#   sudo CADDY_LOG=/opt/node-os/logs/caddy/access.log ./ops/fail2ban/install.sh
#
# ── Pourquoi sur l'hôte et non en conteneur ─────────────────────────────────
#
# fail2ban manipule iptables. En conteneur, il lui faudrait `NET_ADMIN` et le
# réseau de l'hôte — c'est-à-dire lui confier la pile réseau entière, pour une
# fonction qui consiste justement à réduire la surface d'attaque. Et le jail SSH
# vise un démon de l'hôte, qu'un conteneur ne voit pas.
#
# ── Ce que le script vérifie AVANT d'activer ────────────────────────────────
#
# Un fail2ban mal branché est pire qu'aucun fail2ban : il journalise ses
# bannissements, `status` affiche des adresses, et rien n'est bloqué. Chaque
# contrôle ci-dessous ferme un de ces cas.

set -euo pipefail

CADDY_LOG="${CADDY_LOG:-}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "═══ NØDE OS — installation de fail2ban ═══"
echo

# ── 1. Contrôles préalables ──────────────────────────────────────────────────

if [ "$(id -u)" -ne 0 ]; then
  echo "✘ À lancer en root (sudo) : la configuration vit dans /etc/fail2ban." >&2
  exit 1
fi

if [ -z "$CADDY_LOG" ]; then
  echo "✘ CADDY_LOG non renseigné." >&2
  echo "  Chemin du journal d'accès de Caddy, tel que visible depuis l'HÔTE." >&2
  echo "  Il correspond au bind mount ./logs/caddy du docker-compose." >&2
  echo >&2
  echo "  Exemple :  sudo CADDY_LOG=/opt/node-os/logs/caddy/access.log $0" >&2
  exit 1
fi

if [ ! -f "$CADDY_LOG" ]; then
  # Refus délibéré : un logpath inexistant fait démarrer fail2ban sans erreur
  # visible, et les jails HTTP ne liraient jamais rien.
  echo "✘ $CADDY_LOG est introuvable." >&2
  echo "  La pile a-t-elle démarré au moins une fois avec le Caddyfile à jour ?" >&2
  echo "  Le bloc « log » doit écrire dans un fichier, pas sur stderr." >&2
  exit 1
fi

if ! head -1 "$CADDY_LOG" | grep -q '"client_ip"'; then
  echo "✘ $CADDY_LOG ne contient pas de champ « client_ip »." >&2
  echo "  Le journal n'est pas au format JSON attendu : les filtres ne" >&2
  echo "  correspondraient à rien et aucun bannissement n'aurait lieu." >&2
  exit 1
fi

if ! iptables -n -L DOCKER-USER >/dev/null 2>&1; then
  echo "✘ La chaîne DOCKER-USER n'existe pas." >&2
  echo "  Docker est-il installé et démarré ? Lancer d'abord ops/firewall.sh." >&2
  exit 1
fi

echo "1. Contrôles préalables : ✔"
echo "   journal   : $CADDY_LOG"
echo

# ── 2. Installation du paquet ────────────────────────────────────────────────

if ! command -v fail2ban-server >/dev/null 2>&1; then
  echo "2. Installation du paquet"
  apt-get update -qq
  apt-get install -y fail2ban
else
  echo "2. fail2ban déjà présent : $(fail2ban-server --version 2>&1 | head -1)"
fi
echo

# ── 3. Dépôt de la configuration ─────────────────────────────────────────────

echo "3. Dépôt de la configuration"
install -m 0644 "$SRC/action.d/nodeos-docker-user.conf" /etc/fail2ban/action.d/
for f in "$SRC"/filter.d/*.conf; do
  install -m 0644 "$f" /etc/fail2ban/filter.d/
  echo "   filtre : $(basename "$f")"
done

# Le chemin du journal est injecté ici plutôt que codé dans le fichier versionné :
# il dépend de l'endroit où le dépôt est déployé.
sed "s#@CADDY_LOG@#${CADDY_LOG}#" "$SRC/jail.d/nodeos.local" \
  > /etc/fail2ban/jail.d/nodeos.local
chmod 0644 /etc/fail2ban/jail.d/nodeos.local
echo "   jails  : /etc/fail2ban/jail.d/nodeos.local"
echo

# ── 4. Validation des filtres sur le journal RÉEL ────────────────────────────
#
# Avant de démarrer quoi que ce soit. Un filtre qui ne correspond à rien est
# l'échec le plus courant, et le plus silencieux.

echo "4. Validation des filtres sur le journal réel"
for f in nodeos-auth nodeos-abuse nodeos-scan; do
  matched=$(fail2ban-regex "$CADDY_LOG" "/etc/fail2ban/filter.d/$f.conf" 2>/dev/null \
            | grep -oE '[0-9]+ matched' | grep -oE '^[0-9]+' || echo 0)
  printf "   %-14s %s ligne(s) reconnue(s)\n" "$f" "$matched"
done
echo "   (zéro n'est pas forcément une anomalie : il faut que le journal"
echo "    contienne déjà des tentatives correspondantes.)"
echo

# ── 5. Démarrage ─────────────────────────────────────────────────────────────

echo "5. Démarrage"

# ── Ordre au démarrage de la machine ────────────────────────────────────────
#
# L'unité livrée par Ubuntu démarre fail2ban après `network.target`, donc AVANT
# Docker : la chaîne DOCKER-USER n'existe pas encore, `actionstart` échoue en
# silence, et l'unité nodeos-docker-firewall qui passe ensuite vide la chaîne
# de toute façon. Résultat après chaque reboot : trois jails « actifs » qui ne
# bloquent rien. Le drop-in fait attendre fail2ban jusqu'à ce que Docker ET les
# règles DOCKER-USER soient en place.
mkdir -p /etc/systemd/system/fail2ban.service.d
cat > /etc/systemd/system/fail2ban.service.d/nodeos.conf <<'DROPIN'
# NØDE OS — posé par ops/fail2ban/install.sh. Voir ce script.
[Unit]
After=docker.service nodeos-docker-firewall.service
DROPIN
systemctl daemon-reload
echo "   ordre au démarrage : après docker.service et nodeos-docker-firewall.service"

systemctl enable fail2ban >/dev/null 2>&1 || true
systemctl restart fail2ban
sleep 3
echo

# ── 6. Vérification que le saut iptables est RÉELLEMENT posé ─────────────────
#
# Le contrôle décisif. Sans lui, tout ce qui précède peut être vert alors que
# rien n'est bloqué.

echo "6. Vérification du branchement iptables"
ok=1
for name in nodeos-auth nodeos-abuse nodeos-scan; do
  if iptables -n -L DOCKER-USER 2>/dev/null | grep -q "f2b-$name"; then
    echo "   ✔ f2b-$name branché dans DOCKER-USER"
  else
    echo "   ✘ f2b-$name ABSENT de DOCKER-USER — ce jail ne bloquera rien"
    ok=0
  fi
done

# Le jail sshd garde l'action par défaut de la distribution. Sur Ubuntu 24.04
# (fail2ban 1.0.2) c'est `nftables` : la chaîne vit dans la table
# `inet f2b-table`, avec un ensemble `addr-set-sshd`, et n'apparaît PAS dans
# INPUT via iptables. Mesuré le 17/09/2026 : ce contrôle concluait « absent »
# alors qu'un bannissement d'essai était bien posé dans l'ensemble nft.
if iptables -n -L INPUT 2>/dev/null | grep -q "f2b-sshd"; then
  echo "   ✔ f2b-sshd branché dans INPUT (action iptables)"
elif nft list ruleset 2>/dev/null | grep -q "addr-set-sshd"; then
  echo "   ✔ f2b-sshd branché en nftables (table inet f2b-table)"
else
  echo "   ✘ f2b-sshd absent d'INPUT et de nftables"
  ok=0
fi
echo

fail2ban-client status || true
echo

if [ "$ok" -eq 1 ]; then
  echo "═══ Installation terminée ═══"
else
  echo "⚠️  Au moins un jail n'est pas branché. Consulter :" >&2
  echo "      journalctl -u fail2ban -n 50" >&2
  exit 1
fi

echo
echo "⚠️  RAPPEL : ops/firewall.sh commence par « iptables -F DOCKER-USER »."
echo "    Après chaque exécution de ce script, relancer :"
echo "      systemctl restart fail2ban"
echo
echo "Vérifier qu'un bannissement bloque réellement (depuis une AUTRE machine) :"
echo "  ops/fail2ban/verify.sh"
