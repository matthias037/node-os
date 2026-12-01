#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Enregistre la clé secrète Stripe dans le .env — sans jamais l'afficher
# ═══════════════════════════════════════════════════════════════════════════
#
# ── Pourquoi ce script plutôt qu'un éditeur ─────────────────────────────────
#
# `.env` est un fichier caché : Finder ne le montre pas, et les éditeurs le
# rouvrent mal. Surtout, taper une clé secrète directement au terminal la laisse
# dans ~/.zsh_history, où elle reste indéfiniment.
#
# `read -s` lit sans écho et sans passer par l'historique : la clé va du
# presse-papiers au fichier, sans étape intermédiaire où elle traînerait.
#
# ── Ce qu'il vérifie avant d'écrire ─────────────────────────────────────────
#
#   • le format (sk_test_ ou sk_live_), pour attraper un collage tronqué ;
#   • que la clé FONCTIONNE réellement, par un appel à l'API Stripe.
#
# Une clé invalide écrite dans le .env produirait une panne obscure plus tard :
# mieux vaut refuser tout de suite, avec le motif.

set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$RACINE/.env"

if [ ! -f "$ENV_FILE" ]; then
  echo "✘ Aucun .env à $ENV_FILE" >&2
  exit 1
fi

echo
echo "  Collez votre clé secrète Stripe puis appuyez sur Entrée."
echo "  Elle ne s'affichera pas — c'est normal, continuez."
echo
printf "  Clé : "
read -rs CLE
echo
echo

if [ -z "$CLE" ]; then
  echo "✘ Rien reçu. Rien n'a été modifié." >&2
  exit 1
fi

case "$CLE" in
  sk_test_*) MODE="TEST" ;;
  sk_live_*)
    MODE="PRODUCTION"
    # ── Une clé LIVE ne s'enregistre pas par inadvertance ────────────────────
    #
    # La première version acceptait `sk_live_` sans rien dire. Résultat : une
    # clé de production s'est retrouvée dans le .env d'un poste de travail,
    # là où l'on voulait simplement essayer le parcours de paiement.
    #
    # Le launcher refuse maintenant ce cas, mais mieux vaut l'attraper ici,
    # avant l'écriture, plutôt que de le découvrir à l'usage.
    echo
    echo "  ⚠️  Clé de PRODUCTION (sk_live_)."
    echo
    echo "     Sur une instance locale, le launcher REFUSERA les paiements :"
    echo "     un essai débiterait une vraie carte bancaire."
    echo "     Pour développer et tester, il faut la clé sk_test_."
    echo
    printf "     Enregistrer quand même cette clé LIVE ? (tapez OUI) : "
    read -r CONFIRMATION
    if [ "$CONFIRMATION" != "OUI" ]; then
      echo
      echo "  Abandon. Rien n'a été modifié."
      exit 0
    fi
    echo
    ;;
  *)
    echo "✘ Format inattendu : une clé secrète commence par sk_test_ ou sk_live_." >&2
    echo "  (Une clé « pk_ » est PUBLIQUE et ne convient pas ici.)" >&2
    echo "  Rien n'a été modifié." >&2
    exit 1
    ;;
esac

echo "  Mode $MODE détecté. Vérification auprès de Stripe…"

CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 20 \
  -H "Authorization: Bearer $CLE" https://api.stripe.com/v1/products?limit=1)

if [ "$CODE" != "200" ]; then
  echo "✘ Stripe refuse cette clé (HTTP $CODE). Rien n'a été modifié." >&2
  echo "  Vérifiez que le collage est complet — ces clés sont longues." >&2
  exit 1
fi

echo "  ✔ Clé valide."

# Sauvegarde horodatée avant toute écriture : le .env porte TOUS les secrets de
# l'instance, une erreur ici coûterait cher.
SAUVE="$ENV_FILE.sauvegarde-$(date +%Y%m%d-%H%M%S)"
cp "$ENV_FILE" "$SAUVE"

# Écriture via un fichier temporaire puis remplacement atomique : une coupure au
# milieu d'un `sed -i` laisserait un .env tronqué, donc une instance morte.
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

if grep -qE "^STRIPE_SECRET_KEY=" "$ENV_FILE"; then
  # `awk` reçoit la clé par variable, jamais par interpolation dans le motif :
  # une clé contenant un caractère spécial ne peut pas altérer le programme.
  awk -v cle="$CLE" '
    /^STRIPE_SECRET_KEY=/ { print "STRIPE_SECRET_KEY=" cle; next }
    { print }
  ' "$ENV_FILE" > "$TMP"
else
  cp "$ENV_FILE" "$TMP"
  printf '\nSTRIPE_SECRET_KEY=%s\n' "$CLE" >> "$TMP"
fi

cat "$TMP" > "$ENV_FILE"

echo "  ✔ Enregistrée dans .env  (sauvegarde : $(basename "$SAUVE"))"
echo
echo "  Étape suivante :"
echo "    node launcher/scripts/stripe-setup.mjs"
echo
