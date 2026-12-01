#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Contrôle les enregistrements DNS qui décident du sort de vos e-mails
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/verifier-dns-mail.sh
#   PLATEFORME=node-os.fr EXPEDITEUR=node-tech.eu ./ops/verifier-dns-mail.sh
#
# ── Deux domaines, deux rôles opposés ───────────────────────────────────────
#
#   • le domaine EXPÉDITEUR (node-tech.eu) envoie réellement. Il lui faut de
#     quoi PROUVER qu'il a le droit : SPF, DKIM, et un DMARC qui dit aux
#     serveurs destinataires quoi faire des messages qui échouent.
#
#   • le domaine de la PLATEFORME (node-os.fr) n'envoie JAMAIS. Il lui faut
#     exactement l'inverse : de quoi dire « aucun message signé de mon nom
#     n'est légitime ». Sans cela, n'importe qui peut écrire à vos clients en
#     se faisant passer pour vous, et rien ne l'en empêche.
#
# Aucune modification : ce script LIT le DNS public et rend un verdict.
# Le code de sortie vaut 0 si tout est en place, 1 sinon.

set -uo pipefail

PLATEFORME="${PLATEFORME:-node-os.fr}"
EXPEDITEUR="${EXPEDITEUR:-node-tech.eu}"
# Un résolveur public : le cache du fournisseur d'accès peut retarder de
# plusieurs heures ce que le monde voit déjà.
RESOLVEUR="${RESOLVEUR:-@1.1.1.1}"

DEFAUTS=0

# `dig +short TXT` rend les valeurs entre guillemets, et découpe les chaînes de
# plus de 255 caractères. On recolle et on déquote.
txt() {
  dig "$RESOLVEUR" +short TXT "$1" 2>/dev/null \
    | sed 's/" "//g; s/^"//; s/"$//' \
    | grep -v '^$'
}

# Gras seulement sur un vrai terminal : redirigé dans un fichier, les codes
# d'échappement rendent la sortie illisible.
if [ -t 1 ]; then G=$'\033[1m'; N=$'\033[0m'; else G=""; N=""; fi
titre() { printf "\n  %s%s%s\n" "$G" "$1" "$N"; }
ok()    { printf "     ✓ %s\n" "$1"; }
ko()    { printf "     ✘ %s\n" "$1"; DEFAUTS=$((DEFAUTS + 1)); }
note()  { printf "       %s\n" "$1"; }

echo
echo "  ── Enregistrements DNS de messagerie ──"
echo "     résolveur : ${RESOLVEUR#@}"

# ═══════════════════════════════════════════════════════════════════════════
titre "$EXPEDITEUR — le domaine qui envoie"
# ═══════════════════════════════════════════════════════════════════════════

if dig "$RESOLVEUR" +short MX "$EXPEDITEUR" 2>/dev/null | grep -q .; then
  ok "MX présent — la boîte peut recevoir"
else
  ko "aucun MX : la boîte ne reçoit rien, et les rapports DMARC se perdent"
fi

SPF=$(txt "$EXPEDITEUR" | grep -i '^v=spf1' | head -1)
if [ -z "$SPF" ]; then
  ko "aucun SPF : Hostinger enverra, mais rien ne prouve que vous l'y autorisez"
elif printf '%s' "$SPF" | grep -q 'hostinger'; then
  ok "SPF autorise Hostinger — $SPF"
  case "$SPF" in
    *' -all'*) note "en « -all » : le plus strict. Vérifiez qu'aucun autre service n'envoie pour vous." ;;
    *' ~all'*) note "en « ~all » : les messages non autorisés sont tolérés en douceur. Correct." ;;
    *)         note "ni -all ni ~all : SPF ne conclut sur rien. À compléter." ;;
  esac
else
  ko "SPF présent mais sans Hostinger — vos envois échoueront : $SPF"
fi

DKIM=$(dig "$RESOLVEUR" +short CNAME "hostingermail-a._domainkey.$EXPEDITEUR" 2>/dev/null | head -1)
if [ -n "$DKIM" ]; then
  ok "DKIM en place — $DKIM"
else
  ko "aucun DKIM Hostinger : vos messages ne sont pas signés"
fi

DMARC_E=$(txt "_dmarc.$EXPEDITEUR" | grep -i '^v=DMARC1' | head -1)
if [ -z "$DMARC_E" ]; then
  ko "aucun DMARC"
else
  ok "DMARC — $DMARC_E"
  case "$DMARC_E" in
    *p=none*)
      note "« p=none » n'ordonne RIEN : c'est un mode d'observation. Une fois"
      note "quelques semaines de rapports lus sans surprise, passez à"
      note "p=quarantine, puis p=reject." ;;
  esac
  case "$DMARC_E" in
    *rua=*) : ;;
    *) note "aucun « rua= » : vous ne recevez aucun rapport, donc vous ne saurez"
       note "jamais si quelqu'un usurpe votre domaine." ;;
  esac
fi

# ═══════════════════════════════════════════════════════════════════════════
titre "$PLATEFORME — le domaine qui n'envoie JAMAIS"
# ═══════════════════════════════════════════════════════════════════════════

SPF_P=$(txt "$PLATEFORME" | grep -i '^v=spf1' | head -1)
if [ -z "$SPF_P" ]; then
  ko "aucun SPF : n'importe qui peut écrire à vos clients en signant « @$PLATEFORME »"
  note "à poser :  TXT   $PLATEFORME   →   v=spf1 -all"
elif [ "$(printf '%s' "$SPF_P" | tr -d ' ')" = "v=spf1-all" ]; then
  ok "SPF fermé — aucun serveur n'est autorisé à envoyer pour ce domaine"
else
  ok "SPF présent — $SPF_P"
  note "ce domaine n'est pas censé envoyer : « v=spf1 -all » serait plus sûr."
fi

DMARC_P=$(txt "_dmarc.$PLATEFORME" | grep -i '^v=DMARC1' | head -1)
if [ -z "$DMARC_P" ]; then
  ko "aucun DMARC : les serveurs destinataires n'ont aucune consigne"
  note "à poser :  TXT   _dmarc.$PLATEFORME   →   v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s"
else
  ok "DMARC — $DMARC_P"
  case "$DMARC_P" in
    *p=reject*) : ;;
    *) note "« p=reject » est attendu sur un domaine qui n'envoie pas." ;;
  esac
  case "$DMARC_P" in
    *sp=*) : ;;
    *) note "sans « sp= », les sous-domaines (acme.$PLATEFORME) héritent de p="
       note "mais mieux vaut l'écrire : sp=reject." ;;
  esac
fi

# Facultatif mais utile : les sous-domaines de tenant n'envoient pas non plus.
SPF_W=$(txt "*.$PLATEFORME" | grep -i '^v=spf1' | head -1)
if [ -n "$SPF_W" ]; then
  ok "SPF générique sur les sous-domaines — $SPF_W"
else
  note "facultatif : un TXT sur « *.$PLATEFORME » valant « v=spf1 -all »"
  note "fermerait aussi les sous-domaines de vos clients."
fi

echo
if [ "$DEFAUTS" -eq 0 ]; then
  echo "  ✓ Rien à corriger."
else
  echo "  $DEFAUTS point(s) à corriger."
  echo
  echo "  Où : hPanel → Domaines → « $PLATEFORME » → DNS / Serveurs de noms →"
  echo "       Gérer les enregistrements DNS. Ajoutez un enregistrement TXT par"
  echo "       ligne indiquée ci-dessus, sans toucher aux A, MX ni CNAME existants."
  echo
  echo "  La propagation prend de quelques minutes à quelques heures."
  echo "  Relancez ce script pour vérifier."
fi
echo
exit $([ "$DEFAUTS" -eq 0 ] && echo 0 || echo 1)
