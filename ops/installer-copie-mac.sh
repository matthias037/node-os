#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Installe la copie des sauvegardes sur ce Mac — la clé ne passe que par vous
# ═══════════════════════════════════════════════════════════════════════════
#
#   brew install age          (une fois)
#   ./ops/installer-copie-mac.sh
#
# ── Ce qu'il fait, dans l'ordre ─────────────────────────────────────────────
#
#   1. vérifie `age`, FileVault et l'accès au serveur ;
#   2. crée la paire de clés : la PRIVÉE va dans le trousseau de macOS, sans
#      jamais s'afficher ni toucher le disque en clair ; la PUBLIQUE part dans
#      le .env du serveur — elle ne permet que de chiffrer ;
#   3. lance une sauvegarde sur le serveur, qui produit la première archive
#      chiffrée ;
#   4. installe la tâche launchd (toutes les six heures, et à l'ouverture de
#      session), puis fait une première récupération.
#
# ⚠️  ENSUITE, recopiez la clé dans votre gestionnaire de mots de passe :
#     Trousseau d'accès → « NØDE OS — clé des sauvegardes » → Afficher le mot de
#     passe. Si ce Mac disparaît, c'est la SEULE façon de relire les copies —
#     celles d'ici comme celles du serveur.
#
# Relancer ce script ne recrée PAS la clé : celle du trousseau est réutilisée.
# En créer une nouvelle rendrait illisibles toutes les archives déjà chiffrées.

set -euo pipefail

cd "$(dirname "$0")/.."

VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS=(-i "$CLE_VPS" -o BatchMode=yes -o IPQoS=none -o ConnectTimeout=20)
SERVICE="NODE OS sauvegardes age"
LIBELLE="NØDE OS — clé des sauvegardes"
DOSSIER="$HOME/Sauvegardes NODE OS"
SUPPORT="$HOME/Library/Application Support/NODE-OS"
AGENT="fr.node-os.recuperer-sauvegardes"
PLIST="$HOME/Library/LaunchAgents/$AGENT.plist"
JOURNAL="$HOME/Library/Logs/nodeos-sauvegardes.log"

echo
echo "  ── Copie des sauvegardes sur ce Mac ──"
echo

# ── 1. Prérequis ────────────────────────────────────────────────────────────
if ! command -v age-keygen >/dev/null 2>&1; then
  echo "  ✘ age n'est pas installé. Installez-le, puis relancez ce script :"
  echo "       brew install age"
  exit 1
fi
if fdesetup status 2>/dev/null | grep -q "FileVault is On"; then
  echo "  ✓ FileVault activé : le disque de ce Mac est chiffré"
else
  echo "  ⚠ FileVault n'est pas activé — Réglages Système → Confidentialité et sécurité."
  echo "    Les archives restent chiffrées, mais le reste du disque ne l'est pas."
fi
if ! ssh -n "${SSH_OPTS[@]}" "$VPS" true 2>/dev/null; then
  echo "  ✘ Serveur injoignable avec la clé $CLE_VPS — rien n'a été modifié."
  exit 1
fi
echo "  ✓ serveur joignable"

# ── 2. La paire de clés ─────────────────────────────────────────────────────
#
# La clé privée ne passe QUE par des tubes : générée, extraite, rangée dans le
# trousseau par `security -i` (qui la lit sur son entrée standard, jamais en
# argument de commande — un argument se lit dans `ps`), puis relue par tube
# pour en déduire la publique.
if security find-generic-password -s "$SERVICE" >/dev/null 2>&1; then
  echo "  ✓ clé déjà présente dans le trousseau — réutilisée"
else
  IDENTITE=$(age-keygen 2>/dev/null | grep '^AGE-SECRET-KEY-')
  if [ -z "$IDENTITE" ]; then
    echo "  ✘ la génération de la clé a échoué — rien n'a été modifié."
    exit 1
  fi
  printf 'add-generic-password -a "%s" -s "%s" -l "%s" -w %s\n' \
    "$USER" "$SERVICE" "$LIBELLE" "$IDENTITE" | security -i >/dev/null
  unset IDENTITE
  if ! security find-generic-password -s "$SERVICE" >/dev/null 2>&1; then
    echo "  ✘ la clé n'a pas pu être rangée dans le trousseau — rien n'a été modifié."
    exit 1
  fi
  echo "  ✓ clé créée et rangée dans le trousseau"
fi

PUBLIQUE=$(security find-generic-password -s "$SERVICE" -w | age-keygen -y 2>/dev/null)
case "$PUBLIQUE" in
  age1*) echo "     clé publique : $PUBLIQUE" ;;
  *) echo "  ✘ la clé du trousseau est illisible — rien n'a été modifié."; exit 1 ;;
esac

# ── 3. Le serveur : clé publique, puis première archive ─────────────────────
echo "  Serveur : clé publique et première archive chiffrée…"
ssh "${SSH_OPTS[@]}" "$VPS" "PUBLIQUE='$PUBLIQUE' bash -s" <<'DISTANT'
set -euo pipefail
cd /opt/nodeos
if ! command -v age >/dev/null 2>&1; then
  apt-get install -y age </dev/null >/dev/null
fi

# Une copie du .env avant d écrire, et jamais plus de deux : chaque copie porte
# tous les secrets de production.
SAUVE=".env.avant-$(date +%Y%m%d-%H%M%S)"
cp .env "$SAUVE"
chmod 600 "$SAUVE"
ls -1t .env.avant-* 2>/dev/null | tail -n +3 | while read -r vieille; do
  shred -u -n 3 "$vieille" 2>/dev/null || rm -f "$vieille"
done

if grep -q "^SAUVEGARDE_AGE_DESTINATAIRE=" .env; then
  sed -i "s|^SAUVEGARDE_AGE_DESTINATAIRE=.*|SAUVEGARDE_AGE_DESTINATAIRE=$PUBLIQUE|" .env
else
  printf "\n# Archives chiffrées des sauvegardes : clé PUBLIQUE age (ops/installer-copie-mac.sh)\nSAUVEGARDE_AGE_DESTINATAIRE=%s\n" "$PUBLIQUE" >> .env
fi
chmod 600 .env

# Les avertissements passent le filtre : le 15/09/2026, celui-ci ne laissait
# voir que les lignes de réussite — « aucune archive chiffrée » restait caché,
# et l installation se terminait sans qu aucune archive n existe.
if SORTIE=$(./ops/backup.sh </dev/null 2>&1); then
  printf "%s\n" "$SORTIE" | grep -E "✘|⚠|Archive chiffrée|backups-chiffrees|Sauvegarde terminée" | sed "s/^/     /" || true
  if ! ls backups-chiffrees/nodeos-*.tar.age >/dev/null 2>&1; then
    echo "     ✘ la sauvegarde s est terminée, mais AUCUNE archive chiffrée n existe."
    exit 1
  fi
else
  echo "     ✘ la sauvegarde a échoué :"
  printf "%s\n" "$SORTIE" | grep -E "✘|⚠" | sed "s/^/       /" || true
  printf "%s\n" "$SORTIE" | tail -4 | sed "s/^/       /"
  exit 1
fi
DISTANT

# ── 4. La tâche launchd ─────────────────────────────────────────────────────
#
# Le script est COPIÉ hors du dépôt : déplacer ou renommer le dossier du projet
# ne doit pas arrêter les copies en silence.
mkdir -p "$SUPPORT" "$DOSSIER" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
chmod 700 "$DOSSIER"
cp ops/recuperer-sauvegardes.sh "$SUPPORT/recuperer-sauvegardes.sh"
chmod 700 "$SUPPORT/recuperer-sauvegardes.sh"

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$AGENT</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$SUPPORT/recuperer-sauvegardes.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>VPS</key>
    <string>$VPS</string>
    <key>CLE_VPS</key>
    <string>$CLE_VPS</string>
    <key>DOSSIER</key>
    <string>$DOSSIER</string>
  </dict>
  <key>StartInterval</key>
  <integer>21600</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$JOURNAL</string>
  <key>StandardErrorPath</key>
  <string>$JOURNAL</string>
</dict>
</plist>
PLIST
plutil -lint "$PLIST" >/dev/null

launchctl bootout "gui/$(id -u)/$AGENT" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "  ✓ tâche installée : toutes les six heures, et à chaque ouverture de session"

echo "  Première récupération…"
DOSSIER="$DOSSIER" /bin/bash "$SUPPORT/recuperer-sauvegardes.sh" | sed 's/^/     /' || true
NB=$(ls -1 "$DOSSIER" 2>/dev/null | grep -c '\.tar\.age$' || true)

echo
echo "  ✔ $NB archive(s) chiffrée(s) dans « $DOSSIER »"
echo
echo "  À faire maintenant, une seule fois :"
echo "     recopiez la clé dans votre gestionnaire de mots de passe —"
echo "     Trousseau d'accès → « $LIBELLE » → Afficher le mot de passe."
echo "     Sans elle, aucune copie ne peut être relue, pas même par vous."
echo
echo "  Pour prouver qu'une copie se restaure (une fois par mois) :"
echo "     ./ops/verifier-copie-mac.sh"
echo
