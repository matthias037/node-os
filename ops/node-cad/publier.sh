#!/bin/sh
# Publie NØDE CAD sur node-os.fr : la version web sous /cad/app/, et les
# installateurs sous /cad/telechargements/ (réservés aux comptes NØDE CAD).
#
# Usage : ops/node-cad/publier.sh <dépôt node-cad> [installateur…]
#   ops/node-cad/publier.sh ~/node-cad ~/node-cad/dist/release/NODE-CAD-0.21.0-rc.2-mac-universal.dmg
#
# Le dépôt node-cad doit contenir la version web construite (`dist/web`, par
# `trunk build --release` dans `apps/solidcraft-web`).
#
# ⚠️  Les mêmes règles que `desktop/scripts/publier.sh`, pour les mêmes
#     raisons (envois coupés constatés le 11/09/2026) :
#     • un installateur publié n'est JAMAIS remplacé : nouvelle version, nouveau nom ;
#     • un fichier n'apparaît sous son nom qu'entier, empreinte vérifiée SUR LE SERVEUR.
#
# ⚠️  La version web, elle, se remplace d'un bloc : elle est envoyée dans un
#     dossier caché (que Caddy ne sert pas, `hide .*`), puis échangée avec
#     l'ancienne par deux renommages. Un visiteur ne voit jamais un mélange.
#
# ⚠️  Le premier envoi demande que Caddy monte `./cad` (docker-compose*.yml) :
#     `docker compose up -d caddy` sur le serveur, une seule fois, à annoncer
#     comme toute intervention (CLAUDE.md, « Une seule construction à la fois »).
set -eu

DEPOT="${1:?Usage : publier.sh <dépôt node-cad> [installateur…]}"
shift
VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE="${CLE_SSH:-$HOME/.ssh/cle_serveur}"
RACINE="/opt/nodeos/cad"
SSH="ssh -i $CLE -o BatchMode=yes -o IPQoS=none -o ServerAliveInterval=15"
WEB="$DEPOT/dist/web"

[ -f "$WEB/index.html" ] || { echo "Version web introuvable : $WEB/index.html — lancer « trunk build --release »." >&2; exit 1; }
for f in "$@"; do
  [ -f "$f" ] || { echo "Installateur introuvable : $f" >&2; exit 1; }
done

$SSH "$VPS" "mkdir -p $RACINE/telechargements"

# ── Les installateurs ───────────────────────────────────────────────────────
for f in "$@"; do
  nom=$(basename "$f")
  if $SSH "$VPS" "test -e $RACINE/telechargements/$nom"; then
    echo "Déjà publié, jamais remplacé : $nom. Changer la version de NØDE CAD." >&2
    exit 1
  fi
done
for f in "$@"; do
  nom=$(basename "$f")
  empreinte=$(shasum -a 256 "$f" | cut -d' ' -f1)
  tentative=1
  until rsync --partial --bwlimit=5000 -e "$SSH" "$f" "$VPS:$RACINE/telechargements/.$nom.envoi"; do
    [ "$tentative" -ge 60 ] && { echo "Envoi de $nom abandonné après $tentative tentatives." >&2; exit 1; }
    tentative=$((tentative + 1))
    echo "  coupure — reprise de $nom (tentative $tentative)" >&2
    sleep 3
  done
  recue=$($SSH "$VPS" "sha256sum $RACINE/telechargements/.$nom.envoi" | cut -d' ' -f1)
  if [ "$empreinte" != "$recue" ]; then
    echo "Empreinte différente après l'envoi de $nom : rien n'est publié." >&2
    exit 1
  fi
  $SSH "$VPS" "chmod 644 $RACINE/telechargements/.$nom.envoi && mv $RACINE/telechargements/.$nom.envoi $RACINE/telechargements/$nom"
  echo "  publié et vérifié : $nom"
done

# ── La version web ──────────────────────────────────────────────────────────
envoi="$RACINE/.app.envoi"
$SSH "$VPS" "rm -rf $envoi && mkdir -p $envoi"
tentative=1
until rsync -r --partial -e "$SSH" "$WEB/" "$VPS:$envoi/"; do
  [ "$tentative" -ge 20 ] && { echo "Envoi de la version web abandonné." >&2; exit 1; }
  tentative=$((tentative + 1))
  sleep 3
done
$SSH "$VPS" "test -f $envoi/index.html && chmod -R a+rX $envoi && rm -rf $RACINE/.app.ancienne && { [ ! -e $RACINE/app ] || mv $RACINE/app $RACINE/.app.ancienne; } && mv $envoi $RACINE/app && rm -rf $RACINE/.app.ancienne"
echo "  version web publiée : https://node-os.fr/cad/app/"

if [ $# -gt 0 ]; then
  echo "Valeurs à reporter dans launcher/src/config/node-cad.ts :"
  for f in "$@"; do
    echo "  $(basename "$f")  $(stat -f%z "$f") octets  sha256 $(shasum -a 256 "$f" | cut -d' ' -f1)"
  done
fi
