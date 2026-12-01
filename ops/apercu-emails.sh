#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Envoie un spécimen de chaque e-mail de la plateforme, à la boîte NØDE
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/apercu-emails.sh
#
# Trois messages partent vers l'adresse configurée ci-dessous, avec des liens
# factices : invitation, réinitialisation de mot de passe, code de vérification.
#
# ── Pourquoi ce lanceur, et pas set-mail.sh ─────────────────────────────────
#
# `set-mail.sh` ÉCRIT la configuration dans le `.env` : la pile locale se met
# alors à expédier de vrais e-mails, et la moindre invitation créée pendant un
# essai atteindrait un vrai destinataire. Pour un simple aperçu, c'est une
# conséquence disproportionnée.
#
# Ici, le mot de passe ne vit que dans l'environnement de CE processus. Rien
# n'est écrit, rien n'est modifié, et la pile locale continue de capturer ses
# messages dans mailpit.
#
# ── Où passe le mot de passe ────────────────────────────────────────────────
#
# `read -rs` : pas d'écho, pas d'historique. Il est ensuite passé au script Node
# par une VARIABLE D'ENVIRONNEMENT, jamais en argument de commande — un argument
# est visible dans `ps` de tout utilisateur de la machine.

set -euo pipefail

BOITE="${BOITE:-support@node-tech.eu}"
NOM="${NOM:-NØDE OS}"
HOTE_SMTP="${HOTE_SMTP:-smtp.hostinger.com}"
PORT_SMTP="${PORT_SMTP:-465}"

RACINE="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$PORT_SMTP" = "465" ]; then SECURE=1; else SECURE=0; fi

echo
echo "  ── Aperçu des e-mails de la plateforme ──"
echo
echo "     expéditeur   : $NOM <$BOITE>"
echo "     destinataire : $BOITE   (la boîte s'écrit à elle-même)"
echo "     serveur      : $HOTE_SMTP:$PORT_SMTP"
echo
echo "     Trois messages vont partir. Leurs liens sont factices :"
echo "     aucun compte ne sera créé, aucun mot de passe changé."
echo
echo "  ⚠️  Mot de passe de la BOÎTE e-mail, pas du compte Hostinger."
echo
printf "  Mot de passe de %s\n    → " "$BOITE"
read -rs MOTDEPASSE || true
echo

if [ -z "$MOTDEPASSE" ]; then
  echo
  echo "  Aucun mot de passe saisi — rien n'a été envoyé."
  exit 0
fi

cd "$RACINE/launcher"

# `--conditions=react-server` : les modules d'e-mail importent `server-only`,
# que seul Next alias. Cf. scripts/apercu-emails.mts.
MAIL_TRANSPORT=smtp \
MAIL_FROM="$NOM <$BOITE>" \
SMTP_HOST="$HOTE_SMTP" \
SMTP_PORT="$PORT_SMTP" \
SMTP_SECURE="$SECURE" \
SMTP_USER="$BOITE" \
SMTP_PASSWORD="$MOTDEPASSE" \
  npx tsx --tsconfig scripts/tsconfig.json --conditions=react-server \
    scripts/apercu-emails.mts

unset MOTDEPASSE
echo
