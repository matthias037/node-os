#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — le pont CRM → ERP des sites DÉJÀ EN SERVICE : allumé.
#
#   ./ops/allumer-pont-crm.sh                # LIT chaque site, ne change rien
#   ./ops/allumer-pont-crm.sh --appliquer    # allume le pont là où il est éteint
#
#   Sur le serveur :
#   CONTENEUR=node-os-site-provisioner ./ops/allumer-pont-crm.sh
#
#   Un seul espace d'abord (les autres sont lus, jamais écrits) :
#   SITES="mon-espace.node-os.fr" ./ops/allumer-pont-crm.sh --appliquer
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# « ERPNext CRM Settings » est le réglage du CRM qui relie une affaire à
# ERPNext. Il est livré ÉTEINT, et seul l'écran de réglages du CRM d'origine —
# que nos écrans remplacent — savait l'allumer.
#
# Mesuré le 13/10/2026 dans un vrai espace en production : `enabled = 0`, jamais
# modifié depuis la création du site. Depuis une affaire, « Créer un devis »
# ouvrait un devis VIDE sous le message « Impossible de rattacher un client
# ERPNext à cette affaire ». Le chemin piste → affaire → devis était donc cassé
# sur tous les sites, depuis le premier jour : il n'avait été essayé que sur un
# banc où le réglage avait été posé à la main.
#
# Le provisionneur l'allume désormais (`ensure_erpnext_ready`, dans
# `ops/site-provisioner/server.py`) sur les sites qu'il crée ou qu'il repasse.
# Un site déjà en service ne repasse par lui qu'à une montée de forfait : ce
# script rattrape les autres.
#
# ── Ce qu'il touche ─────────────────────────────────────────────────────────
#
# UN document, sur les seuls sites qui portent ERPNext ET le CRM : « ERPNext CRM
# Settings », enregistré avec `enabled = 1`. Sans `--appliquer`, il ne fait que
# lire.
#
# ⚠️  Ce n'est PAS une case isolée : c'est l'enregistrement du document qui fait
#     marcher le pont, et il entraîne ce que le CRM prévoit pour lui —
#
#       • des champs ajoutés (le client d'une affaire, l'affaire d'un devis, le
#         produit du CRM sur un article) ;
#       • le droit, pour les rôles commerciaux, de créer et modifier les
#         ARTICLES de l'ERP ;
#       • le rapprochement du catalogue, en tâche de fond : chaque article de
#         l'ERP apparaît comme produit du CRM, et inversement.
#
#     Rien n'est supprimé, aucune facture ni aucun devis existant n'est touché.
#     Pour l'éteindre de nouveau : remettre `enabled` à 0 dans le même document
#     — les champs ajoutés restent, vides.
#
# Rejouable : un site au pont déjà allumé est laissé tel quel, et dit.
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

CONTENEUR="${CONTENEUR:-crm-frappe-1}"
BENCH="${BENCH_DIR:-/home/frappe/frappe-bench}"

APPLIQUER=0
case "${1:-}" in
  "") ;;
  --appliquer) APPLIQUER=1 ;;
  *)
    echo "✘ Argument inconnu : $1"
    echo "  ./ops/allumer-pont-crm.sh              lit, ne change rien"
    echo "  ./ops/allumer-pont-crm.sh --appliquer  allume le pont là où il est éteint"
    exit 2
    ;;
esac

if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTENEUR"; then
  echo "✘ Le conteneur $CONTENEUR ne tourne pas."
  echo "  Sur le serveur :  CONTENEUR=node-os-site-provisioner ./ops/allumer-pont-crm.sh"
  exit 1
fi

if [ "$APPLIQUER" = "1" ]; then
  echo "═══ Pont CRM → ERP — ÉCRITURE sur les sites de $CONTENEUR ═══"
else
  echo "═══ Pont CRM → ERP — lecture seule ($CONTENEUR) ═══"
fi

# Le programme passe par l'entrée standard : rien d'autre ne peut y entrer, et
# aucun nom de site ne traverse une ligne de commande.
docker exec -i -e APPLIQUER="$APPLIQUER" -e SITES="${SITES:-}" "$CONTENEUR" \
  sh -c "cd '$BENCH/sites' && ../env/bin/python -" <<'PYTHON' 2>&1 | grep -v 'RuntimeWarning'
import os
import frappe
from frappe.utils import cint

appliquer = os.environ.get("APPLIQUER") == "1"
# `SITES` : les seuls espaces qu'on a le droit d'ÉCRIRE. Vide : tous. Les autres sont lus, et dits.
seuls = set(os.environ.get("SITES", "").split())
sites = sorted(d for d in os.listdir(".") if os.path.isfile(os.path.join(d, "site_config.json")))
inconnus = sorted(seuls - set(sites))
if inconnus:
    print("✘ Espace(s) inconnu(s) dans SITES : " + ", ".join(inconnus) + ". Rien n'a été écrit.")
    raise SystemExit(2)
bilan = {"deja": 0, "allume": 0, "a_allumer": 0, "sans_objet": 0, "illisible": 0}


def allume():
    """Le pont tel que la BASE le dit : allumé, et sur ce site-ci."""
    lu = frappe.db.get_singles_dict("ERPNext CRM Settings", cast=False)
    return cint(lu.get("enabled")) == 1 and cint(lu.get("is_erpnext_in_different_site")) == 0


for site in sites:
    try:
        frappe.init(site=site, sites_path=".")
        frappe.connect()
        applis = frappe.get_installed_apps()
        if "erpnext" not in applis or not frappe.db.exists("DocType", "ERPNext CRM Settings"):
            bilan["sans_objet"] += 1
            print(f"  ·  {site} — sans ERPNext ou sans CRM, laissé")
            continue
        if allume():
            bilan["deja"] += 1
            print(f"  ✓  {site} — déjà allumé")
            continue
        if not appliquer or (seuls and site not in seuls):
            bilan["a_allumer"] += 1
            print(f"  →  {site} — à allumer" + (" (hors de SITES : laissé)" if appliquer else ""))
            continue
        pont = frappe.get_single("ERPNext CRM Settings")
        pont.enabled = 1
        pont.is_erpnext_in_different_site = 0
        pont.flags.ignore_permissions = True
        pont.save()
        frappe.db.commit()
        # Relu APRÈS l'écriture : c'est la base qui dit si le pont y est.
        if allume():
            bilan["allume"] += 1
            print(f"  ✔  {site} — allumé")
        else:
            bilan["illisible"] += 1
            print(f"  ✘  {site} — enregistré, mais relu éteint")
    except Exception as erreur:  # un site en panne ne doit pas arrêter les autres
        bilan["illisible"] += 1
        try:
            frappe.db.rollback()
        except Exception:
            pass
        print(f"  ✘  {site} — en échec ({type(erreur).__name__})")
    finally:
        try:
            frappe.destroy()
        except Exception:
            pass

print()
print(
    f"{len(sites)} site(s) : {bilan['deja']} déjà allumé(s), {bilan['allume']} allumé(s) maintenant, "
    f"{bilan['a_allumer']} à allumer, {bilan['sans_objet']} sans objet, {bilan['illisible']} en échec."
)
if bilan["a_allumer"] and not appliquer:
    print("Rien n'a été écrit. Pour allumer le pont :  ./ops/allumer-pont-crm.sh --appliquer")
elif bilan["a_allumer"]:
    # Écrit sur les sites de SITES ; les autres restent à allumer, et ce n'est pas un oubli.
    print("Les sites hors de SITES n'ont pas été touchés.")
raise SystemExit(1 if bilan["illisible"] else 0)
PYTHON
