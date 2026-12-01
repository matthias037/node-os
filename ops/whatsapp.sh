#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# WhatsApp — où en est notre branchement chez Meta, et la déclaration du modèle
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/whatsapp.sh                  → l'état, sur le VPS (/opt/nodeos)
#   ./ops/whatsapp.sh modele           → déclare le modèle de message chez Meta
#   CIBLE=local ./ops/whatsapp.sh      → la pile locale
#
# ── Ce que ce script lit ────────────────────────────────────────────────────
#
# L'état de NOTRE compte : les réglages présents (leurs NOMS, jamais leurs
# valeurs), le numéro expéditeur tel que Meta le connaît, et le modèle de
# message avec son état de relecture. Rien d'un client n'en sort.
#
# ── Ce qu'il écrit ──────────────────────────────────────────────────────────
#
# Rien sur le serveur. « modele » demande à Meta de créer le modèle de
# notification dans VOTRE compte WhatsApp Business : son texte est celui du
# code (launcher/src/lib/connecteurs/whatsapp/modele.ts), et Meta le relit
# avant de l'approuver. C'est un geste chez un tiers : le script le montre et
# attend un « oui ».
#
# ── Aucun secret ne passe par ici ───────────────────────────────────────────
#
# Le jeton interne ne quitte pas le serveur : c'est le conteneur de
# l'ordonnanceur qui appelle le launcher, avec la variable qu'il a déjà.
# Les cinq réglages de WhatsApp se posent par ./ops/set-vps-keys.sh.
#
# La procédure complète : ops/WHATSAPP.md.

set -euo pipefail

CIBLE="${CIBLE:-vps}"
GESTE="${1:-etat}"

VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS="${SSH_OPTS:--i $CLE_VPS -o BatchMode=yes}"

case "$GESTE" in
  etat)   METHODE="GET" ;;
  modele) METHODE="POST" ;;
  *)
    echo "  Usage : ./ops/whatsapp.sh [etat|modele]" >&2
    exit 2
    ;;
esac

# L'appel, tel qu'il s'exécute DANS le conteneur de l'ordonnanceur : le jeton
# et l'adresse du launcher y sont déjà, et ne sont lus que là.
APPEL="curl -sS -m 40 -X $METHODE -H \"X-Internal-Token: \$INTERNAL_TASK_TOKEN\" \"\$LAUNCHER_URL/api/internal/whatsapp\""

appeler() {
  if [ "$CIBLE" = "local" ]; then
    docker exec node-os-scheduler sh -c "$APPEL"
  else
    # shellcheck disable=SC2086,SC2029
    ssh $SSH_OPTS "$VPS" "docker exec node-os-scheduler sh -c '$APPEL'" </dev/null
  fi
}

echo
echo "  ── WhatsApp (cible : $CIBLE) ──"
echo

if [ "$GESTE" = "modele" ]; then
  echo "  Ceci demande à Meta de CRÉER, dans votre compte WhatsApp Business, le"
  echo "  modèle de message des notifications. Meta le relit ensuite (quelques"
  echo "  minutes à un jour) ; rien ne part tant qu'il n'est pas « APPROVED »."
  echo
  printf "  Déclarer le modèle chez Meta ? (oui/non) → "
  read -r REPONSE || true
  if [ "$REPONSE" != "oui" ]; then
    echo
    echo "  Rien n'a été fait."
    exit 0
  fi
  echo
fi

REPONSE_JSON="$(appeler 2>/dev/null || true)"
if [ -z "$REPONSE_JSON" ]; then
  echo "  ✘ Le launcher n'a pas répondu (conteneur arrêté, ou route absente de cette version)."
  exit 1
fi

# La mise en forme se fait ICI, sur la machine qui lance le script : le texte
# vient du launcher, il est lu comme une donnée et jamais exécuté.
REPONSE_JSON="$REPONSE_JSON" GESTE="$GESTE" python3 - <<'PYEOF'
import json, os, sys

try:
    d = json.loads(os.environ["REPONSE_JSON"])
except ValueError:
    print("  ✘ Réponse illisible du launcher.")
    sys.exit(1)

if not isinstance(d, dict) or ("error" in d and len(d) <= 2):
    print("  ✘ Le launcher a refusé :", d.get("error") if isinstance(d, dict) else d)
    sys.exit(1)

def dit(valeur):
    return valeur if isinstance(valeur, str) and valeur else "?"

if os.environ["GESTE"] == "modele":
    signe = "✓" if d.get("ok") else "✘"
    print("  %s modèle « %s » : %s" % (signe, dit(d.get("nom")), dit(d.get("detail"))))
    if d.get("ok"):
        print()
        print("  Meta le relit maintenant. Relancez ./ops/whatsapp.sh pour suivre son état.")
    sys.exit(0 if d.get("ok") else 1)

manquants = d.get("manquants") or []
malformes = d.get("malformes") or []
if manquants or malformes:
    print("  ✘ Réglages incomplets — la fonction est fermée à tous :")
    for nom in manquants:
        print("      absent      %s" % nom)
    for nom in malformes:
        print("      mal formé   %s" % nom)
    print()
    print("  À poser par :  ./ops/set-vps-keys.sh " + " ".join(manquants + malformes))
    sys.exit(1)

print("  ✓ les cinq réglages sont présents")

numero = d.get("numero") or {}
if "erreur" in numero:
    print("  ✘ numéro expéditeur : Meta répond — %s" % numero["erreur"])
else:
    print("  ✓ numéro expéditeur : %s — « %s »" % (dit(numero.get("affiche")), dit(numero.get("nom"))))
    print("      qualité %s, vérification %s" % (dit(numero.get("qualite")), dit(numero.get("verification"))))

modele = d.get("modele") or {}
if "erreur" in modele:
    print("  ✘ modèle « %s » : %s" % (dit(modele.get("nom")), modele["erreur"]))
    print("      → ./ops/whatsapp.sh modele")
else:
    etat = dit(modele.get("etat"))
    categorie = dit(modele.get("categorie"))
    print("  %s modèle « %s » : %s, catégorie %s" % ("✓" if etat == "APPROVED" else "…", dit(modele.get("nom")), etat, categorie))
    if etat != "APPROVED":
        print("      rien ne part tant que Meta ne l'a pas approuvé")
    if categorie.upper() not in ("UTILITY", "?"):
        print("      ⚠️  Meta ne le classe pas en « UTILITY » : à vérifier dans WhatsApp Manager avant d'ouvrir à des clients")

print("  plafond : %s messages par entreprise et par mois" % d.get("plafond"))
PYEOF
echo
