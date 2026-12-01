# -*- coding: utf-8 -*-
"""
Ouverture de session pour une identite DEJA VERIFIEE par NODE OS.

== Pourquoi ce module existe ================================================

L'authentification de NODE OS repose entierement sur les sessions Frappe : le
launcher ne fait que relayer le cookie `sid`. Or Frappe n'offre aucun moyen
d'ouvrir une session sans mot de passe, et la connexion par compte Google n'en
fournit pas.

Ce module comble exactement ce manque, et rien d'autre.

== Pourquoi une application sur disque, et pas un Server Script =============

Un Server Script aurait evite d'installer une application. Deux raisons l'ont
ecarte :

  * il vit en BASE, donc modifiable par tout System Manager depuis le Desk.
    Un endpoint qui ouvre des sessions ne doit pas etre editable depuis une
    interface web ;
  * l'activer impose `server_script_enabled`, qui autorise l'execution de code
    arbitraire par tout System Manager. Nos Dirigeants ont ce role : ce serait
    une elevation de privileges offerte a chaque client.

== La garde, et pourquoi elle ne va pas de soi ==============================

Une methode `@frappe.whitelist()` est appelable par TOUT utilisateur connecte.
Sans verification supplementaire, un salarie appellerait
`ouvrir_session(email="dirigeant@...")` et deviendrait son patron.

L'appelant doit donc etre le COMPTE DE SERVICE, et lui seul. C'est verifie sur
`frappe.session.user`, jamais sur un parametre de la requete.
"""

import frappe
from frappe import _


# Compte de service cree par le provisionneur (`ops/site-provisioner/server.py`).
# Doit rester identique des deux cotes.
COMPTE_DE_SERVICE = "nodeos-service@nodeos.local"

# Comptes qu'on refuse d'ouvrir, quoi qu'il arrive. `Administrator` donne les
# pleins pouvoirs sur le site : y acceder par un compte Google transformerait la
# perte d'une boite mail en perte totale du site.
COMPTES_INTERDITS = {"administrator", "guest"}


def _refuser(message, code="sso_refuse"):
    """Refus uniforme : le detail va aux journaux, pas a l'appelant."""
    frappe.local.response["http_status_code"] = 403
    return {"ok": False, "error": code, "message": message}


@frappe.whitelist()
def ouvrir_session(email: str = None):
    """
    Ouvre une session Frappe pour `email` et renvoie son `sid`.

    N'EST PAS une authentification : elle ne verifie aucun mot de passe et ne
    parle a aucun fournisseur d'identite. Elle fait confiance a l'appelant, d'ou
    la garde stricte sur qui peut appeler.

    Renvoie `{"ok": True, "sid": ..., "user": ..., "full_name": ...}`.
    """
    # --- Garde 1 : seul le compte de service ------------------------------
    #
    # `frappe.session.user` est etabli par Frappe a partir de la cle d'API ou du
    # cookie. Il ne vient pas du corps de la requete : c'est ce qui rend cette
    # verification opposable.
    appelant = (frappe.session.user or "").strip().lower()
    if appelant != COMPTE_DE_SERVICE.lower():
        frappe.log_error(
            title="nodeos_sso : appel refuse",
            message="Appelant inattendu : {0}".format(appelant or "inconnu"),
        )
        return _refuser(_("Acces refuse."), "appelant_non_autorise")

    cible = (email or "").strip()
    if not cible:
        frappe.local.response["http_status_code"] = 400
        return {"ok": False, "error": "email_manquant", "message": _("E-mail requis.")}

    # --- Garde 2 : jamais les comptes systeme ------------------------------
    if cible.lower() in COMPTES_INTERDITS:
        frappe.log_error(
            title="nodeos_sso : compte systeme refuse",
            message="Tentative d'ouverture pour {0}".format(cible),
        )
        return _refuser(_("Ce compte ne peut pas etre ouvert ainsi."), "compte_interdit")

    # --- Garde 3 : le compte doit exister et etre actif SUR CE SITE --------
    #
    # Chaque client a sa propre base : un utilisateur d'un autre espace n'existe
    # tout simplement pas ici, et la requete echoue naturellement. C'est le
    # cloisonnement multi-site qui fait le travail, pas un filtre applicatif.
    utilisateur = frappe.db.get_value(
        "User", cible, ["name", "enabled", "user_type", "full_name"], as_dict=True
    )
    if not utilisateur:
        frappe.local.response["http_status_code"] = 404
        return {"ok": False, "error": "compte_inconnu", "message": _("Compte inconnu.")}

    if not utilisateur.enabled:
        return _refuser(_("Ce compte est desactive."), "compte_desactive")

    if utilisateur.user_type != "System User":
        # Un « Website User » n'a pas acces au Desk ni a nos ecrans : lui ouvrir
        # une session ne servirait a rien et brouillerait le diagnostic.
        return _refuser(_("Ce type de compte ne peut pas se connecter."), "type_refuse")

    # --- Ouverture de la session -------------------------------------------
    #
    # On passe par `LoginManager` plutot que par `Session` directement : c'est
    # lui qui declenche les hooks `on_login`, met a jour `last_login` et pose le
    # cookie. Reproduire ces etapes a la main les laisserait desynchronises au
    # premier changement de version de Frappe.
    from frappe.auth import LoginManager

    gestionnaire = LoginManager()
    gestionnaire.login_as(utilisateur.name)
    frappe.db.commit()

    sid = frappe.session.sid
    if not sid or sid == "Guest":
        frappe.log_error(
            title="nodeos_sso : session non ouverte",
            message="login_as n'a produit aucun sid pour {0}".format(cible),
        )
        frappe.local.response["http_status_code"] = 500
        return {"ok": False, "error": "session_non_ouverte"}

    return {
        "ok": True,
        "sid": sid,
        "user": utilisateur.name,
        "full_name": utilisateur.full_name,
    }
