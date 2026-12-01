#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Branche NØDE OS à la plateforme agréée (SUPER PDP) — sans exposer le secret
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/set-superpdp.sh                 → le VPS   (/opt/nodeos)
#   CIBLE=local ./ops/set-superpdp.sh     → la pile locale
#
# ── Ce que sont ces identifiants ────────────────────────────────────────────
#
# Ceux de l'APPLICATION OAuth de NØDE OS chez SUPER PDP (menu « Applications »
# de leur interface) : un `client_id` et un `client_secret`. Ce ne sont PAS ceux
# d'un client : chaque entreprise relie ensuite son propre compte depuis
# Paramètres → Facturation électronique, et c'est ce consentement qui donne à
# NØDE OS le droit d'agir pour elle.
#
# C'est la CLÉ qui décide de l'environnement : une application créée avec
# l'interrupteur « Bac à sable » allumé ne parle qu'au bac à sable, et
# inversement. Le script le vérifie et l'affiche AVANT d'écrire quoi que ce
# soit — poser par mégarde une clé de production sur une recette ferait partir
# de vraies factures.
#
# ── Où passe le secret ──────────────────────────────────────────────────────
#
# `read -rs` : pas d'écho, pas d'historique. Pour la vérification, il voyage
# dans un fichier de configuration que curl lit sur son ENTRÉE STANDARD ; pour
# l'écriture, dans l'entrée standard de ssh. Jamais un argument de commande,
# qu'un `ps` révélerait. Aucun fichier temporaire ne le contient.

set -euo pipefail

CIBLE="${CIBLE:-vps}"
API="${SUPERPDP_API:-https://api.superpdp.tech}"

VPS="${VPS:-root@IP_DU_SERVEUR}"
DISTANT="${DISTANT:-/opt/nodeos}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS="${SSH_OPTS:--i $CLE_VPS -o BatchMode=yes}"

echo
echo "  ── Plateforme agréée de facturation électronique (SUPER PDP) ──"
echo
echo "     cible : $CIBLE"
echo
echo "  Les identifiants sont ceux de l'application créée dans SUPER PDP,"
echo "  menu « Applications ». Type « Confidentielle », et dans ses URL de"
echo "  redirection :"
echo "      https://node-os.fr/api/facturation-electronique/retour"
echo

printf "  client_id de l'application\n    → "
read -r IDENTIFIANT || true
IDENTIFIANT="$(printf '%s' "$IDENTIFIANT" | tr -d '[:space:]')"
if [ -z "$IDENTIFIANT" ]; then
  echo
  echo "  Rien de saisi — rien n'a été modifié."
  exit 0
fi

printf "  client_secret de l'application (la saisie ne s'affiche pas)\n    → "
read -rs SECRET || true
echo
# Les espaces et retours de ligne d'un collage incomplet donnent un 401 que
# rien n'explique : on les retire ici.
SECRET="$(printf '%s' "$SECRET" | tr -d '[:space:]')"
if [ -z "$SECRET" ]; then
  echo
  echo "  Aucun secret saisi — rien n'a été modifié."
  exit 0
fi

case "$IDENTIFIANT$SECRET" in
  *\"*|*\\*|*\'*)
    echo "  ✘ Un identifiant contient un guillemet ou une barre oblique inverse :"
    echo "    c'est presque toujours un collage qui a emporté autre chose."
    echo "    Rien n'a été écrit."
    exit 1
    ;;
esac

# ── Vérification AVANT d'écrire ─────────────────────────────────────────────
#
# Un secret faux ne se verrait sinon qu'au premier « Relier » d'un client, par
# un échec sans explication au retour de SUPER PDP. On demande donc ici un jeton
# au nom de l'application elle-même, et on lit dans quel environnement il vit.
echo
echo "  Vérification auprès de SUPER PDP…"
REPONSE=$(printf 'url = "%s/oauth2/token"\nuser = "%s:%s"\ndata = "grant_type=client_credentials"\n' \
  "$API" "$IDENTIFIANT" "$SECRET" | curl -sS -m 25 -w '\n%{http_code}' -K - 2>/dev/null || printf '\n000')
CODE="$(printf '%s' "$REPONSE" | tail -n 1)"
CORPS="$(printf '%s' "$REPONSE" | sed '$d')"

if [ "$CODE" != "200" ]; then
  # Certains serveurs OAuth n'acceptent les identifiants que dans le corps.
  REPONSE=$(printf 'url = "%s/oauth2/token"\ndata = "grant_type=client_credentials"\ndata-urlencode = "client_id=%s"\ndata-urlencode = "client_secret=%s"\n' \
    "$API" "$IDENTIFIANT" "$SECRET" | curl -sS -m 25 -w '\n%{http_code}' -K - 2>/dev/null || printf '\n000')
  CODE="$(printf '%s' "$REPONSE" | tail -n 1)"
  CORPS="$(printf '%s' "$REPONSE" | sed '$d')"
fi

ENVIRONNEMENT=""
case "$CODE" in
  200)
    JETON="$(printf '%s' "$CORPS" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("access_token",""))' 2>/dev/null || true)"
    if [ -n "$JETON" ]; then
      FICHE=$(printf 'url = "%s/v1.beta/companies/me"\nheader = "Authorization: Bearer %s"\n' "$API" "$JETON" \
        | curl -sS -m 25 -K - 2>/dev/null || true)
      ENVIRONNEMENT="$(printf '%s' "$FICHE" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("env",""))' 2>/dev/null || true)"
      SOCIETE="$(printf '%s' "$FICHE" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("formal_name") or d.get("trade_name") or "")' 2>/dev/null || true)"
    fi
    unset JETON FICHE
    echo "     ✓ identifiants acceptés"
    [ -n "${SOCIETE:-}" ] && echo "       application créée sous : $SOCIETE"
    case "$ENVIRONNEMENT" in
      sandbox)    echo "       environnement : BAC À SABLE — aucune facture réelle ne partira" ;;
      production) echo "       environnement : PRODUCTION — les factures envoyées seront RÉELLES" ;;
      *)          echo "       environnement : non lu (la plateforme n'a pas répondu à la fiche)" ;;
    esac
    ;;
  401|403)
    echo "     ✘ SUPER PDP refuse ces identifiants (HTTP $CODE)."
    echo "       Vérifiez le client_id, et que le secret est bien celui de CETTE"
    echo "       application (il n'est affiché qu'une fois, à sa création)."
    echo "       Rien n'a été écrit."
    unset SECRET
    exit 1
    ;;
  400)
    # `invalid_client` = mauvais identifiants ; autre chose = ce type de jeton
    # n'est pas ouvert à l'application, ce qui ne dit rien des identifiants.
    if printf '%s' "$CORPS" | grep -q "invalid_client"; then
      echo "     ✘ SUPER PDP ne reconnaît pas cette application (invalid_client)."
      echo "       Rien n'a été écrit."
      unset SECRET
      exit 1
    fi
    echo "     (la plateforme n'a pas voulu vérifier — HTTP 400 ; on continue,"
    echo "      la première connexion d'une entreprise dira si le secret est bon)"
    ;;
  *)
    echo "     (SUPER PDP injoignable depuis ce poste — HTTP $CODE ; on continue,"
    echo "      la première connexion d'une entreprise dira si le secret est bon)"
    ;;
esac

if [ "$ENVIRONNEMENT" = "production" ]; then
  echo
  printf "  Cette clé est une clé de PRODUCTION. Tapez « production » pour confirmer\n    → "
  read -r CONFIRMATION || true
  if [ "$CONFIRMATION" != "production" ]; then
    echo "  Non confirmé — rien n'a été modifié."
    unset SECRET
    exit 0
  fi
fi

# ── À qui la fonction est-elle ouverte ? ────────────────────────────────────
#
# Tant que la clé est celle du bac à sable, un client qui découvrirait le bouton
# « Relier » tomberait sur des entreprises fictives. On réserve donc la fonction
# aux espaces d'essai, et l'on vide cette liste le jour de la clé de production.
# `ESPACES=… ./ops/set-superpdp.sh` évite la question ; `ESPACES=tous` l'ouvre.
if [ -z "${ESPACES+x}" ]; then
  echo
  echo "  À quels espaces ouvrir la fonction ?"
  echo "  Identifiants d'entreprise séparés par des virgules. Vide = TOUS les"
  echo "  espaces dont le forfait inclut la gestion. Un espace Freemium n'y a"
  echo "  jamais accès, listé ou non."
  echo
  echo "  Les espaces dont le forfait inclut la gestion :"
  # Lecture seule. `-n` : sans lui, ssh avale l'entrée destinée au `read` qui suit.
  LISTER="docker exec ${PG_CONTAINER:-node-os-postgres} psql -U ${PG_SUPERUSER:-nodeos_bootstrap} -d ${PG_DATABASE:-nodeos} -tA -F '  ' -c \"SELECT id, plan, name FROM tenants WHERE plan <> 'freemium' ORDER BY name\""
  if [ "$CIBLE" = "local" ]; then
    LISTE="$(bash -c "$LISTER" </dev/null 2>/dev/null || true)"
  else
    LISTE="$(ssh -n $SSH_OPTS "$VPS" "$LISTER" 2>/dev/null || true)"
  fi
  if [ -n "$LISTE" ]; then
    printf '%s\n' "$LISTE" | sed 's/^/     /'
  else
    echo "     (liste illisible depuis ici — les identifiants sont dans la table tenants)"
  fi
  echo
  if [ "$ENVIRONNEMENT" != "production" ]; then
    echo "  ⚠️  Clé de bac à sable : ne laissez pas vide, réservez aux espaces d'essai."
  fi
  printf "    → "
  read -r ESPACES || true
fi
ESPACES="$(printf '%s' "${ESPACES:-}" | tr -d '[:space:]' | tr 'A-Z' 'a-z')"
[ "$ESPACES" = "tous" ] && ESPACES=""
if [ -n "$ESPACES" ] && ! printf '%s' "$ESPACES" | grep -Eq '^[0-9a-f-]{36}(,[0-9a-f-]{36})*$'; then
  echo "  ✘ Un identifiant d'entreprise a la forme ab19c3f1-3a3f-4ee0-9937-65e94e318772."
  echo "    Rien n'a été écrit."
  unset SECRET
  exit 1
fi
if [ -z "$ESPACES" ]; then
  echo "     ouverte à : tous les espaces dont le forfait inclut la gestion"
else
  echo "     ouverte à : $ESPACES"
fi

# ── Quel espace est celui de l'entreprise qui détient l'application ? ──────
#
# L'assistant d'autorisation de SUPER PDP cherche l'entreprise par son SIREN, et
# sa recherche ne voit pas une entreprise en diffusion restreinte à l'INSEE
# (relevé le 18/09/2026 sur celle de l'exploitant). Pour l'entreprise qui DÉTIENT
# l'application, NØDE OS sait se relier par l'accès propre de l'application.
#
# ⚠️  Cet accès ouvre VOTRE entreprise : ne désignez que VOTRE espace, jamais
#     celui d'un client. `PROPRIETAIRE=… ./ops/set-superpdp.sh` évite la question.
if [ -z "${PROPRIETAIRE+x}" ]; then
  echo
  # ⚠️  Pas d'apostrophe dans un `${VAR:-défaut}` entre guillemets : le bash 3.2
  #     de macOS la lit comme un guillemet OUVRANT, et tout le reste du fichier
  #     devient une chaîne — l'erreur de syntaxe sort deux cents lignes plus bas.
  LIBELLE_SOCIETE="${SOCIETE:-}"
  if [ -z "$LIBELLE_SOCIETE" ]; then LIBELLE_SOCIETE="qui détient l'application"; fi
  echo "  Quel espace est celui de l'entreprise « $LIBELLE_SOCIETE » ?"
  echo "  Il pourra se relier directement, sans l'écran d'autorisation de SUPER PDP."
  echo "  UN identifiant (le vôtre), ou vide pour personne."
  printf "    → "
  read -r PROPRIETAIRE || true
fi
PROPRIETAIRE="$(printf '%s' "${PROPRIETAIRE:-}" | tr -d '[:space:]' | tr 'A-Z' 'a-z')"
if [ -n "$PROPRIETAIRE" ] && ! printf '%s' "$PROPRIETAIRE" | grep -Eq '^[0-9a-f-]{36}$'; then
  echo "  ✘ UN identifiant d'entreprise, de la forme ab19c3f1-3a3f-4ee0-9937-65e94e318772."
  echo "    Rien n'a été écrit."
  unset SECRET
  exit 1
fi
echo "     espace propriétaire : ${PROPRIETAIRE:-aucun}"

REGLAGES="SUPERPDP_CLIENT_ID=$IDENTIFIANT
SUPERPDP_ESPACES=$ESPACES
SUPERPDP_ESPACE_PROPRIETAIRE=$PROPRIETAIRE"

# ── Programme exécuté sur la cible ──────────────────────────────────────────
#
# $1 = dossier du projet, $2 = fichier compose. Le secret arrive sur stdin.
# ATTENTION : aucune apostrophe dans ce bloc, il est lui-même entre apostrophes.
SCRIPT='
set -euo pipefail
cd "$1"
COMPOSE="$2"

SECRET=$(cat)

# Chaque copie du .env porte TOUS les secrets de production : on en garde deux,
# jamais plus, et jamais lisibles par un autre compte du serveur.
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
reglages["SUPERPDP_CLIENT_SECRET"] = sys.stdin.read().strip()

p = pathlib.Path(".env")
sorties, vues = [], set()
# Réécriture ligne à ligne : une réécriture globale perdrait les commentaires.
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
    sorties.append("# Plateforme agréée de facturation électronique (posé par ops/set-superpdp.sh)")
    for nom in manquants:
        sorties.append(nom + "=" + reglages[nom])

p.write_text("\n".join(sorties) + "\n")
os.chmod(".env", 0o600)
print("  ✓ " + str(len(reglages)) + " réglages écrits dans .env")
PYEOF

printf "%s" "$SECRET" | REGLAGES="$REGLAGES" python3 "$PROG"
unset SECRET

echo "  Recréation du launcher…"
# On capture la sortie, on juge le code, PUIS on filtre : filtrer dans un tube
# masquait un échec de Compose derrière un « tout va bien ».
if SORTIE=$(docker compose -f "$COMPOSE" up -d --force-recreate launcher 2>&1); then
  printf "%s\n" "$SORTIE" | grep -E "Started|Recreated" | sed "s/^/     /" || true
else
  echo "     ✘ docker compose a échoué. Le .env EST écrit, mais le launcher"
  echo "       tourne encore avec l ancienne configuration :"
  printf "%s\n" "$SORTIE" | tail -5 | sed "s/^/       /"
  exit 1
fi

# ── Le launcher voit-il la plateforme ? ─────────────────────────────────────
#
# La route interne répond `configuree:true` dès que les deux variables sont
# arrivées dans le conteneur — ce que le .env seul ne garantit pas : une
# variable absente du fichier compose ne passe jamais.
if docker ps --format "{{.Names}}" | grep -q "^node-os-scheduler$"; then
  echo "  Vérification dans le conteneur…"
  vu=""
  for essai in 1 2 3 4 5 6 7 8; do
    sleep 5
    vu=$(docker exec node-os-scheduler sh -c "curl -sS -m 20 -X POST -H \"X-Internal-Token: \$INTERNAL_TASK_TOKEN\" \"\$LAUNCHER_URL/api/internal/facturation-electronique\"" 2>/dev/null || true)
    case "$vu" in *configuree*) break ;; esac
  done
  case "$vu" in
    *\"configuree\":true*)  echo "     ✓ le launcher est branché à la plateforme" ;;
    *\"configuree\":false*) echo "     ✘ le launcher ne voit PAS les identifiants : le fichier compose du serveur transmet-il SUPERPDP_CLIENT_ID et SUPERPDP_CLIENT_SECRET ?" ;;
    *)                      echo "     (le launcher n a pas répondu — relancez la vérification dans une minute)" ;;
  esac
fi
'

if [ "$CIBLE" = "local" ]; then
  echo
  echo "  Écriture locale…"
  printf '%s' "$SECRET" | REGLAGES="$REGLAGES" bash -c "$SCRIPT" _ "$(cd "$(dirname "$0")/.." && pwd)" docker-compose.yml
else
  echo
  # Accolades OBLIGATOIRES : le bash 3.2 de macOS agrège les octets de « … »
  # au nom de la variable et rend « VPS…: unbound variable » sous `set -u`.
  echo "  Écriture sur ${VPS}…"
  # Script transmis ENCODÉ : `bash -s` lirait son programme sur stdin, or stdin
  # porte le secret. Le script n'a rien de secret ; le secret, lui, ne quitte
  # jamais l'entrée standard.
  B64=$(printf '%s' "$SCRIPT" | base64 | tr -d '\n')
  printf '%s' "$SECRET" | ssh $SSH_OPTS "$VPS" \
    "REGLAGES='$REGLAGES' bash -c \"f=\\\$(mktemp); printf %s '$B64' | base64 -d > \\\$f; bash \\\$f '$DISTANT' docker-compose.prod.yml; r=\\\$?; rm -f \\\$f; exit \\\$r\""
fi

unset SECRET

echo
echo "  Ensuite, dans l'espace d'une entreprise (forfait avec la gestion) :"
echo "     Paramètres → Facturation électronique → « Relier à SUPER PDP »"
echo
