#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Renseigne les clés de fournisseurs dans le .env DU SERVEUR — sans les afficher
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/set-vps-keys.sh                     toutes les clés
#   ./ops/set-vps-keys.sh MISTRAL_API_KEY     une seule
#   ./ops/set-vps-keys.sh STRIPE_SECRET_KEY STRIPE_PRICE_STARTER   plusieurs
#
# ── Pourquoi ce script plutôt que `ssh -t nano` ─────────────────────────────
#
# Éditer un .env à distance dans nano suppose un terminal alloué (`ssh -t`, qu'on
# oublie — et sans lui nano affiche « Standard input is not a terminal » puis
# n'enregistre rien), une navigation au clavier dans 70 lignes, et un collage
# exact ligne par ligne. Une valeur mal remplacée ne se voit pas : le service
# démarre et échoue plus tard, loin de la cause.
#
# ── Où passent les clés ─────────────────────────────────────────────────────
#
# `read -rs` lit sans écho ET sans passer par ~/.zsh_history.
#
# ⚠️  Les valeurs voyagent par l'ENTRÉE STANDARD de ssh, JAMAIS en argument de
#     commande : un argument est visible dans `ps` de tout utilisateur du VPS
#     pendant l'exécution. Le script distant, lui, voyage encodé en argument —
#     il n'a rien de secret.
#
# Aucune valeur n'est écrite dans un fichier temporaire, ni ici ni là-bas.
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   • affiche l'état de chaque clé (vide / FACTICE / déjà renseignée) sans
#     jamais révéler une valeur en place ;
#   • laisser vide = ne pas toucher à la ligne ;
#   • sauvegarde le .env avant d'écrire ;
#   • recrée les conteneurs concernés — `--force-recreate`, sans quoi Compose
#     répond « Running » et ne relit pas le .env ;
#   • vérifie que les services répondent ensuite.

set -euo pipefail

VPS="${VPS:-root@IP_DU_SERVEUR}"
DISTANT="${DISTANT:-/opt/nodeos}"
# Options ssh supplémentaires, ex. : SSH_OPTS="-i ~/.ssh/nodeos" ./ops/set-vps-keys.sh
# Sans elles, ssh demande le mot de passe root — deux fois, une par connexion.
# ── Clé SSH ─────────────────────────────────────────────────────────────────
#
# Sans ce défaut, ssh retombait sur l'authentification par mot de passe : le
# script demandait trois fois le mot de passe root du serveur, puis échouait —
# alors qu'une clé dédiée existe et fonctionne. `BatchMode=yes` interdit toute
# question interactive : mieux vaut un échec net et lisible qu'une invite qui
# laisse croire à un problème de mot de passe.
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS="${SSH_OPTS:--i $CLE_VPS -o BatchMode=yes}"

# `libellé|variable`, dans l'ordre de saisie.
CLES=(
  "Clé API Mistral — nécessaire à TOUTE l'IA|MISTRAL_API_KEY"
  "Stripe — clé secrète (sk_test_… / sk_live_…)|STRIPE_SECRET_KEY"
  "Stripe — secret du webhook (whsec_…)|STRIPE_WEBHOOK_SECRET"
  "Stripe — prix Essentiel (price_…)|STRIPE_PRICE_ESSENTIEL"
  "Stripe — prix Starter (price_…)|STRIPE_PRICE_STARTER"
  "Stripe — prix Starter, à l'année (price_…)|STRIPE_PRICE_STARTER_ANNUEL"
  "Stripe — prix Pro Business (price_…)|STRIPE_PRICE_PRO_BUSINESS"
  "Stripe — prix Pro Business, à l'année (price_…)|STRIPE_PRICE_PRO_BUSINESS_ANNUEL"
  "Stripe — pack 1 000 crédits (price_…)|STRIPE_PRICE_PACK_1K"
  "Stripe — pack 4 000 crédits (price_…)|STRIPE_PRICE_PACK_4K"
  "Stripe — pack 10 000 crédits (price_…)|STRIPE_PRICE_PACK_10K"
  "Stripe — pack 30 000 crédits (price_…)|STRIPE_PRICE_PACK_30K"
  "Stripe — NØDE IA de NØDE CAD, 29 € HT par mois (price_…)|STRIPE_PRICE_NODE_CAD_IA"
  "Clé API Mistral propre à NØDE CAD (facultative : sinon MISTRAL_API_KEY)|NODE_CAD_MISTRAL_API_KEY"
  "Google OAuth — client_id|GOOGLE_OAUTH_CLIENT_ID"
  "Google OAuth — client_secret|GOOGLE_OAUTH_CLIENT_SECRET"
  # ⚠️  Le secret Entra EXPIRE (24 mois au plus). Le jour venu, la connexion
  #     Microsoft s'arrête d'un coup, sans autre signal qu'un échec à l'échange.
  #     Ces deux lignes servent donc aussi à la ROTATION, pas seulement à la
  #     mise en service.
  "Microsoft 365 — client_id (ID d'application)|MICROSOFT_OAUTH_CLIENT_ID"
  "Microsoft 365 — client_secret (Valeur du secret)|MICROSOFT_OAUTH_CLIENT_SECRET"
  # Les boîtes outlook.com, hotmail et live : une SECONDE application chez
  # Microsoft, réservée aux comptes personnels. Même rotation du secret que
  # ci-dessus. Les DEUX, ou rien. Voir ops/COURRIER-MICROSOFT-365.md,
  # « Les boîtes Outlook.com ».
  "Outlook.com — client_id de la SECONDE application (comptes personnels)|MICROSOFT_OUTLOOK_CLIENT_ID"
  "Outlook.com — client_secret de la seconde application (Valeur du secret)|MICROSOFT_OUTLOOK_CLIENT_SECRET"
  # L'application NØDE OS chez Dropbox (dropbox.com/developers/apps, onglet
  # « Settings ») : elle ne sert qu'au rangement des documents. Les DEUX, ou
  # rien. Voir ops/RANGEMENT-DOCUMENTS.md.
  "Dropbox — App key|DROPBOX_APP_KEY"
  "Dropbox — App secret|DROPBOX_APP_SECRET"
  # Le numéro WhatsApp Business de NØDE OS chez Meta : il prévient l'équipe des
  # entreprises clientes. Les CINQ, ou rien. Voir ops/WHATSAPP.md.
  "WhatsApp — identifiant du numéro expéditeur (Phone number ID, des chiffres)|WHATSAPP_PHONE_NUMBER_ID"
  "WhatsApp — identifiant du compte WhatsApp Business (des chiffres)|WHATSAPP_BUSINESS_ACCOUNT_ID"
  "WhatsApp — jeton permanent de l'utilisateur système|WHATSAPP_ACCESS_TOKEN"
  "WhatsApp — secret de l'application Meta (App secret)|WHATSAPP_APP_SECRET"
  "WhatsApp — mot convenu pour le branchement du webhook (16 signes au moins, de votre choix)|WHATSAPP_VERIFY_TOKEN"
  # ── À qui la liaison Microsoft 365 (agenda Outlook) est ouverte ───────────
  #
  # Ce n'est PAS un secret, mais il passe par ici pour la même raison que les
  # autres : le script recrée le conteneur, sans quoi le réglage n'est pas lu.
  # Identifiants d'entreprise séparés par des virgules (sans espace), ou « * »
  # pour tous. ⚠️  Laisser vide ne modifie pas la ligne : pour REFERMER, saisir
  # « ferme ». Voir ops/AGENDAS-RELIES.md.
  "Microsoft 365 — espaces ouverts à la liaison (id,id — ou * — ou ferme)|MICROSOFT365_ESPACES"
  "Google Agenda — espaces ouverts à la liaison (id,id — ou * — ou ferme)|GOOGLE_AGENDA_ESPACES"
  "Microsoft 365 — espaces ouverts à l'ENVOI d'e-mails (id,id — ou * — ou ferme)|MICROSOFT365_COURRIER_ESPACES"
  "Google Contacts — espaces ouverts à l'IMPORT des contacts (id,id — ou * — ou ferme)|GOOGLE_CONTACTS_ESPACES"
  "Microsoft 365 — espaces ouverts à l'IMPORT des contacts Outlook (id,id — ou * — ou ferme)|MICROSOFT365_CONTACTS_ESPACES"
  "Google Drive — espaces ouverts au RANGEMENT des documents (id,id — ou * — ou ferme)|GOOGLE_DRIVE_ESPACES"
  "Microsoft 365 — espaces ouverts au RANGEMENT des documents dans OneDrive (id,id — ou * — ou ferme)|MICROSOFT365_FICHIERS_ESPACES"
  "Dropbox — espaces ouverts au RANGEMENT des documents (id,id — ou * — ou ferme)|DROPBOX_ESPACES"
  "Google Agenda — espaces ouverts à l'AFFICHAGE des rendez-vous (id,id — ou * — ou ferme)|GOOGLE_RENDEZVOUS_ESPACES"
  "Microsoft 365 — espaces ouverts à l'AFFICHAGE des rendez-vous Outlook (id,id — ou * — ou ferme)|MICROSOFT365_RENDEZVOUS_ESPACES"
  "Microsoft 365 — espaces ouverts à la RÉCEPTION des messages (id,id — ou * — ou ferme)|MICROSOFT365_RECEPTION_ESPACES"
  "Google Drive — espaces ouverts à la LECTURE des dossiers par l'assistant (id,id — ou * — ou ferme)|GOOGLE_DOSSIERS_ESPACES"
  "Microsoft 365 — espaces ouverts à la LECTURE des dossiers OneDrive par l'assistant (id,id — ou * — ou ferme)|MICROSOFT365_DOSSIERS_ESPACES"
  "WhatsApp — espaces ouverts aux notifications de l'équipe (id,id — ou * — ou ferme)|WHATSAPP_ESPACES"
  # Notifications par entreprise et par mois : c'est NOTRE facture chez Meta.
  "WhatsApp — plafond mensuel de messages par entreprise (un nombre ; 300 par défaut)|WHATSAPP_PLAFOND_MENSUEL"
  # ── Boîte d'envoi de la plateforme ────────────────────────────────────────
  #
  # SEUL le mot de passe passe par ici. Les autres réglages d'e-mail
  # (MAIL_TRANSPORT, MAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_USER) ne sont pas
  # des secrets et se posent directement dans le .env — d'autant que MAIL_FROM
  # contient des espaces, que ce script refuse à dessein (une valeur avec
  # espace est presque toujours un collage incomplet).
  "Boîte d'envoi — mot de passe SMTP|SMTP_PASSWORD"
  # ── Une boîte par famille de messages automatiques (facultatif) ───────────
  #
  # L'adresse SEULE (elle prend le nom affiché de MAIL_FROM) : ce script
  # refuse les espaces. Vide = la famille part de la boîte par défaut. Chaque
  # boîte s'authentifie pour elle-même ; son mot de passe n'est demandé que
  # s'il diffère de SMTP_PASSWORD.
  "Boîte des NOTIFICATIONS — son adresse seule (invitation, code de vérification, mot de passe oublié)|MAIL_FROM_NOTIFICATIONS"
  "Boîte de la FACTURATION — son adresse seule (abonnement, reçus, relances d'impayé)|MAIL_FROM_FACTURATION"
  "Boîte des NOUVEAUTÉS — son adresse seule (lettre d'information)|MAIL_FROM_NOUVEAUTES"
  "Adresse de RÉPONSE des messages automatiques (une boîte que quelqu'un lit)|MAIL_REPLY_TO"
  "Boîte des notifications — son mot de passe, s'il diffère de SMTP_PASSWORD|SMTP_PASSWORD_NOTIFICATIONS"
  "Boîte de la facturation — son mot de passe, s'il diffère de SMTP_PASSWORD|SMTP_PASSWORD_FACTURATION"
  "Boîte des nouveautés — son mot de passe, s'il diffère de SMTP_PASSWORD|SMTP_PASSWORD_NOUVEAUTES"
  "Resend — clé d'API (si MAIL_TRANSPORT=resend)|RESEND_API_KEY"
)

# ── Sélection ───────────────────────────────────────────────────────────────
#
# Sans argument, on demande tout. Avec, on ne demande QUE ce qui est nommé :
# renseigner une seule clé ne doit pas imposer dix Entrée à vide, où une frappe
# de trop écraserait une ligne voisine.
if [ "$#" -gt 0 ]; then
  SELECTION=""
  for demande in "$@"; do
    trouve=0
    for c in "${CLES[@]}"; do
      [ "${c##*|}" = "$demande" ] && { SELECTION="$SELECTION$c"$'\n'; trouve=1; break; }
    done
    if [ "$trouve" -eq 0 ]; then
      echo "  ✘ Clé inconnue : $demande" >&2
      echo "    Connues : $(for c in "${CLES[@]}"; do printf '%s ' "${c##*|}"; done)" >&2
      exit 1
    fi
  done
  CLES=()
  while IFS= read -r ligne; do [ -n "$ligne" ] && CLES+=("$ligne"); done <<< "$SELECTION"
fi

NOMS=""
for c in "${CLES[@]}"; do NOMS="$NOMS ${c##*|}"; done

echo
echo "  ── Clés de fournisseurs — $VPS ──"
echo
echo "  Collez chaque valeur puis Entrée. Rien ne s'affiche : c'est normal."
echo "  Laissez VIDE pour ne pas modifier la ligne."
echo

# ── État actuel ─────────────────────────────────────────────────────────────
#
# Le script distant est passé en argument, entre guillemets SIMPLES : le shell
# local ne l'interprète pas, seul le serveur le fait.
echo "  Lecture de l'état actuel…"
# ⚠️  `-n` : sans lui, ssh LIT l'entrée standard et la transmet au serveur. Ce
#     premier appel avalait donc la saisie qui suit — mesuré : les onze valeurs
#     tapées disparaissaient et le script concluait « aucune valeur saisie ».
#     Le second appel, lui, DOIT garder stdin : c'est par là que passent les clés.
ETAT=$(ssh -n $SSH_OPTS "$VPS" 'cd '"$DISTANT"' && for v in '"$NOMS"'; do
  val=$(grep -m1 "^$v=" .env 2>/dev/null | cut -d= -f2-)
  if [ -z "$val" ]; then etat=VIDE
  elif printf "%s" "$val" | grep -q FACTICE; then etat=FACTICE
  else etat=RENSEIGNEE
  fi
  echo "$v $etat"
done')

etat_de() { printf '%s\n' "$ETAT" | awk -v v="$1" '$1==v {print $2}'; }

# ── Saisie ──────────────────────────────────────────────────────────────────
ENTREES=""
MODIFIEES=0
for entree in "${CLES[@]}"; do
  libelle="${entree%%|*}"
  variable="${entree##*|}"

  case "$(etat_de "$variable")" in
    RENSEIGNEE) marque="déjà renseignée" ;;
    FACTICE)    marque="FACTICE — à remplacer" ;;
    *)          marque="vide" ;;
  esac

  printf "  %-46s [%s]\n    → " "$libelle" "$marque"
  # `|| true` : sur fin d'entrée (Ctrl+D, ou script alimenté par un tube plus
  # court que la liste), `read` renvoie 1 et `set -e` interromprait tout au
  # milieu de la saisie.
  read -rs valeur || true
  echo

  [ -z "$valeur" ] && continue

  # Une valeur contenant une espace ou un saut de ligne casserait le .env sans
  # message clair : c'est presque toujours un collage incomplet.
  case "$valeur" in
    *[[:space:]]*)
      echo "      ✘ contient une espace — collage incomplet ? ligne ignorée."
      continue
      ;;
  esac

  # ── Chaque variable a sa FORME, et on la vérifie avant d'écrire ────────────
  #
  # Le 18/09/2026, une clé secrète `sk_live_…` a été collée dans le champ du prix
  # Starter : la saisie est masquée, rien ne montrait l'erreur, et le script l'a
  # écrite telle quelle. La caisse l'aurait ensuite envoyée à Stripe comme
  # « identifiant de prix », au risque de la voir revenir dans un message
  # d'erreur — donc dans un journal.
  #
  # Une forme inattendue est REFUSÉE, et la valeur n'est jamais affichée : on ne
  # dit que ce qu'on attendait.
  attendu=""
  case "$variable" in
    STRIPE_PRICE_*)        case "$valeur" in price_*) ;; *) attendu="un identifiant de prix, qui commence par price_" ;; esac ;;
    STRIPE_SECRET_KEY)     case "$valeur" in sk_live_*|sk_test_*|rk_live_*|rk_test_*) ;; *) attendu="une clé secrète, qui commence par sk_live_ ou sk_test_" ;; esac ;;
    STRIPE_WEBHOOK_SECRET) case "$valeur" in whsec_*) ;; *) attendu="un secret de webhook, qui commence par whsec_" ;; esac ;;
    # L'ID d'application de Microsoft est un identifiant à tirets : le secret
    # collé ici par erreur est refusé.
    MICROSOFT_OAUTH_CLIENT_ID|MICROSOFT_OUTLOOK_CLIENT_ID)
      if ! printf '%s' "$valeur" | grep -Eq '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'; then
        attendu="l'ID d'application (client), de la forme 0a1b2c3d-…, sur la page « Vue d'ensemble » de l'application"
      fi
      ;;
    # ⚠️  Le piège de la page « Certificats et secrets » : elle montre la VALEUR
    #     du secret et son « ID de secret », qui a la forme d'un identifiant. Seule
    #     la valeur sert — et elle ne s'affiche qu'une fois, à la création.
    MICROSOFT_OAUTH_CLIENT_SECRET|MICROSOFT_OUTLOOK_CLIENT_SECRET)
      if printf '%s' "$valeur" | grep -Eq '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'; then
        attendu="la VALEUR du secret (colonne « Valeur »), pas son « ID de secret »"
      elif ! printf '%s' "$valeur" | grep -Eq '^[A-Za-z0-9_.~-]{20,200}$'; then
        attendu="la valeur du secret : lettres, chiffres et les signes ~ . _ -"
      fi
      ;;
    # Des lettres et des chiffres, rien d'autre : une adresse, un jeton (« sl.… »)
    # ou un identifiant d'entreprise collés ici par erreur sont refusés.
    DROPBOX_APP_KEY|DROPBOX_APP_SECRET)
      if ! printf '%s' "$valeur" | grep -Eq '^[A-Za-z0-9]{8,64}$'; then
        attendu="la clé (ou le secret) de l'application Dropbox : des lettres et des chiffres, sans autre signe"
      fi
      ;;
    # ⚠️  Des CHIFFRES seulement : ces deux identifiants sont écrits dans l'adresse
    #     appelée chez Meta. Le numéro de téléphone lui-même (« +33 … ») collé ici
    #     par erreur est refusé : ce n'est pas lui qu'on attend.
    WHATSAPP_PHONE_NUMBER_ID|WHATSAPP_BUSINESS_ACCOUNT_ID)
      if ! printf '%s' "$valeur" | grep -Eq '^[0-9]{5,25}$'; then
        attendu="un identifiant de Meta, fait de chiffres seulement (ce n'est pas le numéro de téléphone)"
      fi
      ;;
    WHATSAPP_ACCESS_TOKEN)
      if ! printf '%s' "$valeur" | grep -Eq '^[A-Za-z0-9_.|-]{20,1000}$'; then
        attendu="le jeton d'accès de l'utilisateur système : une longue suite de lettres et de chiffres, sans espace"
      fi
      ;;
    WHATSAPP_APP_SECRET)
      if ! printf '%s' "$valeur" | grep -Eq '^[A-Za-z0-9]{16,128}$'; then
        attendu="le secret de l'application Meta : des lettres et des chiffres, sans autre signe"
      fi
      ;;
    WHATSAPP_VERIFY_TOKEN)
      if ! printf '%s' "$valeur" | grep -Eq '^[A-Za-z0-9_.-]{16,128}$'; then
        attendu="un mot de 16 signes au moins : lettres, chiffres, tiret, point ou tiret bas"
      fi
      ;;
    WHATSAPP_PLAFOND_MENSUEL)
      if ! printf '%s' "$valeur" | grep -Eq '^[0-9]{1,6}$'; then
        attendu="un nombre entier de messages par mois"
      fi
      ;;
    # Une faute de frappe ici ne casse rien — elle FERME, ce qui est le bon
    # défaut — mais la personne croirait avoir ouvert. On vérifie donc la forme.
    GOOGLE_DOSSIERS_ESPACES|MICROSOFT365_DOSSIERS_ESPACES|MICROSOFT365_ESPACES|GOOGLE_AGENDA_ESPACES|MICROSOFT365_COURRIER_ESPACES|GOOGLE_CONTACTS_ESPACES|MICROSOFT365_CONTACTS_ESPACES|GOOGLE_DRIVE_ESPACES|MICROSOFT365_FICHIERS_ESPACES|GOOGLE_RENDEZVOUS_ESPACES|MICROSOFT365_RENDEZVOUS_ESPACES|MICROSOFT365_RECEPTION_ESPACES|DROPBOX_ESPACES|WHATSAPP_ESPACES)
      if ! printf '%s' "$valeur" | grep -Eq '^(ferme|\*|[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})(,(\*|[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}))*$'; then
        attendu="des identifiants d'entreprise séparés par des virgules, ou *, ou ferme"
      fi
      ;;
  esac
  if [ -n "$attendu" ]; then
    case "$valeur" in
      sk_live_*|sk_test_*|rk_live_*|rk_test_*)
        echo "      ✘ C'est une CLÉ SECRÈTE Stripe, pas la valeur attendue ici. Rien n'a été écrit." ;;
      *)
        echo "      ✘ Forme inattendue. Rien n'a été écrit." ;;
    esac
    echo "        Attendu : $attendu."
    continue
  fi

  ENTREES="${ENTREES}${variable}=${valeur}"$'\n'
  MODIFIEES=$((MODIFIEES + 1))
done

if [ "$MODIFIEES" -eq 0 ]; then
  echo
  echo "  Aucune valeur saisie — rien n'a été modifié."
  exit 0
fi

echo
echo "  $MODIFIEES valeur(s) à écrire…"
echo

# ── Écriture ────────────────────────────────────────────────────────────────
#
# ⚠️  Le script distant est un ARGUMENT de ssh, pas un heredoc : l'entrée
#     standard doit rester libre pour les valeurs. Un heredoc ici les
#     écraserait en silence, et le .env serait réécrit à l'identique.
#
# ⚠️  Côté distant, `python3 - <<PY` lirait son PROGRAMME sur stdin et ne
#     verrait jamais les données. Le programme est donc déposé dans un fichier
#     (il n'a rien de secret) et les valeurs lui arrivent par stdin.
SCRIPT_DISTANT='
set -euo pipefail
cd "$1"

# Lecture des couples AVANT toute autre chose : stdin ne sert qu à cela.
COUPLES=$(cat)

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

couples = {}
for ligne in sys.stdin.read().splitlines():
    if "=" in ligne:
        cle, _, val = ligne.partition("=")
        couples[cle.strip()] = val

p = pathlib.Path(".env")
sorties, vues = [], set()
# Réécriture LIGNE À LIGNE : une réécriture globale perdrait l ordre et les
# commentaires, qui portent ici l essentiel des avertissements.
for ligne in p.read_text().splitlines():
    nom = None
    if "=" in ligne and not ligne.lstrip().startswith("#"):
        nom = ligne.split("=", 1)[0].strip()
    if nom and nom in couples:
        sorties.append(nom + "=" + couples[nom])
        vues.add(nom)
    else:
        sorties.append(ligne)

# Une variable absente du fichier est AJOUTÉE, pas ignorée en silence.
for nom, val in couples.items():
    if nom not in vues:
        sorties.append(nom + "=" + val)

p.write_text("\n".join(sorties) + "\n")
os.chmod(".env", 0o600)
print("  ✓ " + str(len(couples)) + " ligne(s) écrite(s) dans .env")
PYEOF

printf "%s" "$COUPLES" | python3 "$PROG"

echo "  Recréation des services qui lisent ces clés…"
# `--force-recreate` : sans lui Compose voit des conteneurs en marche, répond
# « Running » et ne relit PAS le .env. C est le piège classique.
docker compose -f docker-compose.prod.yml up -d --force-recreate launcher agent-crm 2>&1 \
  | grep -E "Started|Recreated|Error|error" | sed "s/^/     /" || true

sleep 25
echo
echo "  État des services :"
docker ps --filter name=node-os-launcher --filter name=node-os-agent-crm \
  --format "     {{.Names}}  {{.Status}}"
echo "     lignes FACTICE restantes : $(grep -c FACTICE .env || true)"
'

# Le script est transmis ENCODÉ, puis décodé et exécuté depuis un fichier :
#
#   • `bash -s` lirait son programme sur stdin — or stdin porte les VALEURS ;
#   • passer le script en argument brut le ferait ré-analyser par le shell
#     distant, qui mangerait guillemets et sauts de ligne.
#
# L'encodage supprime les deux problèmes d'un coup. Le script n'est pas secret ;
# les valeurs, elles, ne quittent jamais l'entrée standard.
B64=$(printf '%s' "$SCRIPT_DISTANT" | base64 | tr -d '\n')

printf '%s' "$ENTREES" | ssh $SSH_OPTS "$VPS" \
  "f=\$(mktemp); printf %s '$B64' | base64 -d > \$f; bash \$f '$DISTANT'; r=\$?; rm -f \$f; exit \$r" || {
  echo "  ✘ L'écriture a échoué. Le .env précédent est intact sur le serveur." >&2
  exit 1
}

echo
echo "  Terminé. Sauvegarde du .env précédent sur le serveur : .env.avant-*"
