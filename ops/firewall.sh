#!/usr/bin/env bash
# ═════════════════════════════════════════════════════════════════════════════
# NØDE OS — pare-feu du VPS (Debian/Ubuntu, ufw).
#
#   sudo SSH_PORT=2222 ./ops/firewall.sh --apply
#   ./ops/firewall.sh                      # simulation, n'applique rien
#
# ── Ce que ce script ferme ──────────────────────────────────────────────────
#
# L'audit a relevé Frappe publié sur `0.0.0.0:8009`, `:8088` et `:9000`, donc
# l'ERP joignable en direct depuis Internet, hors Caddy — sans TLS, sans ses logs
# d'accès et sans rate limiting. La bonne correction est de ne PAS publier ces
# ports (fait dans docker-compose.prod.yml), mais un pare-feu reste la seconde
# barrière : il protège des ports qu'on republiera par erreur un jour.
#
# ── ⚠️  Docker contourne ufw, et c'est le piège principal ────────────────────
#
# Docker écrit ses propres règles dans la chaîne iptables `DOCKER`, évaluée AVANT
# celles d'ufw. Un `ports: - "5432:5432"` reste donc joignable depuis Internet
# MÊME avec « ufw deny 5432 ». Beaucoup de VPS se croient protégés pour cette
# raison exacte.
#
# Deux mesures ici :
#   1. `ufw` pour le trafic non-Docker (SSH, et tout le reste) ;
#   2. une règle DOCKER-USER qui n'autorise vers les conteneurs que 80 et 443.
#      C'est la seule chaîne qu'ufw ne peut pas court-circuiter.
#
# ── Ordre des opérations, à ne pas inverser ─────────────────────────────────
#
# Le port SSH est autorisé AVANT l'activation. Activer ufw avec la politique
# « deny incoming » sans avoir ouvert SSH coupe l'accès au serveur, et il faut
# alors la console de secours de l'hébergeur.
# ═════════════════════════════════════════════════════════════════════════════
set -euo pipefail

SSH_PORT="${SSH_PORT:-22}"
APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1

run() {
  if [ "$APPLY" -eq 1 ]; then
    echo "  \$ $*"
    "$@"
  else
    echo "  [simulation] $*"
  fi
}

if [ "$APPLY" -eq 1 ] && [ "$(id -u)" -ne 0 ]; then
  echo "✘ À lancer avec sudo pour appliquer." >&2
  exit 1
fi

if [ "$SSH_PORT" = "22" ]; then
  echo "⚠️  SSH_PORT=22. L'audit recommande un port non standard : le 22 encaisse"
  echo "    un balayage permanent. Relancer avec SSH_PORT=<port> après avoir"
  echo "    modifié /etc/ssh/sshd_config ET redémarré sshd — sinon vous perdez"
  echo "    l'accès au serveur."
  echo
fi

echo "Pare-feu NØDE OS — SSH sur $SSH_PORT"
echo

echo "1. Politique par défaut"
run ufw --force reset
run ufw default deny incoming
run ufw default allow outgoing

echo
echo "2. SSH (AVANT activation — sinon perte d'accès)"
run ufw allow "$SSH_PORT/tcp" comment "SSH"

echo
echo "3. HTTP/HTTPS — les deux SEULS ports publics"
# Le 80 est requis : défi HTTP-01 de Let's Encrypt et redirection vers HTTPS.
run ufw allow 80/tcp comment "Caddy HTTP (ACME + redirection)"
run ufw allow 443/tcp comment "Caddy HTTPS"
run ufw allow 443/udp comment "Caddy HTTP/3 (QUIC)"

echo
echo "4. Activation"
run ufw --force enable

echo
echo "5. Verrouillage du trafic Docker (chaîne DOCKER-USER)"
# ufw ne peut pas filtrer ce que Docker publie : ses règles sont évaluées après
# celles de la chaîne DOCKER. DOCKER-USER est la seule insérée en amont.
if [ "$APPLY" -eq 1 ]; then
  # ── Une seule source de vérité, appliquée maintenant ET au démarrage ────────
  #
  # Ces règles vivent en mémoire et Docker les recrée à sa façon à chaque
  # démarrage. Sans persistance, un reboot laisse un état trompeur : `ufw status`
  # dit « active », et pourtant TOUS les ports publiés par un conteneur sont de
  # nouveau joignables, puisque Docker court-circuite la chaîne INPUT.
  #
  # ⚠️  NE PAS utiliser `iptables-persistent` : sous Ubuntu 24.04 ce paquet est
  #     en CONFLIT avec ufw, et `apt install iptables-persistent` DÉSINSTALLE
  #     ufw sans rien demander. Mesuré le 07/08/2026 : la commande a réussi, les
  #     règles ont bien été sauvegardées — et le pare-feu de l'hôte avait
  #     disparu, chaînes `ufw-*` vidées et politique INPUT repassée à ACCEPT.
  #     Le serveur paraissait protégé ; il ne l'était plus.
  #
  # On écrit donc les règles dans un script, appelé ici et par une unité systemd
  # ordonnancée après Docker. Pas de paquet supplémentaire, pas de conflit.
  cat > /usr/local/sbin/nodeos-docker-firewall <<'RULES'
#!/bin/sh
# Engendré par ops/firewall.sh — ne pas modifier à la main.
#
# ufw ne peut pas filtrer ce que Docker publie : ses règles sont évaluées après
# celles de la chaîne DOCKER. DOCKER-USER est la seule insérée en amont.
set -e
iptables -N DOCKER-USER 2>/dev/null || true
iptables -F DOCKER-USER

# Les connexions déjà établies et les flux inter-conteneurs restent libres.
iptables -A DOCKER-USER -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN
iptables -A DOCKER-USER -i docker0 -j RETURN
iptables -A DOCKER-USER -s 172.16.0.0/12 -j RETURN

# Seuls 80 et 443 sont atteignables depuis l'extérieur.
iptables -A DOCKER-USER -p tcp --dport 80 -j RETURN
iptables -A DOCKER-USER -p tcp --dport 443 -j RETURN
iptables -A DOCKER-USER -p udp --dport 443 -j RETURN

# Tout autre port publié par un conteneur est rejeté, même par erreur de compose.
iptables -A DOCKER-USER -j DROP
RULES
  chmod 700 /usr/local/sbin/nodeos-docker-firewall
  run /usr/local/sbin/nodeos-docker-firewall
  echo "  ✔ règles DOCKER-USER posées"

  cat > /etc/systemd/system/nodeos-docker-firewall.service <<'UNIT'
[Unit]
Description=Regles DOCKER-USER de NODE OS
# Docker recree ses chaines a chaque demarrage : ces regles doivent etre
# reposees APRES lui, sinon elles sont ecrasees.
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/nodeos-docker-firewall
# Le script vide DOCKER-USER, donc retire les sauts f2b-* de fail2ban. S'il
# tourne (relance a la main, mise a jour de Docker), on le relance pour qu'il
# rebranche ses chaines ; au demarrage de la machine il n'est pas encore la
# (son drop-in le fait attendre cette unite) et try-restart ne fait rien.
ExecStartPost=-/usr/bin/systemctl try-restart fail2ban.service

[Install]
WantedBy=multi-user.target
UNIT
  run systemctl daemon-reload
  run systemctl enable --now nodeos-docker-firewall.service
  echo "  ✔ règles reposées à chaque démarrage (unité systemd)"

  # ── Interaction avec fail2ban ──────────────────────────────────────────────
  #
  # Le `iptables -F DOCKER-USER` en tête de cette section vide la chaîne, donc
  # supprime le saut vers les chaînes f2b-* ET tous les bannissements en cours.
  #
  # Aucune erreur n'apparaît : fail2ban continue de détecter et de journaliser
  # « Ban … », mais plus rien n'est bloqué. C'est précisément le faux sentiment
  # de sécurité que ce script doit éviter, d'où ce contrôle explicite.
  if command -v fail2ban-client >/dev/null 2>&1; then
    echo
    echo "  fail2ban est installé : la purge ci-dessus a retiré ses règles."
    if systemctl restart fail2ban 2>/dev/null; then
      sleep 2
      if iptables -n -L DOCKER-USER | grep -q 'f2b-'; then
        echo "  ✔ fail2ban relancé, ses chaînes sont de nouveau branchées"
      else
        echo "  ✘ fail2ban relancé mais AUCUNE chaîne f2b- dans DOCKER-USER."
        echo "    Les jails HTTP ne bloquent rien. Diagnostiquer avec :"
        echo "      ops/fail2ban/verify.sh"
      fi
    else
      echo "  ⚠️  Relance automatique impossible. À faire à la main :"
      echo "      systemctl restart fail2ban"
    fi
  fi
else
  echo "  [simulation] iptables -A DOCKER-USER … (80/443 autorisés, reste DROP)"
fi

echo
echo "6. Vérification"
if [ "$APPLY" -eq 1 ]; then
  ufw status verbose
  echo
  echo "Contrôle depuis une machine EXTÉRIEURE (pas depuis le VPS) :"
  echo "  nmap -Pn -p 22,80,443,3306,5432,6379,8000,8009,8080 <ip-du-vps>"
  echo "Attendu : seuls $SSH_PORT, 80 et 443 en « open »."
else
  echo "  Simulation terminée. Relancer avec --apply pour appliquer."
fi
