#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Branche la boîte d'envoi de la plateforme — sans exposer le mot de passe
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/set-mail.sh                 → le VPS   (/opt/nodeos)
#   CIBLE=local ./ops/set-mail.sh     → la pile locale
#
#   BOITE=support@node-tech.eu ./ops/set-mail.sh      → autre adresse
#   NOM="NØDE OS" ./ops/set-mail.sh                   → autre nom affiché
#
# ── Pourquoi un script séparé de set-vps-keys.sh ────────────────────────────
#
# `set-vps-keys.sh` refuse toute valeur contenant une espace : c'est presque
# toujours le signe d'un collage incomplet, et ce garde-fou a de la valeur. Or
# `MAIL_FROM` vaut « NØDE OS <support@…> » — espaces compris. Plutôt que
# d'affaiblir le garde-fou, on pose ici le bloc entier d'un coup : six réglages
# qui n'ont rien de secret, et UN mot de passe qui, lui, ne s'affiche jamais.
#
# ── Où passe le mot de passe ────────────────────────────────────────────────
#
# `read -rs` : pas d'écho, pas d'historique. Puis l'ENTRÉE STANDARD de ssh —
# jamais un argument de commande, qu'un `ps` révélerait à tout utilisateur du
# serveur pendant l'exécution. Aucun fichier temporaire ne le contient.
#
# ── Il ÉPROUVE le mot de passe avant d'écrire quoi que ce soit ──────────────
#
# ⚠️  Le 12/10/2026, la boîte a été basculée sur une adresse dont le mot de
#     passe saisi était refusé par l'hébergeur. Le script a tout écrit, recréé
#     le launcher, lu `checks.mail` — qui ne juge que la COHÉRENCE des réglages
#     — et annoncé « OK ». Plus aucun message automatique ne partait : ni code
#     d'inscription, ni mot de passe oublié. Rien ne le disait.
#
#     Désormais le mot de passe est présenté au serveur d'envoi DEPUIS LA
#     CIBLE, pour la boîte demandée, avant toute écriture. Refusé : rien n'est
#     modifié, et la boîte d'avant continue d'expédier. `SANS_ESSAI=1` écrit
#     sans éprouver — pour une cible dont le launcher ne tourne pas encore.
#
# ── Ce qu'il fait ensuite ───────────────────────────────────────────────────
#
#   • sauvegarde le .env avant d'écrire ;
#   • recrée le launcher (`--force-recreate` : sans lui Compose répond
#     « Running » et ne relit pas le .env) ;
#   • interroge /api/health et affiche le verdict `checks.mail`, qui refuse
#     notamment un MAIL_FROM différent de SMTP_USER — le refus que Hostinger
#     n'opposerait qu'au premier envoi réel.

set -euo pipefail

CIBLE="${CIBLE:-vps}"
BOITE="${BOITE:-support@node-tech.eu}"
NOM="${NOM:-NØDE OS}"
HOTE_SMTP="${HOTE_SMTP:-smtp.hostinger.com}"
PORT_SMTP="${PORT_SMTP:-465}"

VPS="${VPS:-root@IP_DU_SERVEUR}"
DISTANT="${DISTANT:-/opt/nodeos}"
# ── Clé SSH ─────────────────────────────────────────────────────────────────
#
# Sans ce défaut, ssh retombait sur l'authentification par mot de passe : le
# script demandait trois fois le mot de passe root du serveur, puis échouait —
# alors qu'une clé dédiée existe et fonctionne. `BatchMode=yes` interdit toute
# question interactive : mieux vaut un échec net et lisible qu'une invite qui
# laisse croire à un problème de mot de passe.
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS="${SSH_OPTS:--i $CLE_VPS -o BatchMode=yes}"

# Port 465 = TLS implicite. 587 = STARTTLS. Se tromper ici ne produit pas une
# erreur claire mais un délai d'attente muet, d'où la déduction automatique.
if [ "$PORT_SMTP" = "465" ]; then SECURE=1; else SECURE=0; fi

echo
echo "  ── Boîte d'envoi de la plateforme ──"
echo
echo "     cible        : $CIBLE"
echo "     boîte        : $BOITE"
echo "     serveur      : $HOTE_SMTP:$PORT_SMTP  (TLS implicite : $SECURE)"
echo "     expéditeur   : $NOM <$BOITE>"

# ── Où interroger la santé après coup ───────────────────────────────────────
#
# SURTOUT PAS le domaine de la boîte : `support@node-tech.eu` est la messagerie,
# `node-os.fr` est la plateforme. Les déduire l'un de l'autre envoyait la
# vérification sur le site vitrine — qui ne sert pas /api/health. Le script
# concluait « bilan de santé injoignable », donc ne disait rien, précisément au
# moment où il devait dire si l'envoi marchait.
#
# On lit donc NODE_OS_PUBLIC_URL sur la CIBLE elle-même. Fait ici, avant la
# saisie : si le serveur est injoignable, autant le savoir avant de taper un mot
# de passe pour rien.
if [ -z "${BASE_SANTE:-}" ]; then
  if [ "$CIBLE" = "local" ]; then
    BASE_SANTE=$(grep -m1 '^NODE_OS_PUBLIC_URL=' "$(cd "$(dirname "$0")/.." && pwd)/.env" 2>/dev/null | cut -d= -f2- || true)
    BASE_SANTE="${BASE_SANTE:-http://localhost:8899}"
  else
    # `-n` : ssh lit son entrée standard et la CONSOMME. Sans lui, cet appel
    # avale l'entrée destinée au `read -rs` qui suit, et le script conclut
    # « aucun mot de passe saisi » alors que la personne vient de le taper.
    BASE_SANTE=$(ssh -n $SSH_OPTS "$VPS" "grep -m1 '^NODE_OS_PUBLIC_URL=' $DISTANT/.env | cut -d= -f2-" 2>/dev/null || true)
  fi
fi
if [ -z "$BASE_SANTE" ]; then
  echo
  echo "  ✘ NODE_OS_PUBLIC_URL est absent de la cible, ou la cible est"
  echo "    injoignable : impossible de savoir où vérifier le résultat."
  echo "    Rien n'a été modifié."
  exit 1
fi
echo "     plateforme   : $BASE_SANTE"
echo
echo "  ⚠️  Le mot de passe demandé est celui de la BOÎTE e-mail,"
echo "      PAS celui du compte Hostinger (hPanel). Ce sont deux mots de"
echo "      passe distincts, et se tromper donne « 535 Authentication failed »"
echo "      sans que le message le dise."
echo
printf "  Mot de passe de %s\n    → " "$BOITE"
read -rs MOTDEPASSE || true
echo

if [ -z "$MOTDEPASSE" ]; then
  echo
  echo "  Aucun mot de passe saisi — rien n'a été modifié."
  exit 0
fi

case "$MOTDEPASSE" in
  *[[:space:]]*)
    echo "  ✘ Le mot de passe contient une espace ou un saut de ligne."
    echo "    C'est presque toujours un collage incomplet — rien n'a été écrit."
    exit 1
    ;;
esac

# Les six réglages non secrets voyagent dans le script ; seul le mot de passe
# passe par l'entrée standard.
REGLAGES="MAIL_TRANSPORT=smtp
MAIL_FROM=$NOM <$BOITE>
SMTP_HOST=$HOTE_SMTP
SMTP_PORT=$PORT_SMTP
SMTP_SECURE=$SECURE
SMTP_USER=$BOITE"

# ── Programme exécuté sur la cible ──────────────────────────────────────────
#
# $1 = dossier du projet, $2 = fichier compose. Le mot de passe arrive sur stdin.
SCRIPT='
set -euo pipefail
cd "$1"
COMPOSE="$2"

MOTDEPASSE=$(cat)

# ── On EPROUVE le mot de passe AVANT d ecrire ───────────────────────────
#
# ATTENTION : le bilan de sante ne juge que la coherence des reglages. Seule
# une authentification reelle dit si le serveur d envoi accepte CE mot de passe
# pour CETTE boite. Elle part de la cible (le launcher y a node, et c est de
# cette machine que partiront les messages), avant toute ecriture : un refus ne
# laisse aucune trace, et la boite d avant continue d expedier.
#
# Le programme voyage en argument (il n a rien de secret) ; le mot de passe
# reste sur l entree standard, jamais dans la liste des processus.
valeur() { printf "%s\n" "$REGLAGES" | sed -n "s/^$1=//p" | head -1; }
if [ "${3:-0}" != "1" ]; then
  SONDE=$(mktemp)
  cat > "$SONDE" <<"JSEOF"
import net from "node:net";
import tls from "node:tls";
const hote = process.env.SONDE_HOTE;
const port = Number(process.env.SONDE_PORT);
const implicite = process.env.SONDE_TLS === "1";
const boite = process.env.SONDE_BOITE;
let secret = "";
for await (const morceau of process.stdin) secret += morceau;
const finir = (mot, detail) => { console.log(mot + " " + detail); process.exit(0); };
const garde = setTimeout(() => finir("INJOIGNABLE", "aucune réponse en 15 s"), 15000);
let prise = implicite ? tls.connect({ host: hote, port, servername: hote }) : net.connect({ host: hote, port });
let etape = "accueil";
let tampon = "";
const dire = (ligne) => prise.write(ligne + "\r\n");
const authentifier = () => { etape = "auth"; dire("AUTH PLAIN " + Buffer.from("\0" + boite + "\0" + secret).toString("base64")); };
const ecouter = () => {
  prise.on("error", (e) => finir("INJOIGNABLE", String(e.code ?? e.message)));
  prise.on("data", (d) => {
    tampon += d.toString();
    const lignes = tampon.split("\r\n").filter(Boolean);
    const derniere = lignes.at(-1) ?? "";
    if (!/^\d{3} /.test(derniere)) return;
    const reponse = tampon;
    tampon = "";
    const code = derniere.slice(0, 3);
    if (etape === "accueil") { etape = implicite ? "salut" : "salut-en-clair"; dire("EHLO node-os"); }
    else if (etape === "salut-en-clair") {
      // Un relais local (Mailpit) ne chiffre pas : on continue en clair, comme
      // le fait la bibliothèque du launcher.
      if (!/STARTTLS/i.test(reponse)) return authentifier();
      etape = "chiffrement"; dire("STARTTLS");
    }
    else if (etape === "chiffrement") {
      if (code !== "220") return finir("INJOIGNABLE", "STARTTLS refusé : " + derniere);
      prise.removeAllListeners("data");
      prise.removeAllListeners("error");
      prise = tls.connect({ socket: prise, servername: hote }, () => { etape = "salut"; dire("EHLO node-os"); });
      ecouter();
    }
    else if (etape === "salut") authentifier();
    else if (etape === "auth") {
      clearTimeout(garde);
      try { dire("QUIT"); } catch {}
      finir(code === "235" ? "ACCEPTE" : "REFUS", derniere);
    }
  });
};
ecouter();
JSEOF
  VERDICT=$(printf "%s" "$MOTDEPASSE" | docker compose -f "$COMPOSE" exec -T \
      -e SONDE_HOTE="$(valeur SMTP_HOST)" -e SONDE_PORT="$(valeur SMTP_PORT)" \
      -e SONDE_TLS="$(valeur SMTP_SECURE)" -e SONDE_BOITE="$(valeur SMTP_USER)" \
      launcher node --input-type=module -e "$(cat "$SONDE")" 2>&1 || true)
  rm -f "$SONDE"
  case "$VERDICT" in
    ACCEPTE*)
      echo "  ✓ le serveur d envoi accepte ce mot de passe pour $(valeur SMTP_USER)"
      ;;
    REFUS*)
      echo "  ✘ REFUSÉ par le serveur d envoi pour $(valeur SMTP_USER) :"
      echo "      ${VERDICT#REFUS }"
      echo "    Rien n a été modifié : la boîte d avant continue d expédier."
      echo "    Le mot de passe attendu est celui de CETTE boîte — pas celui d une"
      echo "    autre boîte, ni celui du compte Hostinger."
      exit 1
      ;;
    *)
      echo "  ✘ Impossible d éprouver le mot de passe depuis la cible :"
      printf "%s\n" "$VERDICT" | tail -3 | sed "s/^/      /"
      echo "    Rien n a été modifié. Si le launcher ne tourne pas encore,"
      echo "    relancez avec SANS_ESSAI=1 pour écrire sans éprouver."
      exit 1
      ;;
  esac
fi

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

reglages = {}
for ligne in os.environ["REGLAGES"].splitlines():
    if "=" in ligne:
        cle, _, val = ligne.partition("=")
        reglages[cle.strip()] = val
reglages["SMTP_PASSWORD"] = sys.stdin.read().strip()

p = pathlib.Path(".env")
sorties, vues = [], set()
# Réécriture ligne à ligne : une réécriture globale perdrait les commentaires,
# qui portent ici les avertissements.
for ligne in p.read_text().splitlines():
    nom = None
    if "=" in ligne and not ligne.lstrip().startswith("#"):
        nom = ligne.split("=", 1)[0].strip()
    if nom and nom in reglages:
        sorties.append(nom + "=" + reglages[nom])
        vues.add(nom)
    else:
        sorties.append(ligne)

manquants = [n for n in reglages if n not in vues]
if manquants:
    sorties.append("")
    sorties.append("# Boîte d envoi de la plateforme (posée par ops/set-mail.sh)")
    for nom in manquants:
        sorties.append(nom + "=" + reglages[nom])

p.write_text("\n".join(sorties) + "\n")
os.chmod(".env", 0o600)
print("  ✓ " + str(len(reglages)) + " réglages écrits dans .env")
PYEOF

printf "%s" "$MOTDEPASSE" | REGLAGES="$REGLAGES" python3 "$PROG"

echo "  Recréation du launcher…"
# ── On capture la sortie, on juge le code, puis on filtre ────────────────────
#
# Filtrer DANS un tube masquait l échec : `grep` ne trouvait rien à afficher, et
# `|| true` — indispensable sous `pipefail` — réinitialisait `PIPESTATUS`. Le
# script annonçait donc la réussite d une recréation qui n avait pas eu lieu, et
# la personne repartait en croyant sa messagerie configurée.
if SORTIE=$(docker compose -f "$COMPOSE" up -d --force-recreate launcher 2>&1); then
  printf "%s\n" "$SORTIE" | grep -E "Started|Recreated" | sed "s/^/     /" || true
else
  echo "     ✘ docker compose a échoué. Le .env EST écrit, mais le launcher"
  echo "       tourne encore avec l ancienne configuration :"
  printf "%s\n" "$SORTIE" | tail -5 | sed "s/^/       /"
  exit 1
fi
'

if [ "$CIBLE" = "local" ]; then
  echo "  Écriture locale…"
  printf '%s' "$MOTDEPASSE" | REGLAGES="$REGLAGES" bash -c "$SCRIPT" _ "$(cd "$(dirname "$0")/.." && pwd)" docker-compose.yml "${SANS_ESSAI:-0}"
else
  # Accolades OBLIGATOIRES : le bash 3.2 de macOS agrège les octets de « … »
  # au nom de la variable et rend « VPS…: unbound variable » sous `set -u`.
  echo "  Écriture sur ${VPS}…"
  # Script transmis ENCODÉ : `bash -s` lirait son programme sur stdin, or stdin
  # porte le mot de passe. Le script n'a rien de secret ; le mot de passe, lui,
  # ne quitte jamais l'entrée standard.
  B64=$(printf '%s' "$SCRIPT" | base64 | tr -d '\n')
  printf '%s' "$MOTDEPASSE" | REGLAGES="$REGLAGES" ssh $SSH_OPTS "$VPS" \
    "REGLAGES='$REGLAGES' bash -c \"f=\\\$(mktemp); printf %s '$B64' | base64 -d > \\\$f; bash \\\$f '$DISTANT' docker-compose.prod.yml '${SANS_ESSAI:-0}'; r=\\\$?; rm -f \\\$f; exit \\\$r\""
fi

unset MOTDEPASSE

# ── Vérification ────────────────────────────────────────────────────────────
echo
echo "  Vérification (${BASE_SANTE}/api/health)…"
sleep 12
if ! curl -sf "$BASE_SANTE/api/health" 2>/dev/null \
    | python3 -c 'import sys,json; m=json.load(sys.stdin)["checks"].get("mail",{}); print("     mail :", "OK " if m.get("ok") else "PROBLÈME ", m.get("detail",""))' 2>/dev/null; then
  echo "     (bilan de santé injoignable depuis ici — vérifiez à la main)"
fi

echo
echo "  Essai d'envoi réel, connecté en super-administrateur :"
echo "     GET  $BASE_SANTE/api/admin/mail-test    connexion + authentification"
echo "     POST $BASE_SANTE/api/admin/mail-test    envoie un essai à votre adresse"
echo
