# -*- coding: utf-8 -*-
"""
Pont entre un essai du launcher et le Frappe du POSTE.

Lancé DANS le bench, par `scripts/essai-atelier-frappe.mts` :

    docker exec -i <conteneur> sh -c 'cd sites && ../env/bin/python -u -c "$PONT"'

── Ce qu'il est ─────────────────────────────────────────────────────────────

Un essai qui passe par l'API de Frappe valide de VRAIS documents : un mouvement
de stock validé laisse des écritures comptables, une corbeille, des compteurs
avancés. On peut les retirer après coup ; on ne retire jamais tout.

Ce pont fait autrement : il tient UNE transaction ouverte, y rejoue chaque
requête du navigateur avec les fonctions mêmes que Frappe appelle pour elle
(`frappe/api/v1.py`, `frappe.handler.execute_cmd`), et ANNULE tout en sortant.
Rien n'est jamais enregistré sur le site.

── Ce qu'il mime, requête par requête ───────────────────────────────────────

    POST   /api/resource/<type>          frappe.new_doc(type, **données).insert()
    GET    /api/resource/<type>/<nom>    get_doc, droit de lecture, champs permis
    PUT    /api/resource/<type>/<nom>    get_doc(for_update), update, save
    DELETE /api/resource/<type>/<nom>    frappe.delete_doc(ignore_missing=False)
    GET    /api/resource/<type>?…        frappe.client.get_list
    …      /api/method/<chemin>          frappe.handler.execute_cmd — avec son
                                         contrôle de liste blanche

Chaque requête a son POINT DE REPRISE : refusée, ce qu'elle avait commencé à
écrire est défait, comme le fait un vrai serveur. Sans cela une validation
refusée dans `on_submit` laisserait le document « validé » dans la transaction
(mesuré le 13/10/2026 : toute la suite d'un essai en était faussée).

── Ce qu'il ne prouve pas ───────────────────────────────────────────────────

Ni le réseau, ni Caddy, ni le jeton CSRF, ni la session : la personne est posée
par `frappe.set_user`. Ce qui est prouvé : ce que Frappe ACCEPTE de nos charges,
avec les droits de cette personne, et ce qu'il en fait.

Protocole : une commande JSON par ligne sur l'entrée ; une réponse JSON par
ligne sur la sortie, précédée de « @@ » (Frappe écrit parfois sur la sortie).
"""
import json
import os
import sys

import frappe
import frappe.client
import frappe.handler
from frappe.model.document import Document
from frappe.utils import cint

frappe.init(site=os.environ["SITE"], sites_path=".")
frappe.connect()


class Requete:
    """Ce que `frappe.handler` lit d'une requête : son verbe."""

    def __init__(self, verbe):
        self.method = verbe


def en_json(valeur):
    """Ce que le navigateur recevrait : du JSON, dates comprises."""
    # ⚠️  `isinstance`, pas `hasattr` : un `frappe._dict` répond « oui » à
    #     n'importe quel attribut (il rend None), et `None()` casse.
    if isinstance(valeur, Document):
        valeur = valeur.as_dict()
    return json.loads(frappe.as_json(valeur))


def oublier():
    """Ce que ce processus garde en mémoire d'un document que l'on vient de défaire."""
    if hasattr(frappe.db, "value_cache"):
        frappe.db.value_cache = {}
    if hasattr(frappe.local, "document_cache"):
        frappe.local.document_cache = {}


def statut_de(erreur):
    if isinstance(erreur, frappe.PermissionError):
        return 403
    if isinstance(erreur, frappe.DoesNotExistError):
        return 404
    if isinstance(erreur, frappe.ValidationError):
        return 417
    return 500


def traiter(c):
    quoi = c["c"]

    if quoi == "utilisateur":
        frappe.set_user(c["email"])
        return frappe.session.user

    if quoi == "roles":
        # Les rôles d'un compte, le temps de l'essai — posés par l'administrateur,
        # défaits avec le reste. `rendre` : seulement les lire.
        moi = frappe.session.user
        frappe.set_user("Administrator")
        try:
            if not c.get("rendre"):
                compte = frappe.get_doc("User", c["email"])
                compte.set("roles", [])
                compte.add_roles(*c["roles"])
            frappe.clear_cache(user=c["email"])
            return sorted(r for r in frappe.get_roles(c["email"]) if r not in ("All", "Guest", "Desk User"))
        finally:
            frappe.set_user(moi)

    if quoi == "planification":
        # Le réglage d'atelier du site : la planification à capacité finie
        # d'ERPNext. Lu — ou posé LE TEMPS DE L'ESSAI, pour rejouer l'atelier dans
        # l'état d'un site qui n'a pas encore reçu `ops/regler-atelier.sh`. Défait
        # avec le reste.
        if "active" in c:
            frappe.db.set_single_value("Manufacturing Settings", "disable_capacity_planning", 0 if c["active"] else 1)
        return not cint(frappe.db.get_single_value("Manufacturing Settings", "disable_capacity_planning", cache=False))

    if quoi == "sans_commit":
        # ⚠️  HRMS VALIDE LA TRANSACTION EN PLEIN CALCUL : `ShiftType._process`
        #     appelle `frappe.db.commit()` après les pointages, puis après chaque
        #     lot d'absences (lu le 19/10/2026, hrms 15.63). Sans ceci, « Convertir
        #     maintenant » enregistrerait pour de bon l'essai sur le site. Le
        #     `commit` devient muet jusqu'à la fin : tout reste annulable, et la
        #     comparaison des tables le contrôle.
        frappe.db.commit = lambda *a, **k: None
        return "commit neutralisé"

    if quoi == "existe":
        return bool(frappe.db.exists(c["doctype"], c["nom"]))

    if quoi == "lire":
        doc = frappe.get_doc(c["doctype"], c["nom"])
        if not doc.has_permission("read"):
            raise frappe.PermissionError
        doc.apply_fieldlevel_read_permissions()
        return doc

    if quoi == "creer":
        donnees = dict(c["donnees"])
        donnees.pop("doctype", None)
        return frappe.new_doc(c["doctype"], **donnees).insert()

    if quoi == "modifier":
        donnees = dict(c["donnees"])
        donnees.pop("flags", None)
        doc = frappe.get_doc(c["doctype"], c["nom"], for_update=True)
        doc.update(donnees)
        doc.save()
        return doc

    if quoi == "supprimer":
        frappe.delete_doc(c["doctype"], c["nom"], ignore_missing=False)
        return "ok"

    if quoi == "lister":
        return frappe.call(frappe.client.get_list, c["doctype"], **c["args"])

    if quoi == "methode":
        frappe.local.form_dict = frappe._dict(c["args"])
        frappe.local.request = Requete(c["verbe"])
        return frappe.handler.execute_cmd(c["chemin"])

    raise ValueError("commande inconnue : " + str(quoi))


def repondre(objet):
    sys.stdout.write("@@" + json.dumps(objet, ensure_ascii=False) + "\n")
    sys.stdout.flush()


numero = 0
try:
    for ligne in sys.stdin:
        ligne = ligne.strip()
        if not ligne:
            continue
        commande = json.loads(ligne)
        if commande.get("c") == "fin":
            break
        numero += 1
        reprise = "pont%d" % numero
        frappe.db.savepoint(reprise)
        frappe.local.message_log = []
        try:
            repondre({"ok": True, "r": en_json(traiter(commande))})
        except Exception as erreur:  # noqa: BLE001 — tout refus est rendu, comme un serveur le rend
            frappe.db.rollback(save_point=reprise)
            oublier()
            messages = [json.dumps(en_json(m)) for m in (frappe.local.message_log or [])]
            repondre(
                {
                    "ok": False,
                    "statut": statut_de(erreur),
                    # Comme un site de PRODUCTION répond (`frappe.utils.response.
                    # report_error`, trace d'erreur non autorisée) : le type, et les
                    # messages que Frappe a adressés à la personne — PAS le texte de
                    # l'exception. Un refus levé sans message arrive donc muet à
                    # l'écran, ici comme là-bas : l'essai le voit.
                    "corps": {
                        "exc_type": type(erreur).__name__,
                        "_server_messages": json.dumps(messages) if messages else None,
                    },
                    # Pour le diagnostic de l'essai seulement : jamais lu par l'écran.
                    "trace": "%s: %s" % (type(erreur).__name__, erreur),
                }
            )
finally:
    # TOUT est défait, que l'essai ait réussi ou non — et ce que ce processus a
    # pu laisser en cache (rôles d'un compte, documents lus) est vidé : le cache
    # n'est pas dans la transaction.
    frappe.set_user("Administrator")
    frappe.db.rollback()
    frappe.clear_cache()
    frappe.destroy()
    repondre({"ok": True, "r": "annulé"})
