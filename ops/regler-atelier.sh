#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — le réglage d'atelier des sites DÉJÀ EN SERVICE : la planification
# à capacité finie d'ERPNext, désactivée.
#
#   ./ops/regler-atelier.sh                # LIT chaque site, ne change rien
#   ./ops/regler-atelier.sh --appliquer    # pose le réglage là où il manque
#
#   Sur le serveur :
#   CONTENEUR=node-os-site-provisioner ./ops/regler-atelier.sh
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# ERPNext planifie par défaut chaque fiche de travail sur son poste, vingt-
# quatre heures sur vingt-quatre, sur trente jours. Mesuré le 13/10/2026 sur un
# vrai ERPNext 15.118, ce planning — que NØDE OS ne montre nulle part — a deux
# effets sur un atelier :
#
#   • un temps RÉEL pointé à une heure où une AUTRE fiche est seulement PRÉVUE
#     sur le même poste est refusé. Deux ordres lancés pour la même machine, et
#     l'opérateur qui commence par le second ne peut pas pointer ;
#   • quand les trente jours d'un poste sont pleins de fiches prévues, lancer un
#     ordre de plus est refusé.
#
# Le provisionneur pose désormais le réglage (`ensure_erpnext_ready`, dans
# `ops/site-provisioner/server.py`) sur les sites qu'il crée ou qu'il repasse.
# Un site déjà en service ne repasse par lui qu'à une montée de forfait : ce
# script rattrape les autres.
#
# ── Ce qu'il touche ─────────────────────────────────────────────────────────
#
# UN réglage, sur les seuls sites qui portent ERPNext :
# `Manufacturing Settings.disable_capacity_planning`. Aucun document, aucun
# autre réglage. Sans `--appliquer`, il ne fait que lire.
#
# Sans effet sur ce qui existe : les fiches de travail déjà créées gardent leur
# créneau prévu ; les ordres lancés ENSUITE n'en reçoivent plus. La fin prévue
# d'un ordre reste calculée, et deux temps RÉELS qui se chevauchent sur un même
# poste restent refusés — ce qui est juste.
#
# Rejouable : un site déjà réglé est laissé tel quel, et dit.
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
    echo "  ./ops/regler-atelier.sh              lit, ne change rien"
    echo "  ./ops/regler-atelier.sh --appliquer  pose le réglage là où il manque"
    exit 2
    ;;
esac

if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTENEUR"; then
  echo "✘ Le conteneur $CONTENEUR ne tourne pas."
  echo "  Sur le serveur :  CONTENEUR=node-os-site-provisioner ./ops/regler-atelier.sh"
  exit 1
fi

if [ "$APPLIQUER" = "1" ]; then
  echo "═══ Réglage d'atelier — ÉCRITURE sur les sites de $CONTENEUR ═══"
else
  echo "═══ Réglage d'atelier — lecture seule ($CONTENEUR) ═══"
fi

# Le programme passe par l'entrée standard : rien d'autre ne peut y entrer, et
# aucun nom de site ne traverse une ligne de commande.
docker exec -i -e APPLIQUER="$APPLIQUER" "$CONTENEUR" \
  sh -c "cd '$BENCH/sites' && ../env/bin/python -" <<'PYTHON' 2>&1 | grep -v 'RuntimeWarning'
import os
import frappe
from frappe.utils import cint

appliquer = os.environ.get("APPLIQUER") == "1"
sites = sorted(d for d in os.listdir(".") if os.path.isfile(os.path.join(d, "site_config.json")))
bilan = {"deja": 0, "regle": 0, "a_regler": 0, "sans_erp": 0, "illisible": 0}

for site in sites:
    try:
        frappe.init(site=site, sites_path=".")
        frappe.connect()
        if "erpnext" not in frappe.get_installed_apps():
            bilan["sans_erp"] += 1
            print(f"  ·  {site} — sans ERPNext, laissé")
            continue
        if cint(frappe.db.get_single_value("Manufacturing Settings", "disable_capacity_planning")) == 1:
            bilan["deja"] += 1
            print(f"  ✓  {site} — déjà réglé")
            continue
        if not appliquer:
            bilan["a_regler"] += 1
            print(f"  →  {site} — à régler")
            continue
        frappe.db.set_single_value("Manufacturing Settings", "disable_capacity_planning", 1)
        frappe.db.commit()
        # Relu APRÈS l'écriture : c'est la base qui dit si le réglage y est.
        relu = cint(frappe.db.get_single_value("Manufacturing Settings", "disable_capacity_planning", cache=False))
        if relu == 1:
            bilan["regle"] += 1
            print(f"  ✔  {site} — réglé")
        else:
            bilan["illisible"] += 1
            print(f"  ✘  {site} — écrit, mais relu à {relu}")
    except Exception as erreur:  # un site en panne ne doit pas arrêter les autres
        bilan["illisible"] += 1
        print(f"  ✘  {site} — illisible ({type(erreur).__name__})")
    finally:
        try:
            frappe.destroy()
        except Exception:
            pass

print()
print(
    f"{len(sites)} site(s) : {bilan['deja']} déjà réglé(s), {bilan['regle']} réglé(s) maintenant, "
    f"{bilan['a_regler']} à régler, {bilan['sans_erp']} sans ERPNext, {bilan['illisible']} en échec."
)
if bilan["a_regler"]:
    print("Rien n'a été écrit. Pour poser le réglage :  ./ops/regler-atelier.sh --appliquer")
raise SystemExit(1 if bilan["illisible"] else 0)
PYTHON
