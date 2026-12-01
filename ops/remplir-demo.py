"""
remplir-demo.py — cinq ans d'activité FICTIVE dans l'espace de démonstration.

Lancé par `ops/remplir-demo.sh` DANS le bench (python du bench, `frappe.init`),
jamais à la main. Variables reçues :

  SITE        le site Frappe de l'espace de démo (refusé s'il ne commence pas par « demo »)
  DIRIGEANT   l'adresse du Dirigeant de l'espace : propriétaire des documents créés
  MODE        « remplir » (défaut) ou « remettre » (efface tout ce qui a été saisi, puis remplit)

── Ce que c'est ─────────────────────────────────────────────────────────────

Une entreprise d'usinage et d'agencement de Bayeux qui se sert de NØDE OS
depuis janvier 2021 : clients, fournisseurs, articles, devis → commandes →
factures → encaissements sur cinq ans, achats, CRM (pistes, affaires,
relances), salariés, congés et présences, atelier (postes, gammes,
nomenclatures, ordres de fabrication), projets et tâches.

Tout est INVENTÉ. Les noms d'entreprises ont été cherchés au registre des
entreprises (recherche-entreprises.api.gouv.fr, Calvados, 20/10/2026) : aucun
n'y figure à l'identique. Les adresses e-mail sont en `.example` : elles ne
peuvent appartenir à personne (RFC 2606).

Déterministe : le même tirage (graine 2021) donne les mêmes documents.

── Garde-fous ───────────────────────────────────────────────────────────────

  • refuse un site dont le nom ne commence pas par « demo » ;
  • refuse s'il trouve déjà plus de 40 devis (déjà rempli) — sauf MODE=remettre ;
  • « remettre » passe par l'outil d'ERPNext prévu pour ça (Transaction
    Deletion Record) pour les écritures, puis supprime les fiches créées ici.

Une transaction par grand bloc : un échec arrête le script, et ce qui précède
reste (relancer reprend : chaque fiche de base est créée « si absente »).
"""
import os
import random
import sys
from datetime import date, timedelta

import frappe
from frappe.utils import add_days, getdate

SITE = os.environ["SITE"]
DIRIGEANT = os.environ.get("DIRIGEANT", "")
MODE = os.environ.get("MODE", "remplir")
AUJOURDHUI = date.today()
DEBUT = date(2021, 1, 4)
R = random.Random(2021)


def dire(*a):
    print(*a, flush=True)


if not SITE.startswith("demo"):
    sys.exit(f"✘ {SITE} : ce script ne remplit qu'un site de DÉMONSTRATION (nom en « demo… »).")

frappe.init(site=SITE, sites_path=".")
frappe.connect()
frappe.set_user("Administrator")
frappe.local.lang = "fr"

societes = frappe.get_all("Company", pluck="name")
if len(societes) != 1:
    sys.exit(f"✘ {len(societes)} société(s) sur {SITE} : il en faut exactement une (la mise en place de l'ERP est-elle finie ?).")
SOC = societes[0]
ABBR = frappe.db.get_value("Company", SOC, "abbr")
if DIRIGEANT and not frappe.db.exists("User", DIRIGEANT):
    sys.exit(f"✘ {DIRIGEANT} n'est pas un compte de {SITE}.")
dire(f"Site {SITE} — société « {SOC} » ({ABBR}) — mode {MODE}")


# ══════════════════════════════════════════════════════════════════════════
# outils
# ══════════════════════════════════════════════════════════════════════════
def feuille(doctype, parent_racine, nom, **extra):
    """Un nœud NON groupe (ERPNext refuse un groupe sur un document)."""
    if not frappe.db.exists(doctype, nom):
        champ_parent = "parent_" + frappe.scrub(doctype)
        frappe.get_doc({"doctype": doctype, frappe.scrub(doctype) + "_name": nom, champ_parent: parent_racine, "is_group": 0, **extra}).insert()
    return nom


def si_absent(doctype, nom, data):
    if frappe.db.exists(doctype, nom):
        return nom
    d = frappe.get_doc({"doctype": doctype, **data})
    d.insert()
    return d.name


def ascii_(texte, n=18):
    import unicodedata
    t = unicodedata.normalize("NFD", texte.lower())
    return "".join(c for c in t if c.isascii() and c.isalnum())[:n]


def jours_ouvres(d):
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def compte(numero):
    return frappe.db.get_value("Account", {"company": SOC, "account_number": numero, "is_group": 0}, "name")


def modele_tva(doctype, titre):
    return frappe.db.get_value(doctype, {"company": SOC, "title": titre}, "name")


def lignes_taxes(doctype, modele):
    from erpnext.controllers.accounts_controller import get_taxes_and_charges
    return get_taxes_and_charges(doctype, modele) or []


# ══════════════════════════════════════════════════════════════════════════
# remettre à neuf
# ══════════════════════════════════════════════════════════════════════════
FICHES_CREEES = [
    # (doctype, filtre) — les fiches de base créées par ce script, effacées par « remettre »
    ("CRM Task", {}), ("FCRM Note", {}), ("CRM Deal", {}), ("CRM Lead", {}), ("CRM Organization", {}),
    ("Task", {}), ("Project", {}),
    ("Attendance", {}), ("Leave Application", {}), ("Leave Allocation", {}),
    ("Employee", {"company": SOC}),
    ("BOM", {"company": SOC}), ("Operation", {}), ("Workstation", {}),
    ("Item Price", {}), ("Item", {"item_group": ["in", ["Prestations", "Pièces fabriquées", "Matières premières"]]}),
    ("Contact", {}), ("Address", {}),
    ("Customer", {}), ("Supplier", {}), ("Payment Terms Template", {"name": "30 jours"}), ("Payment Term", {"name": "30 jours"}),
]


def remettre():
    dire("→ remise à neuf : écritures de la société (outil d'ERPNext)…")
    # Une remise précédente restée « en cours » bloquerait toute écriture : on la solde.
    for ancien in frappe.get_all("Transaction Deletion Record", filters={"company": SOC, "docstatus": 1, "status": ["in", ["Queued", "Running"]]}, pluck="name"):
        frappe.db.set_value("Transaction Deletion Record", ancien, "status", "Cancelled")
    frappe.db.commit()
    tdr = frappe.get_doc({"doctype": "Transaction Deletion Record", "company": SOC, "process_in_single_transaction": 1})
    tdr.insert()
    tdr.submit()
    # En une seule transaction, ici, plutôt qu'en tâches de fond enchaînées.
    tdr.reload()
    if tdr.status != "Completed":
        tdr.start_deletion_tasks()
    tdr.reload()
    frappe.db.commit()
    if tdr.status != "Completed":
        sys.exit(f"✘ La remise à neuf d'ERPNext ({tdr.name}) n'a pas abouti : état « {tdr.status} ». {(tdr.error_log or '')[:300]}")
    dire(f"   {tdr.name} : terminée")
    for doctype, filtre in FICHES_CREEES:
        noms = frappe.get_all(doctype, filters=filtre, pluck="name")
        for n in noms:
            try:
                d = frappe.get_doc(doctype, n)
                if d.docstatus == 1:
                    d.cancel()
                frappe.delete_doc(doctype, n, force=True, ignore_permissions=True, delete_permanently=True)
            except Exception as e:
                dire(f"   ! {doctype} {n} non effacé : {type(e).__name__} {str(e)[:120]}")
        frappe.db.commit()
        if noms:
            dire(f"   {doctype} : {len(noms)} effacé(s)")


if MODE == "remettre":
    remettre()
elif frappe.db.count("Quotation") > 40:
    sys.exit("✘ L'espace est déjà rempli (plus de 40 devis). Pour repartir de zéro : MODE=remettre.")


# ══════════════════════════════════════════════════════════════════════════
# 1. socle : exercices, groupes, unités, motifs, genres
# ══════════════════════════════════════════════════════════════════════════
dire("1. socle")
for an in range(2021, AUJOURDHUI.year + 1):
    nom = str(an)
    if not frappe.db.exists("Fiscal Year", nom):
        frappe.get_doc({"doctype": "Fiscal Year", "year": nom, "year_start_date": date(an, 1, 1), "year_end_date": date(an, 12, 31),
                        "companies": [{"company": SOC}]}).insert()
GROUPE_CLIENT = feuille("Customer Group", "All Customer Groups", "Professionnels")
TERRITOIRE = feuille("Territory", "All Territories", "Normandie")
GROUPE_FOURN = feuille("Supplier Group", "All Supplier Groups", "Fournisseurs de l'atelier")
GROUPE_PRESTA = feuille("Item Group", "All Item Groups", "Prestations")
GROUPE_FABRIQUE = feuille("Item Group", "All Item Groups", "Pièces fabriquées")
GROUPE_MATIERE = feuille("Item Group", "All Item Groups", "Matières premières")
for u in ("Heure", "Pièce", "Mètre", "Mètre carré", "Forfait"):
    if not frappe.db.exists("UOM", u):
        frappe.get_doc({"doctype": "UOM", "uom_name": u, "must_be_whole_number": 1 if u == "Pièce" else 0}).insert()
for motif in ("Prix trop élevé", "Délai trop long", "Projet abandonné par le client", "Choix d'un concurrent local"):
    si_absent("Quotation Lost Reason", motif, {"order_lost_reason": motif})
for g in ("Femme", "Homme"):
    si_absent("Gender", g, {"gender": g})
for liste, vente in (("Standard Selling", 1), ("Standard Buying", 0)):
    if not frappe.db.exists("Price List", liste):
        frappe.get_doc({"doctype": "Price List", "price_list_name": liste, "currency": "EUR", "enabled": 1,
                        "selling": vente, "buying": 1 - vente}).insert()
LISTE_VENTE = frappe.db.get_single_value("Selling Settings", "selling_price_list") or frappe.db.get_value("Price List", {"selling": 1, "enabled": 1}, "name")
LISTE_ACHAT = frappe.db.get_single_value("Buying Settings", "buying_price_list") or frappe.db.get_value("Price List", {"buying": 1, "enabled": 1}, "name")
TVA_VENTE = modele_tva("Sales Taxes and Charges Template", "TVA 20 %")
TVA_ACHAT = modele_tva("Purchase Taxes and Charges Template", "TVA 20 % déductible")
if not TVA_VENTE or not TVA_ACHAT:
    sys.exit("✘ Modèles de TVA absents : la mise en place de l'ERP n'est pas finie (invariants non joués).")
frappe.db.commit()


# ══════════════════════════════════════════════════════════════════════════
# 2. tiers et articles
# ══════════════════════════════════════════════════════════════════════════
dire("2. clients, fournisseurs, articles")
CLIENTS = [
    # (nom, ville, contact prénom, contact nom, poids dans le chiffre)
    ("Atelier du Pont", "Bayeux", "Camille", "Martin", 6), ("Garage Central", "Bayeux", "Julien", "Roussel", 4),
    ("Menuiserie Lefort", "Vire", "Pierre", "Lefort", 5), ("Cabinet Vasseur", "Caen", "Hélène", "Vasseur", 2),
    ("Boulangerie Moreau", "Port-en-Bessin", "Sophie", "Moreau", 1), ("Imprimerie Garnier", "Saint-Lô", "Marc", "Garnier", 3),
    ("Transports Leclerc", "Isigny-sur-Mer", "Nicolas", "Leclerc", 3), ("Cidrerie du Bessin", "Trévières", "Anne", "Lecoq", 2),
    ("Couverture Lemaître", "Balleroy", "Thierry", "Lemaître", 2), ("Bois et Panneaux du Bessin", "Le Molay-Littry", "Claire", "Hébert", 3),
    ("Laiterie de la Drôme normande", "Saint-Lô", "Éric", "Marie", 4), ("Serrurerie Hamelin", "Caen", "Lucas", "Hamelin", 2),
    ("Agencements Guérin", "Bayeux", "Manon", "Guérin", 3), ("Charpentes Duvallon", "Aunay-sur-Odon", "Olivier", "Duvallon", 2),
    ("Mairie de Saint-Exemple", "Saint-Exemple", "Isabelle", "Poulain", 1), ("Hôtel du Vieux Moulin", "Bayeux", "Paul", "Renard", 2),
    ("Mécanique Lebas", "Vire", "Yann", "Lebas", 4), ("Électricité Fontaine", "Caen", "Bruno", "Fontaine", 1),
]
FOURNISSEURS = [
    ("Aciers du Bocage", "Vire"), ("Inox Service Ouest", "Caen"), ("Visserie Bayeusaine", "Bayeux"),
    ("Bois du Cotentin", "Valognes"), ("Outillage Pro Normandie", "Caen"), ("Transports Hervieu", "Bayeux"),
    ("Énergies du Bessin", "Bayeux"), ("Abrasifs et Lubrifiants Morel", "Lisieux"),
]
if not frappe.db.exists("Payment Term", "30 jours"):
    frappe.get_doc({"doctype": "Payment Term", "payment_term_name": "30 jours", "invoice_portion": 100,
                    "due_date_based_on": "Day(s) after invoice date", "credit_days": 30}).insert()
if not frappe.db.exists("Payment Terms Template", "30 jours"):
    frappe.get_doc({"doctype": "Payment Terms Template", "template_name": "30 jours",
                    "terms": [{"payment_term": "30 jours", "invoice_portion": 100, "due_date_based_on": "Day(s) after invoice date", "credit_days": 30}]}).insert()
for nom, ville, prenom, nom_c, _ in CLIENTS:
    if not frappe.db.exists("Customer", nom):
        c = frappe.get_doc({"doctype": "Customer", "customer_name": nom, "customer_type": "Company", "customer_group": GROUPE_CLIENT,
                            "territory": TERRITOIRE, "default_currency": "EUR"}).insert()
        slug = ascii_(nom)
        courriel = f"{ascii_(prenom, 1)}.{slug}@exemple.example"
        ct = frappe.get_doc({"doctype": "Contact", "first_name": prenom, "last_name": nom_c, "company_name": nom,
                             "email_ids": [{"email_id": courriel, "is_primary": 1}],
                             "links": [{"link_doctype": "Customer", "link_name": c.name}]}).insert()
        # l'adresse sur la FICHE client : sans elle, l'assistant ne sait à qui écrire une relance
        frappe.db.set_value("Customer", c.name, {"customer_primary_contact": ct.name, "email_id": courriel, "payment_terms": "30 jours"})
        frappe.get_doc({"doctype": "Address", "address_title": nom, "address_type": "Billing", "address_line1": f"{R.randint(2, 48)} rue de l'Exemple",
                        "city": ville, "pincode": "14000", "country": "France", "links": [{"link_doctype": "Customer", "link_name": c.name}]}).insert()
for nom, ville in FOURNISSEURS:
    if not frappe.db.exists("Supplier", nom):
        frappe.get_doc({"doctype": "Supplier", "supplier_name": nom, "supplier_group": GROUPE_FOURN, "supplier_type": "Company"}).insert()

# Articles : prestations et pièces sur mesure (sans stock), pièces de série et matières (avec stock, pour l'atelier)
ARTICLES = [
    # code, désignation, groupe, unité, prix de vente, stocké, coût d'achat
    ("DEMO-ETUDE", "Étude et relevés", GROUPE_PRESTA, "Heure", 150, 0, 0),
    ("DEMO-POSE", "Pose sur site", GROUPE_PRESTA, "Heure", 95, 0, 0),
    ("DEMO-USINAGE", "Usinage à la demande", GROUPE_PRESTA, "Heure", 85, 0, 0),
    ("DEMO-DEPL", "Déplacement", GROUPE_PRESTA, "Forfait", 60, 0, 0),
    ("DEMO-AGENC", "Agencement sur mesure", GROUPE_PRESTA, "Forfait", 1800, 0, 0),
    ("DEMO-ESCALIER", "Escalier métallique sur mesure", GROUPE_PRESTA, "Forfait", 4200, 0, 0),
    ("DEMO-GARDECORPS", "Garde-corps acier", GROUPE_PRESTA, "Mètre", 280, 0, 0),
    ("DEMO-MAINT", "Contrat de maintenance annuel", GROUPE_PRESTA, "Forfait", 960, 0, 0),
    ("DEMO-BRIDE120", "Bride Ø120", GROUPE_FABRIQUE, "Pièce", 38, 1, 0),
    ("DEMO-SUPPORT", "Support moteur", GROUPE_FABRIQUE, "Pièce", 54, 1, 0),
    ("DEMO-AXE", "Axe de pompe", GROUPE_FABRIQUE, "Pièce", 46, 1, 0),
    ("DEMO-PLATINE", "Platine percée", GROUPE_FABRIQUE, "Pièce", 22, 1, 0),
    ("DEMO-ROND130", "Rond acier Ø130", GROUPE_MATIERE, "Pièce", 0, 1, 9.5),
    ("DEMO-TOLE10", "Tôle acier 10 mm", GROUPE_MATIERE, "Mètre carré", 0, 1, 48),
    ("DEMO-ROND40", "Rond inox Ø40", GROUPE_MATIERE, "Pièce", 0, 1, 14),
    ("DEMO-VISM8", "Vis CHC M8×25", GROUPE_MATIERE, "Pièce", 0, 1, 0.12),
]
for code, nom, groupe, unite, prix, stocke, cout in ARTICLES:
    if not frappe.db.exists("Item", code):
        frappe.get_doc({"doctype": "Item", "item_code": code, "item_name": nom, "description": nom, "item_group": groupe, "stock_uom": unite,
                        "is_stock_item": stocke, "include_item_in_manufacturing": 1 if groupe == GROUPE_MATIERE else 0,
                        "is_purchase_item": 1 if groupe == GROUPE_MATIERE else 0, "is_sales_item": 0 if groupe == GROUPE_MATIERE else 1,
                        "valuation_rate": cout or prix * 0.4, "standard_rate": prix or 0,
                        "lead_time_days": {"DEMO-ROND130": 6, "DEMO-TOLE10": 8, "DEMO-ROND40": 10, "DEMO-VISM8": 3}.get(code, 0),
                        "safety_stock": {"DEMO-ROND130": 20, "DEMO-VISM8": 200}.get(code, 0)}).insert()
    if prix and not frappe.db.exists("Item Price", {"item_code": code, "price_list": LISTE_VENTE}):
        frappe.get_doc({"doctype": "Item Price", "item_code": code, "price_list": LISTE_VENTE, "price_list_rate": prix}).insert()
    if cout and not frappe.db.exists("Item Price", {"item_code": code, "price_list": LISTE_ACHAT}):
        frappe.get_doc({"doctype": "Item Price", "item_code": code, "price_list": LISTE_ACHAT, "price_list_rate": cout}).insert()
frappe.db.commit()
PRIX = {a[0]: a[4] for a in ARTICLES}
COUT = {a[0]: a[6] for a in ARTICLES}


# ══════════════════════════════════════════════════════════════════════════
# 3. ventes : devis → commande → facture → encaissement, de 2021 à aujourd'hui
# ══════════════════════════════════════════════════════════════════════════
from erpnext.selling.doctype.quotation.quotation import make_sales_order
from erpnext.selling.doctype.sales_order.sales_order import make_sales_invoice
from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry

TAXES_VENTE = lignes_taxes("Sales Taxes and Charges Template", TVA_VENTE)
TAXES_ACHAT = lignes_taxes("Purchase Taxes and Charges Template", TVA_ACHAT)
POIDS = [c[4] for c in CLIENTS]
PANIERS = [
    [("DEMO-ETUDE", 4, 9), ("DEMO-POSE", 6, 16)],
    [("DEMO-AGENC", 1, 3), ("DEMO-POSE", 8, 20), ("DEMO-DEPL", 1, 2)],
    [("DEMO-USINAGE", 6, 30)],
    [("DEMO-ESCALIER", 1, 1), ("DEMO-POSE", 12, 18), ("DEMO-ETUDE", 3, 6)],
    [("DEMO-GARDECORPS", 6, 24), ("DEMO-POSE", 6, 12)],
    [("DEMO-MAINT", 1, 1)],
    [("DEMO-USINAGE", 4, 12), ("DEMO-DEPL", 1, 1)],
]


def lignes_au_hasard():
    lignes = []
    for code, mini, maxi in R.choice(PANIERS):
        remise = R.choice([0, 0, 0, 5, 6, 10])
        taux = round(PRIX[code] * (1 - remise / 100), 2)
        lignes.append({"item_code": code, "qty": R.randint(mini, maxi), "rate": taux, "price_list_rate": PRIX[code],
                       "discount_percentage": remise, "discount_amount": round(PRIX[code] - taux, 2)})
    return lignes


def devis(client, quand, lignes, envoyer=True):
    _DATE_DU_GESTE[0] = getdate(quand)
    q = frappe.get_doc({"doctype": "Quotation", "quotation_to": "Customer", "party_name": client, "company": SOC,
                        "transaction_date": quand, "valid_till": add_days(quand, 30), "selling_price_list": LISTE_VENTE,
                        "currency": "EUR", "conversion_rate": 1, "order_type": "Sales", "payment_terms_template": "30 jours",
                        "items": lignes, "taxes_and_charges": TVA_VENTE, "taxes": TAXES_VENTE})
    q.insert()
    if envoyer:
        q.submit()
    return q


import erpnext.selling.doctype.quotation.quotation as _module_devis
_DATE_DU_GESTE = [AUJOURDHUI]
# ERPNext compare la validité du devis à la date RÉELLE du jour : pour rejouer
# cinq ans d'historique, la conversion se fait « à la date de la commande ».
_module_devis.nowdate = lambda: str(_DATE_DU_GESTE[0])
# Même raison pour la NUMÉROTATION : « ACC-SINV-.YYYY.- » prend l'année du jour où
# la pièce est créée ; une facture de 2021 doit porter 2021.
import frappe.model.naming as _naming
from datetime import datetime as _dt
_naming.now_datetime = lambda: _dt.combine(_DATE_DU_GESTE[0], _dt.min.time())


def vendre(q, quand, payer_le=None, echeance_jours=30):
    _DATE_DU_GESTE[0] = getdate(quand)
    so = make_sales_order(q.name)
    so.transaction_date = quand
    so.delivery_date = add_days(quand, 21)
    for l in so.items:
        l.delivery_date = so.delivery_date
    so.insert()
    so.submit()
    fa_le = add_days(so.delivery_date, R.randint(0, 6))
    if getdate(fa_le) >= AUJOURDHUI:                     # pas encore livrée : la commande reste « à facturer »
        return None
    _DATE_DU_GESTE[0] = getdate(fa_le)
    si = make_sales_invoice(so.name)
    si.set_posting_time = 1
    si.posting_date = fa_le
    si.due_date = add_days(fa_le, echeance_jours)
    for s in si.payment_schedule or []:
        s.due_date = si.due_date
    si.insert()
    si.submit()
    if payer_le:
        _DATE_DU_GESTE[0] = getdate(payer_le)
        reste = frappe.db.get_value("Sales Invoice", si.name, "outstanding_amount")   # relu : en mémoire il vaut encore 0
        pe = get_payment_entry("Sales Invoice", si.name, party_amount=reste)
        pe.paid_amount = pe.received_amount = reste
        pe.posting_date = payer_le
        pe.reference_no = f"VIR-{si.name[-5:]}"
        pe.reference_date = payer_le
        pe.insert()
        pe.submit()
    return si


nb = {"devis": 0, "factures": 0, "perdus": 0, "ouverts": 0, "impayees": 0}
mois = date(DEBUT.year, DEBUT.month, 1)
while mois <= AUJOURDHUI:
    croissance = 1 + (mois.year - 2021) * 0.25           # l'entreprise grandit
    for _ in range(max(2, round(R.uniform(2.5, 4.5) * croissance))):
        quand = jours_ouvres(mois + timedelta(days=R.randint(0, 26)))
        if quand > AUJOURDHUI - timedelta(days=3):
            continue
        client = R.choices(CLIENTS, weights=POIDS)[0][0]
        age = (AUJOURDHUI - quand).days
        q = devis(client, quand, lignes_au_hasard())
        nb["devis"] += 1
        tirage = R.random()
        if age < 40 and tirage < 0.6:                    # devis récents encore en attente
            nb["ouverts"] += 1
            continue
        if tirage < 0.22:                                # perdus
            q = frappe.get_doc("Quotation", q.name)       # relu : l'objet en mémoire garde des flottants non arrondis
            q.declare_enquiry_lost([{"lost_reason": R.choice(["Prix trop élevé", "Délai trop long", "Projet abandonné par le client", "Choix d'un concurrent local"])}], [], "")
            nb["perdus"] += 1
            continue
        cde = add_days(quand, R.randint(3, 15))
        if getdate(cde) > AUJOURDHUI:
            continue
        paye = add_days(cde, R.randint(30, 70))
        if getdate(paye) > AUJOURDHUI - timedelta(days=2) or R.random() < 0.03:
            paye = None
            nb["impayees"] += 1
        if vendre(q, cde, paye):
            nb["factures"] += 1
    frappe.db.commit()
    if mois.month == 12:
        dire(f"   {mois.year} : {nb}")
    mois = date(mois.year + (mois.month == 12), mois.month % 12 + 1, 1)

# Le devis du film : Atelier du Pont, 2 223,00 € TTC, envoyé, en attente
devis("Atelier du Pont", jours_ouvres(AUJOURDHUI - timedelta(days=9)), [
    {"item_code": "DEMO-ETUDE", "qty": 7, "rate": 150, "price_list_rate": 150, "discount_percentage": 0},
    {"item_code": "DEMO-POSE", "qty": 9, "rate": 89.3, "price_list_rate": 95, "discount_percentage": 6, "discount_amount": 5.7}])
# Deux brouillons en cours de rédaction
for client in ("Cabinet Vasseur", "Hôtel du Vieux Moulin"):
    devis(client, jours_ouvres(AUJOURDHUI - timedelta(days=1)), lignes_au_hasard(), envoyer=False)
frappe.db.commit()
dire(f"   ventes : {nb}")


# ══════════════════════════════════════════════════════════════════════════
# 4. achats : une à trois factures fournisseur par mois, réglées
# ══════════════════════════════════════════════════════════════════════════
dire("4. achats")
ACHATS = {"Aciers du Bocage": ("DEMO-ROND130", 20, 80), "Inox Service Ouest": ("DEMO-ROND40", 10, 40), "Visserie Bayeusaine": ("DEMO-VISM8", 500, 2000),
          "Bois du Cotentin": ("DEMO-TOLE10", 4, 15)}
n_achats = 0
mois = date(DEBUT.year, DEBUT.month, 1)
while mois <= AUJOURDHUI:
    for fournisseur in R.sample(list(ACHATS), R.randint(1, 3)):
        quand = jours_ouvres(mois + timedelta(days=R.randint(1, 25)))
        if quand > AUJOURDHUI:
            continue
        code, mini, maxi = ACHATS[fournisseur]
        _DATE_DU_GESTE[0] = quand
        pi = frappe.get_doc({"doctype": "Purchase Invoice", "supplier": fournisseur, "company": SOC, "set_posting_time": 1,
                             "posting_date": quand, "bill_no": f"F{quand:%y%m}-{R.randint(100, 999)}", "bill_date": quand,
                             "due_date": add_days(quand, 45), "buying_price_list": LISTE_ACHAT, "currency": "EUR", "conversion_rate": 1,
                             "update_stock": 0, "items": [{"item_code": code, "qty": R.randint(mini, maxi), "rate": COUT[code], "price_list_rate": COUT[code]}],
                             "taxes_and_charges": TVA_ACHAT, "taxes": TAXES_ACHAT})
        pi.insert()
        pi.submit()
        regle = add_days(quand, R.randint(25, 45))
        if getdate(regle) < AUJOURDHUI:
            _DATE_DU_GESTE[0] = getdate(regle)
            reste = frappe.db.get_value("Purchase Invoice", pi.name, "outstanding_amount")
            if not reste:
                sys.exit(f"✘ {pi.name} : rien à régler (total {pi.grand_total})")
            pe = get_payment_entry("Purchase Invoice", pi.name, party_amount=reste)
            pe.paid_amount = pe.received_amount = reste
            pe.posting_date = regle
            pe.reference_no = f"VIR-{pi.name[-5:]}"
            pe.reference_date = regle
            pe.insert()
            pe.submit()
        n_achats += 1
    frappe.db.commit()
    mois = date(mois.year + (mois.month == 12), mois.month % 12 + 1, 1)
dire(f"   {n_achats} factures d'achat")


# ══════════════════════════════════════════════════════════════════════════
# 5. atelier : postes, opérations, nomenclatures, stock, ordres de fabrication
# ══════════════════════════════════════════════════════════════════════════
_DATE_DU_GESTE[0] = AUJOURDHUI
dire("5. atelier")
POSTES = [("Tour CN", 65, 1), ("Fraiseuse 5 axes", 85, 1), ("Perceuse à colonne", 40, 2), ("Poste de soudure", 55, 2), ("Contrôle", 50, 1)]
for nom, taux, capa in POSTES:
    if not frappe.db.exists("Workstation", nom):
        frappe.get_doc({"doctype": "Workstation", "workstation_name": nom, "hour_rate_labour": taux, "production_capacity": capa,
                        "working_hours": [{"start_time": "08:00:00", "end_time": "12:00:00", "enabled": 1},
                                          {"start_time": "13:30:00", "end_time": "17:30:00", "enabled": 1}]}).insert()
OPERATIONS = {"Tournage": "Tour CN", "Fraisage": "Fraiseuse 5 axes", "Perçage": "Perceuse à colonne", "Soudure": "Poste de soudure", "Contrôle": "Contrôle"}
for op, poste in OPERATIONS.items():
    si_absent("Operation", op, {"name": op, "workstation": poste})
NOMENCLATURES = {
    "DEMO-BRIDE120": ([("DEMO-ROND130", 1)], [("Tournage", 30), ("Perçage", 15), ("Contrôle", 5)]),
    "DEMO-SUPPORT": ([("DEMO-TOLE10", 0.5), ("DEMO-VISM8", 4)], [("Fraisage", 20), ("Perçage", 8), ("Contrôle", 4)]),
    "DEMO-AXE": ([("DEMO-ROND40", 1)], [("Tournage", 25), ("Contrôle", 3)]),
    "DEMO-PLATINE": ([("DEMO-TOLE10", 0.25)], [("Fraisage", 9), ("Perçage", 6)]),
}
for article, (composants, gamme) in NOMENCLATURES.items():
    if not frappe.db.exists("BOM", {"item": article, "is_default": 1, "docstatus": 1}):
        b = frappe.get_doc({"doctype": "BOM", "item": article, "company": SOC, "quantity": 1, "is_active": 1, "is_default": 1,
                            "rm_cost_as_per": "Valuation Rate", "with_operations": 1,
                            "items": [{"item_code": c, "qty": q} for c, q in composants],
                            "operations": [{"operation": o, "workstation": OPERATIONS[o], "time_in_mins": m} for o, m in gamme]})
        b.insert()
        b.submit()
def entrepot(*noms):
    for n in noms:                                        # selon la langue du site à la création de la société
        e = frappe.db.get_value("Warehouse", {"company": SOC, "warehouse_name": n, "is_group": 0}, "name")
        if e:
            return e
    sys.exit(f"✘ Entrepôt introuvable : {noms}")


MAGASIN = entrepot("Stores", "Magasins")
EN_COURS = entrepot("Work In Progress", "Travaux en cours")
PRODUITS = entrepot("Finished Goods", "Produits finis")
# Le stock de matière, reçu le mois dernier
se = frappe.get_doc({"doctype": "Stock Entry", "stock_entry_type": "Material Receipt", "company": SOC, "set_posting_time": 1,
                     "posting_date": jours_ouvres(AUJOURDHUI - timedelta(days=24)),
                     "items": [{"item_code": c, "qty": q, "t_warehouse": MAGASIN, "basic_rate": r} for c, q, r in
                               (("DEMO-ROND130", 100, 9.5), ("DEMO-TOLE10", 110, 48), ("DEMO-ROND40", 30, 14), ("DEMO-VISM8", 1500, 0.12))]})
se.insert()
se.submit()
# Les commandes en cours de l'atelier, et leurs ordres de fabrication
from erpnext.manufacturing.doctype.work_order.work_order import make_stock_entry as sortie_pour_fabrication
COMMANDES_ATELIER = [
    ("Atelier du Pont", "DEMO-BRIDE120", 40, -7, 4), ("Garage Central", "DEMO-SUPPORT", 120, 0, 17),
    ("Menuiserie Lefort", "DEMO-AXE", 60, 7, 24), ("Mécanique Lebas", "DEMO-PLATINE", 200, 13, 31),
    ("Laiterie de la Drôme normande", "DEMO-BRIDE120", 30, 20, 35),
]
for i, (client, article, qte, debut, livraison) in enumerate(COMMANDES_ATELIER):
    cde_le = jours_ouvres(AUJOURDHUI - timedelta(days=20 - i))
    so = frappe.get_doc({"doctype": "Sales Order", "customer": client, "company": SOC, "transaction_date": cde_le,
                         "delivery_date": add_days(AUJOURDHUI, livraison), "selling_price_list": LISTE_VENTE, "currency": "EUR",
                         "conversion_rate": 1, "order_type": "Sales", "set_warehouse": PRODUITS,
                         "items": [{"item_code": article, "qty": qte, "delivery_date": add_days(AUJOURDHUI, livraison), "warehouse": PRODUITS}],
                         "taxes_and_charges": TVA_VENTE, "taxes": TAXES_VENTE})
    so.insert()
    so.submit()
    wo = frappe.get_doc({"doctype": "Work Order", "production_item": article, "bom_no": frappe.db.get_value("BOM", {"item": article, "is_default": 1}),
                         "qty": qte, "company": SOC, "sales_order": so.name, "planned_start_date": f"{add_days(AUJOURDHUI, debut)} 08:00:00",
                         "expected_delivery_date": add_days(AUJOURDHUI, livraison - 2), "wip_warehouse": EN_COURS, "fg_warehouse": PRODUITS,
                         "source_warehouse": MAGASIN, "use_multi_level_bom": 0})
    wo.set_work_order_operations()                        # la gamme de la nomenclature : sans elle, aucune charge au pilotage
    wo.get_items_and_operations_from_bom() if not wo.required_items else None
    wo.insert()
    wo.submit()
    if debut <= 0:                                        # déjà lancé : la matière est partie à l'atelier
        st = frappe.get_doc(sortie_pour_fabrication(wo.name, "Material Transfer for Manufacture", qte))
        st.posting_date = add_days(AUJOURDHUI, debut)
        st.set_posting_time = 1
        st.insert()
        st.submit()
frappe.db.commit()


# ══════════════════════════════════════════════════════════════════════════
# 6. RH : salariés, droits à congés, congés sur cinq ans, présences récentes
# ══════════════════════════════════════════════════════════════════════════
dire("6. RH")
LISTE_FERIES = frappe.db.get_value("Company", SOC, "default_holiday_list")
SALARIES = [
    ("Claire", "Martin", "Femme", "Chargée d'affaires", "Commercial", date(2020, 2, 3), date(1988, 5, 14)),
    ("Karim", "Benali", "Homme", "Chef d'atelier", "Production", date(2019, 9, 16), date(1981, 11, 2)),
    ("Léa", "Fontaine", "Femme", "Assistante de gestion", "Administration", date(2021, 1, 11), date(1994, 2, 23)),
    ("Thomas", "Roux", "Homme", "Opérateur sur commande numérique", "Production", date(2022, 7, 1), date(1999, 8, 9)),
    ("Inès", "Lemaire", "Femme", "Dessinatrice projeteuse", "Bureau d'études", date(2021, 3, 1), date(1992, 4, 30)),
    ("Hugo", "Lebrun", "Homme", "Soudeur", "Production", date(2023, 2, 6), date(1996, 12, 1)),
    ("Sarah", "Petit", "Femme", "Poseuse", "Chantiers", date(2022, 4, 4), date(1990, 6, 17)),
    ("Antoine", "Girard", "Homme", "Apprenti usineur", "Production", date(2025, 9, 1), date(2007, 3, 21)),
]
TYPES_CONGE = [("Congés payés", 25), ("RTT", 10), ("Récupération", 0)]
for t, maxi in TYPES_CONGE:
    si_absent("Leave Type", t, {"leave_type_name": t, "max_leaves_allowed": maxi, "is_lwp": 0, "allow_negative": 1})
RACINE_SERVICES = frappe.db.get_value("Department", {"is_group": 1, "parent_department": ["in", ["", None]]}, "name") \
    or frappe.db.get_value("Department", {"is_group": 1}, "name")
employes = []
for prenom, nom, genre, poste, service, entree, naissance in SALARIES:
    si_absent("Designation", poste, {"designation_name": poste})
    dep = frappe.db.get_value("Department", {"department_name": service, "company": SOC}, "name")
    if not dep:
        dep = frappe.get_doc({"doctype": "Department", "department_name": service, "company": SOC, "parent_department": RACINE_SERVICES}).insert().name
    e = frappe.db.get_value("Employee", {"first_name": prenom, "last_name": nom, "company": SOC}, "name")
    if not e:
        e = frappe.get_doc({"doctype": "Employee", "first_name": prenom, "last_name": nom, "gender": genre, "date_of_birth": naissance,
                            "date_of_joining": entree, "company": SOC, "designation": poste, "department": dep, "status": "Active",
                            "holiday_list": LISTE_FERIES, "company_email": f"{ascii_(prenom)}.{ascii_(nom)}@menuiserie.example"}).insert().name
    employes.append((e, entree))
frappe.db.commit()
n_conges = 0
for e, entree in employes:
    for an in range(max(2021, entree.year), AUJOURDHUI.year + 1):
        debut_an, fin_an = max(date(an, 1, 1), entree), date(an, 12, 31)
        if not frappe.db.exists("Leave Allocation", {"employee": e, "leave_type": "Congés payés", "from_date": debut_an}):
            frappe.get_doc({"doctype": "Leave Allocation", "employee": e, "leave_type": "Congés payés", "from_date": debut_an,
                            "to_date": fin_an, "new_leaves_allocated": 25}).insert().submit()
        # l'été, une semaine à Noël ou au printemps, parfois une récupération
        for (m, j, duree) in ((R.choice([7, 8]), R.randint(1, 15), R.choice([10, 15])), (R.choice([4, 12]), R.randint(1, 18), 5)):
            debut = jours_ouvres(date(an, m, j))
            fin = debut + timedelta(days=duree - 1)
            if debut < entree or fin > date(an, 12, 31):
                continue
            futur = debut > AUJOURDHUI
            if futur and debut > AUJOURDHUI + timedelta(days=75):
                continue
            la = frappe.get_doc({"doctype": "Leave Application", "employee": e, "leave_type": "Congés payés", "from_date": debut,
                                 "to_date": fin, "status": "Open" if futur and R.random() < 0.5 else "Approved",
                                 "posting_date": add_days(debut, -30), "description": "Congés"})
            try:
                la.insert()
                if la.status == "Approved":
                    la.submit()
                n_conges += 1
            except Exception as ex:                       # chevauchement, solde : on passe
                frappe.db.rollback()
                dire(f"   (congé ignoré : {type(ex).__name__})")
    frappe.db.commit()
# Présences des vingt derniers jours ouvrés
jour, n_pres = AUJOURDHUI - timedelta(days=28), 0
while jour < AUJOURDHUI:
    if jour.weekday() < 5:
        for e, entree in employes:
            if not frappe.db.exists("Attendance", {"employee": e, "attendance_date": jour, "docstatus": ["<", 2]}):
                try:
                    frappe.get_doc({"doctype": "Attendance", "employee": e, "attendance_date": jour, "status": "Present", "company": SOC}).insert().submit()
                    n_pres += 1
                except Exception:
                    frappe.db.rollback()                  # jour de congé : pas de présence
    jour += timedelta(days=1)
frappe.db.commit()
dire(f"   {len(employes)} salariés, {n_conges} congés, {n_pres} présences")


# ══════════════════════════════════════════════════════════════════════════
# 7. projets et tâches
# ══════════════════════════════════════════════════════════════════════════
dire("7. projets")
PROJETS = [
    ("Atelier du Pont — agencement", "Atelier du Pont", -16, [("Étude et relevés", -16, -7, 100), ("Commande matière", -6, -1, 100),
                                                          ("Fabrication", -2, 17, 55), ("Pose sur site", 20, 29, 0), ("Réception client", 31, 31, 0)]),
    ("Garage Central — mezzanine", "Garage Central", 1, [("Relevés", 1, 10, 20), ("Plans d'exécution", 13, 24, 0), ("Fabrication", 27, 45, 0), ("Pose", 48, 55, 0)]),
    ("Hôtel du Vieux Moulin — escalier", "Hôtel du Vieux Moulin", -60, [("Étude", -60, -50, 100), ("Fabrication", -48, -25, 100), ("Pose", -22, -15, 100)]),
    ("Mairie de Saint-Exemple — garde-corps", "Mairie de Saint-Exemple", -400, [("Étude", -400, -390, 100), ("Fabrication", -385, -360, 100), ("Pose", -355, -348, 100)]),
]
for nom, client, debut, taches in PROJETS:
    if frappe.db.exists("Project", {"project_name": nom}):
        continue
    fini = all(t[3] == 100 for t in taches)
    p = frappe.get_doc({"doctype": "Project", "project_name": nom, "company": SOC, "customer": client, "status": "Completed" if fini else "Open",
                        "expected_start_date": add_days(AUJOURDHUI, debut), "expected_end_date": add_days(AUJOURDHUI, max(t[2] for t in taches)),
                        "percent_complete_method": "Task Progress"}).insert()
    for sujet, d0, d1, avancement in taches:
        frappe.get_doc({"doctype": "Task", "subject": sujet, "project": p.name, "exp_start_date": add_days(AUJOURDHUI, d0),
                        "exp_end_date": add_days(AUJOURDHUI, d1), "progress": avancement, "is_milestone": 1 if d0 == d1 else 0,
                        "status": "Completed" if avancement == 100 else ("Working" if avancement else "Open")}).insert()
frappe.db.commit()


# ══════════════════════════════════════════════════════════════════════════
# 8. CRM : entreprises, pistes, affaires, relances, notes
# ══════════════════════════════════════════════════════════════════════════
dire("8. CRM")
PROSPECTS = [
    ("Ferronnerie Lanièce", "Caen"), ("Cave du Bessin", "Bayeux"), ("Menuiserie Aubert", "Vire"), ("Garage des Remparts Sud", "Bayeux"),
    ("Brasserie de la Seulles", "Creully"), ("Ateliers Marchand", "Lisieux"), ("Clinique vétérinaire du Bocage", "Vire"),
    ("Pépinières Osmont", "Isigny-sur-Mer"), ("SARL Vautier Métal", "Caen"), ("Boucherie Lepetit", "Bayeux"),
    ("École de voile d'Arromanches-Exemple", "Arromanches"), ("Camping des Dunes-Exemple", "Courseulles"),
]
STATUTS_PISTE = ["New", "Contacted", "Nurture", "Qualified", "Unqualified", "New", "Contacted", "Qualified"]
PRENOMS = ["Julie", "Benoît", "Nadia", "Romain", "Élodie", "Franck", "Aurélie", "Mathieu", "Céline", "Damien", "Laure", "Kevin"]
if not frappe.db.exists("CRM Lost Reason", "Prix trop élevé"):
    frappe.get_doc({"doctype": "CRM Lost Reason", "lost_reason": "Prix trop élevé"}).insert()
if not frappe.db.exists("CRM Lost Reason", "Pas de besoin pour l'instant"):
    frappe.get_doc({"doctype": "CRM Lost Reason", "lost_reason": "Pas de besoin pour l'instant"}).insert()
for i, (org, ville) in enumerate(PROSPECTS):
    if not frappe.db.exists("CRM Organization", org):
        frappe.get_doc({"doctype": "CRM Organization", "organization_name": org}).insert()
    if not frappe.db.exists("CRM Lead", {"organization": org}):
        prenom = PRENOMS[i % len(PRENOMS)]
        frappe.get_doc({"doctype": "CRM Lead", "first_name": prenom, "last_name": "Exemple", "organization": org,
                        "email": f"{ascii_(prenom)}@{ascii_(org, 16)}.example",
                        "status": STATUTS_PISTE[i % len(STATUTS_PISTE)], "lead_owner": DIRIGEANT or None,
                        "lost_reason": "Pas de besoin pour l'instant"}).insert()
for nom, *_ in CLIENTS:
    if not frappe.db.exists("CRM Organization", nom):
        frappe.get_doc({"doctype": "CRM Organization", "organization_name": nom}).insert()
AFFAIRES = [
    ("Menuiserie Lefort", "Qualification", 6400, 41, "Rappeler après le salon"), ("Garage Central", "Qualification", 2900, 56, "Visite de l'atelier"),
    ("Atelier du Pont", "Proposal/Quotation", 12500, 16, "Devis envoyé, relancer jeudi"), ("Cabinet Vasseur", "Negotiation", 8940, 8, "Remise à discuter"),
    ("Boulangerie Moreau", "Ready to Close", 3150, 6, "Signature prévue lundi"), ("Ferronnerie Lanièce", "Demo/Making", 4800, 30, "Démonstration le 5"),
    ("Brasserie de la Seulles", "Proposal/Quotation", 15800, 25, "Envoyer variante inox"), ("Imprimerie Garnier", "Won", 5200, -18, ""),
    ("Transports Leclerc", "Won", 9600, -40, ""), ("Cidrerie du Bessin", "Lost", 3900, -25, ""),
]
for org, statut, montant, dans, etape in AFFAIRES:
    if frappe.db.exists("CRM Deal", {"organization": org, "status": statut}):
        continue
    d = frappe.get_doc({"doctype": "CRM Deal", "organization": org, "status": statut, "deal_value": montant, "expected_deal_value": montant,
                        "expected_closure_date": add_days(AUJOURDHUI, dans), "next_step": etape, "deal_owner": DIRIGEANT or None,
                        "probability": {"Qualification": 25, "Demo/Making": 40, "Proposal/Quotation": 60, "Negotiation": 70, "Ready to Close": 90, "Won": 100, "Lost": 0}[statut]})
    if statut == "Lost":
        d.lost_reason = "Prix trop élevé"
    d.flags.ignore_mandatory = True
    d.insert()
    if etape:
        frappe.get_doc({"doctype": "CRM Task", "title": etape, "status": "Todo", "priority": "High" if dans < 10 else "Medium",
                        "due_date": add_days(AUJOURDHUI, max(1, min(dans, 10))), "reference_doctype": "CRM Deal", "reference_docname": d.name,
                        "assigned_to": DIRIGEANT or None}).insert()
        frappe.get_doc({"doctype": "FCRM Note", "title": "Échange", "content": f"<p>{etape}. Interlocuteur intéressé, budget validé.</p>",
                        "reference_doctype": "CRM Deal", "reference_docname": d.name}).insert()
frappe.db.commit()


# ══════════════════════════════════════════════════════════════════════════
# 9. des articles nommés comme on les dit : « Étude et relevés », pas « DEMO-ETUDE »
#    (les codes servent pendant le remplissage ; renommer met à jour chaque pièce liée)
# ══════════════════════════════════════════════════════════════════════════
for code, nom in frappe.get_all("Item", filters={"item_code": ["like", "DEMO-%"]}, fields=["name", "item_name"], as_list=True):
    frappe.rename_doc("Item", code, nom, force=True)
    frappe.db.commit()


# ══════════════════════════════════════════════════════════════════════════
# 10. propriétaire : le Dirigeant de l'espace, pas « Administrator »
# ══════════════════════════════════════════════════════════════════════════
if DIRIGEANT:
    for dt in ("Quotation", "Sales Order", "Sales Invoice", "Payment Entry", "Purchase Invoice", "Customer", "Supplier", "Item",
               "CRM Lead", "CRM Deal", "CRM Organization", "CRM Task", "FCRM Note", "Project", "Task", "Employee", "Leave Application",
               "Work Order", "BOM", "Stock Entry", "Contact", "Address"):
        frappe.db.sql(f"UPDATE `tab{dt}` SET owner=%s, modified_by=%s WHERE owner='Administrator'", (DIRIGEANT, DIRIGEANT))
    frappe.db.commit()

dire("REMPLISSAGE_OK")
dire({dt: frappe.db.count(dt) for dt in ("Customer", "Quotation", "Sales Invoice", "Payment Entry", "Purchase Invoice", "Work Order",
                                          "Employee", "Leave Application", "Attendance", "Project", "Task", "CRM Lead", "CRM Deal")})
frappe.destroy()
