#!/bin/sh
# Publie les installateurs sur https://node-os.fr/telechargements/.
#
# ⚠️  UN FICHIER PUBLIÉ N'EST JAMAIS REMPLACÉ. Caddy le sert avec
#     `Cache-Control: immutable` pendant un an : remplacer son contenu sous le
#     même nom laisserait navigateurs et proxys servir l'ancien, et l'empreinte
#     affichée sur le site ne correspondrait plus au fichier. Toute nouvelle
#     construction porte un nouveau numéro de version (package.json).
#
# ⚠️  UN FICHIER N'APPARAÎT SOUS SON NOM QU'ENTIER ET VÉRIFIÉ. Il est envoyé
#     sous un nom temporaire caché — que Caddy ne sert pas (`hide .*`) —, son
#     empreinte est recalculée SUR LE SERVEUR et comparée à celle du poste, et
#     c'est seulement alors qu'il est renommé.
#
#     Constaté le 11/09/2026 : un premier envoi coupé en route par ssh
#     (« Result too large ») avait laissé 4 Mo d'une image de 227 Mo sous son
#     nom DÉFINITIF. Caddy l'aurait servie, et la garde « jamais remplacé »
#     l'aurait ensuite protégée contre tout nouvel envoi.
set -eu
cd "$(dirname "$0")/.."

VERSION=$(node -p 'require("./package.json").version')
VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE="${CLE_SSH:-$HOME/.ssh/cle_serveur}"
DISTANT="/opt/nodeos/telechargements"
# IPQoS=none : sans lui, macOS a coupé l'envoi de 227 Mo en route.
SSH="ssh -i $CLE -o BatchMode=yes -o IPQoS=none -o ServerAliveInterval=15"
FICHIERS="dist/NODE-OS-$VERSION-mac.dmg dist/NODE-OS-$VERSION-windows.exe"

for f in $FICHIERS; do
  [ -f "$f" ] || { echo "Introuvable : $f — lancer « npm run mac » et « npm run windows »." >&2; exit 1; }
done

$SSH "$VPS" "mkdir -p $DISTANT"

for f in $FICHIERS; do
  nom=$(basename "$f")
  if $SSH "$VPS" "test -e $DISTANT/$nom"; then
    echo "Déjà publié, jamais remplacé : $nom. Changer la version dans package.json." >&2
    exit 1
  fi
done

for f in $FICHIERS; do
  nom=$(basename "$f")
  empreinte=$(shasum -a 256 "$f" | cut -d' ' -f1)
  # ⚠️  macOS fournit `openrsync`, pas rsync : il refuse `--chmod=F644`. Sans
  #     `-a`, rien n'est hérité du poste ; les droits sont posés sur le
  #     serveur, juste avant le renommage.
  #
  # ⚠️  L'envoi est REPRIS, jamais recommencé. Constaté le 11/09/2026 : ssh
  #     coupait la connexion au bout de 4 à 22 Mo (« Result too large »), à
  #     chaque tentative, même avec IPQoS=none. `--partial` garde ce qui est
  #     arrivé sous le nom caché, et chaque tentative ne transmet que la suite.
  tentative=1
  until rsync --partial --bwlimit=5000 -e "$SSH" "$f" "$VPS:$DISTANT/.$nom.envoi"; do
    [ "$tentative" -ge 60 ] && { echo "Envoi de $nom abandonné après $tentative tentatives." >&2; exit 1; }
    tentative=$((tentative + 1))
    echo "  coupure — reprise de $nom (tentative $tentative)" >&2
    sleep 3
  done
  recue=$($SSH "$VPS" "sha256sum $DISTANT/.$nom.envoi" | cut -d' ' -f1)
  if [ "$empreinte" != "$recue" ]; then
    echo "Empreinte différente après l'envoi de $nom : rien n'est publié." >&2
    exit 1
  fi
  $SSH "$VPS" "chmod 644 $DISTANT/.$nom.envoi && mv $DISTANT/.$nom.envoi $DISTANT/$nom"
  echo "  publié et vérifié : $nom"
done

echo "Valeurs à reporter dans launcher/src/config/bureau.ts :"
for f in $FICHIERS; do
  echo "  $(basename "$f")  $(stat -f%z "$f") octets  sha256 $(shasum -a 256 "$f" | cut -d' ' -f1)"
done
