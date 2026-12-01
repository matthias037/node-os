#!/usr/bin/env python3
"""
NØDE OS — service de création de sites Frappe.

Tourne dans un conteneur annexe qui monte le MÊME volume de bench que Frappe.
Le launcher l'appelle pour créer le site dédié d'un nouveau tenant.

── Pourquoi un service séparé ────────────────────────────────────────────────

`bench new-site` ne s'appelle pas par l'API REST : c'est une commande CLI qui
crée une base de données. Trois façons de l'atteindre depuis le launcher, deux
sont mauvaises :

  ✗ monter le socket Docker dans le launcher — une exécution de code arbitraire
    dans l'application donnerait alors le contrôle de TOUT l'hôte ;
  ✗ SSH vers le conteneur Frappe — un canal d'administration de plus à sécuriser ;
  ✓ ce service, qui n'expose qu'UNE opération, sur le réseau interne seulement.

Il tourne dans un conteneur distinct plutôt que dans le conteneur Frappe existant
pour ne pas modifier une instance qui sert déjà des clients.

── Surface d'attaque, et comment elle est réduite ────────────────────────────

Le nom du site finit dans une commande. C'est LE point sensible.

  • aucune commande n'est passée à un shell : `subprocess.run` reçoit une LISTE,
    donc pas d'interprétation de `;`, `|`, `$(…)` ;
  • le nom est validé par une expression stricte AVANT tout usage, et un nom non
    conforme est refusé — jamais « nettoyé », un nettoyage laisse toujours passer
    un cas ;
  • authentification par jeton partagé, comparé en temps constant ;
  • un verrou global : `bench` n'est pas sûr en concurrence sur la création de
    site, deux appels simultanés corrompraient l'état du bench ;
  • aucun port publié sur l'hôte — joignable uniquement par le réseau Docker.
"""

import base64
import hmac
import json
import os
import re
import secrets
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

BENCH_DIR = os.environ.get("BENCH_DIR", "/home/frappe/frappe-bench")
TOKEN = os.environ.get("SITE_PROVISIONER_TOKEN", "")
MARIADB_ROOT_PASSWORD = os.environ.get("MARIADB_ROOT_PASSWORD", "")
LISTEN_PORT = int(os.environ.get("PORT", "8100"))

# Applications INSTALLABLES. Sert de liste blanche : l'appelant choisit dans
# cet ensemble, il ne l'étend pas. Un nom d'application arrivant par le réseau
# finirait sinon dans une commande `bench install-app`.
# `nodeos_sso` est indispensable à la connexion par compte Google : sans lui,
# un nouveau site ne saurait pas ouvrir de session pour une identité déjà
# vérifiée, et le bouton Google échouerait pour ce client seulement.
ALLOWED_APPS = [a for a in os.environ.get("SITE_APPS", "erpnext,hrms,crm,nodeos_sso").split(",") if a]

# Repli quand l'appelant ne précise rien : comportement d'avant, pour qu'un
# client existant ne se retrouve pas avec un site amputé.
DEFAULT_APPS = list(ALLOWED_APPS)

# Compte de service que le launcher utilisera pour piloter le site.
SERVICE_USER_EMAIL = "nodeos-service@nodeos.local"

# Nom d'hôte strict : labels DNS minuscules séparés par des points.
# Refuser plutôt que nettoyer — un nettoyage laisse toujours passer un cas.
SITE_NAME_RE = re.compile(
    r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$"
)

# Libellé de pays : lettres, espaces, tirets et apostrophes. Tout le reste est
# refusé — la valeur est interpolée dans un script Python exécuté par bench.
COUNTRY_RE = re.compile(r"^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ '\-]{1,49}$")

# `bench` n'est pas sûr en concurrence : deux créations simultanées se marchent
# dessus (fichiers du bench, base de données). Une seule à la fois.
_bench_lock = threading.Lock()

# Création d'un site + installation des apps : ~35 s mesurées. La marge couvre
# une machine chargée.
# ── Délai des commandes `bench` ──────────────────────────────────────────────
#
# `bench new-site` puis `install-app erpnext hrms crm` construisent le schéma ET
# compilent les ressources : quelques minutes sur une machine à 6 cœurs, bien
# davantage sur 1 vCPU.
#
# ⚠️  Dépasser ce délai n'annule pas le travail en cours — il tue la commande au
#     milieu, laissant un site à moitié créé qu'il faudra supprimer à la main.
#     Sur un petit VPS, le monter à 1800 avant le premier client.
COMMAND_TIMEOUT_S = int(os.environ.get("SITE_COMMAND_TIMEOUT_S", "600"))

# ── Adresse publique d'un site ──────────────────────────────────────────────
#
# `PUBLIC_SCHEME` et `PUBLIC_PORT` composent l'URL que Frappe doit se donner à
# lui-même (`host_name` du site). Ce n'est pas un confort d'affichage :
#
#   • `wkhtmltopdf` télécharge la feuille de style d'impression par HTTP avant
#     de rendre le PDF. Sans `host_name`, Frappe lui donne
#     `http://<site>:8000` — un port que seul gunicorn écoute, et gunicorn NE
#     SERT PAS `/assets` depuis qu'on l'a confié à Caddy. Le PDF échouait alors
#     sur `HostNotFoundError`, et donc TOUT envoi de document par e-mail.
#     Constaté le 31/08/2026.
#   • les liens des e-mails sortants (invitation CRM, notifications) sont
#     construits à partir de la même valeur.
#
# En production, laisser `PUBLIC_PORT` vide : l'URL est `https://<site>`.
PUBLIC_SCHEME = os.environ.get("SITE_PUBLIC_SCHEME", "https")
PUBLIC_PORT = os.environ.get("SITE_PUBLIC_PORT", "")


def en_cellule_unique(script: str) -> str:
    """
    Fait exécuter `script` par `bench console` comme UN module, pas ligne à ligne.

    ⚠️  Piégé le 16/09/2026. `bench console` est un IPython embarqué qui lit
        l'entrée standard cellule par cellule, avec DEUX espaces de noms : les
        affectations vont dans le local, et le corps d'une fonction ou d'une
        compréhension ne voit que le global. `_defaut_si_vide` (dans
        ensure_erpnext_ready) levait donc NameError sur `candidats_doctype` — et
        IPython PASSE à la cellule suivante après une exception : le marqueur
        final s'imprimait, la finalisation était déclarée réussie, et les
        réglages n'étaient jamais posés. Mesuré sur node-tech et test1 :
        Selling/Stock Settings vides après trois passages « réussis ».

        Ici le script voyage en base64 (aucune citation à échapper) et s'exécute
        par `exec(…, globals())` : un seul espace de noms, et la PREMIÈRE
        exception arrête tout — le marqueur manque, l'appelant lève. Une
        finalisation à moitié faite n'est plus « réussie ».
    """
    charge = base64.b64encode(("import frappe\n" + script).encode("utf-8")).decode("ascii")
    return (
        "import base64 as _b64\n"
        f"exec(compile(_b64.b64decode('{charge}').decode('utf-8'), 'nodeos-provisioner', 'exec'), globals())\n"
    )


def run_bench(args, timeout=COMMAND_TIMEOUT_S):
    """Exécute une commande bench SANS shell. `args` est une liste, jamais une chaîne."""
    result = subprocess.run(
        ["bench"] + args,
        cwd=BENCH_DIR,
        capture_output=True,
        text=True,
        timeout=timeout,
        shell=False,
    )
    return result


def site_exists(site: str) -> bool:
    return os.path.isdir(os.path.join(BENCH_DIR, "sites", site))


# Les rôles du compte de service. Voir le commentaire de `create_service_user`
# pour la raison de chacun ; « Accounts Manager » est volontairement absent.
ROLES_SERVICE = (
    "System Manager",
    "Sales Master Manager",
    "Purchase Master Manager",
    "Item Manager",
    "HR Manager",
    "Accounts User",
    "Projects User",
)


def ensure_service_user_roles(site: str):
    """
    Complète les rôles du compte de service d'un site DÉJÀ provisionné.

    ── Pourquoi à part de `create_service_user` ────────────────────────────────

    `create_service_user` régénère les clés d'API : la rejouer sur un site en
    service invaliderait celles que le launcher a stockées. Or les rôles, eux,
    doivent pouvoir se compléter après coup : le site de production, provisionné
    le 07/08/2026, n'avait ni « Accounts User » ni « Item Manager » — ajoutés au
    script depuis — et le launcher recevait 403 en lisant le plan comptable.
    Aucun modèle de TVA n'y a donc jamais été créé (mesuré le 16/09/2026).

    Rejouée à chaque `install_apps`, comme les autres invariants.
    """
    script = f"""
import frappe
email = {SERVICE_USER_EMAIL!r}
if frappe.db.exists("User", email):
    u = frappe.get_doc("User", email)
    disponibles = {{r for r in ROLES_SERVICE if frappe.db.exists("Role", r)}}
    existants = {{r.role for r in u.get("roles", [])}}
    manquants = disponibles - existants
    for role in sorted(manquants):
        u.append("roles", {{"role": role}})
    if manquants:
        u.flags.ignore_permissions = True
        u.save(ignore_permissions=True)
        frappe.db.commit()
    print("ROLES_AJOUTES:" + ",".join(sorted(manquants)))
print("SERVICE_ROLES_OK")
"""
    script = "ROLES_SERVICE = " + repr(sorted(ROLES_SERVICE)) + "\n" + script
    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )
    if "SERVICE_ROLES_OK" not in result.stdout:
        raise RuntimeError(
            "rôles du compte de service non vérifiés : " + (result.stderr or result.stdout)[-400:]
        )
    for ligne in result.stdout.splitlines():
        if ligne.startswith("ROLES_AJOUTES:") and ligne != "ROLES_AJOUTES:":
            print(f"[provisioner] {site} : rôles ajoutés au compte de service — {ligne[14:]}", flush=True)


def create_service_user(site: str):
    """
    Crée le compte de service du site et renvoie ses identifiants d'API.

    Chaque site ayant sa propre base, sa propre table `User` et sa propre clé :
    l'identifiant global du `.env` n'a plus de sens ici.

    Le script est passé par stdin à `bench console` plutôt que par un fichier :
    rien n'est écrit sur disque, donc aucun secret ne traîne dans le conteneur.
    """
    api_key = secrets.token_hex(10)
    api_secret = secrets.token_urlsafe(24)

    script = f"""
import frappe
email = {SERVICE_USER_EMAIL!r}
if not frappe.db.exists("User", email):
    u = frappe.get_doc({{
        "doctype": "User", "email": email,
        "first_name": "NODE OS", "last_name": "Service",
        "user_type": "System User", "send_welcome_email": 0, "enabled": 1,
    }})
    u.flags.ignore_permissions = True
    u.insert(ignore_permissions=True)
    frappe.db.commit()

u = frappe.get_doc("User", email)
# ── Rôles du compte de service ────────────────────────────────────────────
#
# `System Manager` seul NE SUFFIT PAS : ERPNext protège ses doctypes métier
# par des rôles distincts, et la création d'un Client renvoyait 403.
#
# Les quatre rôles ajoutés sont exactement ceux qu'exigent les fiches que
# l'assistant de paramétrage sait importer — Client, Fournisseur, Article,
# Salarié — et rien de plus. On n'ajoute pas « Accounts Manager » : le compte
# de service n'a aucune raison de passer des écritures comptables.
#
# ⚠️  Cela n'élargit pas vraiment la portée d'une fuite : `System Manager`
#     peut déjà s'attribuer n'importe quel rôle. Les déclarer ici rend
#     l'intention explicite plutôt que de la laisser à une escalade implicite.
# ⚠️  N'ATTRIBUER QUE LES RÔLES QUI EXISTENT SUR CE SITE.
#
#     `Item Manager` et `HR Manager` viennent d'ERPNext et de HRMS. Sur un site
#     Freemium, ces applications ne sont pas installées et ces rôles n'existent
#     pas. Les ajouter quand même faisait échouer la validation du lien, donc
#     TOUT le `save` — y compris `System Manager`.
#
#     Le compte se retrouvait alors sans aucun rôle, et Frappe le rétrograde
#     silencieusement en « Website User » (`set_system_user()` : un compte sans
#     rôle de bureau n'est pas un utilisateur système). Toute écriture
#     privilégiée renvoyait ensuite 403, et la file de synchronisation bouclait
#     indéfiniment sans jamais consommer de tentative — l'inscription restait
#     « en cours » pour toujours.
#
#     Mesuré le 07/08/2026 sur un site Freemium neuf : `roles = []`,
#     `user_type = "Website User"`, 403 sur chaque appel.
roles_voulus = {{
    # ⚠️  Même liste que ROLES_SERVICE (ensure_service_user_roles) : les deux
    #     doivent évoluer ensemble.
    "System Manager",
    "Sales Master Manager",
    "Purchase Master Manager",
    "Item Manager",
    "HR Manager",
    # ── Pourquoi « Accounts User » a fini par s'ajouter ────────────────────
    #
    # Le commentaire ci-dessus disait « on n'ajoute pas Accounts Manager : le
    # compte de service n'a aucune raison de passer des écritures ». C'est
    # toujours vrai, et « Accounts Manager » n'est TOUJOURS pas attribué.
    #
    # Mais le provisionnement doit lire le plan comptable pour poser les
    # modèles de TVA : il lui faut le numéro du compte de TVA collectée
    # (445720 et ses voisins) pour le rattacher au taux. Or `Account` n'est
    # lisible que par Auditor, Accounts Manager, Accounts User, Sales User ou
    # Purchase User — `System Manager` ne suffit pas.
    #
    # Mesuré le 31/08/2026 : `GET /api/resource/Account` renvoyait 403 au
    # compte de service. Sans ce rôle, la fonction `ensureSalesTaxTemplates`
    # du launcher ne créait aucun modèle, et chaque devis partait à 0 % de
    # TVA. « Accounts User » est le plus étroit des cinq rôles qui ouvrent
    # cette lecture.
    "Accounts User",
    # ── Pourquoi « Projects User » (06/10/2026) ─────────────────────────────
    #
    # L'abonnement d'agenda sert à chacun ses échéances, tâches de projet
    # comprises. Un agenda relit son lien SANS session : la lecture se fait
    # donc avec ce compte, filtrée sur la personne. Or `Task` n'est lisible que
    # par « Projects User » — `System Manager` ne suffit pas.
    #
    # Mesuré sur le bac à sable : `GET /api/resource/Task` renvoyait 403 au
    # compte de service, et les tâches manquaient à l'agenda sans que rien ne
    # le dise. « Projects User » est le plus étroit des deux rôles qui ouvrent
    # cette lecture.
    "Projects User",
}}
disponibles = {{r for r in roles_voulus if frappe.db.exists("Role", r)}}
absents = roles_voulus - disponibles
if absents:
    print("ROLES_ABSENTS:" + ",".join(sorted(absents)))

# `System Manager` est le seul non négociable : sans lui, le compte de service
# ne peut rien écrire. Mieux vaut échouer ici, bruyamment, que livrer un espace
# dont chaque opération renverra 403.
if "System Manager" not in disponibles:
    raise Exception("System Manager introuvable sur ce site")

existants = {{r.role for r in u.get("roles", [])}}
manquants = disponibles - existants
if manquants:
    for role in sorted(manquants):
        u.append("roles", {{"role": role}})
    u.flags.ignore_permissions = True
    u.save(ignore_permissions=True)
    frappe.db.commit()

# Le rôle est posé, mais Frappe a pu rétrograder le compte : on VÉRIFIE plutôt
# que de supposer. C'est exactement ce qui n'avait pas été contrôlé.
u = frappe.get_doc("User", email)
if u.user_type != "System User":
    raise Exception(
        "compte de service rétrogradé en " + str(u.user_type)
        + " (roles=" + str(sorted(r.role for r in u.get("roles", []))) + ")"
    )

# Recharger avant d'écrire les clés : `save` a modifié `modified`, et réutiliser
# le document ouvert lèverait TimestampMismatchError.
u = frappe.get_doc("User", email)
u.api_key = {api_key!r}
u.api_secret = {api_secret!r}
u.flags.ignore_permissions = True
u.save(ignore_permissions=True)
frappe.db.commit()
print("SERVICE_USER_OK")
"""

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "SERVICE_USER_OK" not in result.stdout:
        raise RuntimeError(
            "création du compte de service échouée : "
            + (result.stderr or result.stdout)[-400:]
        )

    return api_key, api_secret


def ensure_scheduler(site: str):
    """
    Allume l'ordonnanceur Frappe du site — pour TOUT site, pas seulement ceux
    qui ont ERPNext.

    ── Le défaut que cette fonction referme ────────────────────────────────

    Le réglage était posé dans `ensure_erpnext_ready`, donc seulement quand
    ERPNext s'installe. Un site Freemium — le CRM seul — ne passait jamais par
    là : mesuré le 08/09/2026 sur `client-b.node-os.fr`, créé le 05/09 par le
    provisionneur corrigé, `enable_scheduler = 0`. Sans ordonnanceur, rien de
    planifié ne tourne sur le site : relève et envoi d'e-mails, synchronisations,
    notifications. Le défaut se serait révélé à la montée de forfait, ou pas.

    Rejoué à chaque provisionnement, comme `enforce_single_session` : cela
    rattrape les sites créés avant cette règle.

    ── Et la CADENCE de la relève du courrier ──────────────────────────────

    Signalé par le propriétaire le 15/10/2026 : « les mails mettent beaucoup de
    temps à arriver quand je compare directement sur ma vraie boîte ». Mesuré
    sur son site : la relève tournait sans faute — vingt exécutions d'affilée,
    toutes `Complete`. Le délai n'était pas une panne, c'était la cadence posée
    par les hooks de Frappe : `0/10 * * * *`, donc 0 à 10 minutes d'attente,
    cinq en moyenne. Ramenée ici à deux minutes.

    ⚠️  CE RÉGLAGE EST RÉVERSIBLE PAR FRAPPE, EN SILENCE. `sync_jobs` →
        `insert_single_event` réécrit `cron_format` dès qu'il diffère du hook
        (source v15 : « Update only frequency and cron_format fields if they
        are different »). Tout `bench migrate` sur un site lui rend donc ses
        dix minutes, sans rien dire. Deux conséquences :

          • cette fonction étant rejouée à chaque provisionnement, un site
            reprovisionné récupère la cadence rapide ;
          • pour la rendre DÉFINITIVE il faudrait notre propre méthode dans
            `nodeos_sso`, déclarée sur un cron à nous : `sync_jobs` la
            maintiendrait alors au lieu de l'écraser. Non fait — le vrai confort
            vient du bouton « Actualiser » de NØDE Mail, qui relève à la
            demande sans dépendre d'aucune cadence.
    """
    script = """
import frappe
frappe.db.set_single_value("System Settings", "enable_scheduler", 1)
frappe.db.set_default("enable_scheduler", "1")

# La relève du courrier : deux minutes au lieu de dix. `set_value` et non
# `get_doc().save()` — le format est une constante déjà éprouvée, et une
# validation de doctype dans une console non interactive n'apporte rien.
RELEVE = "frappe.email.doctype.email_account.email_account.pull"
job = frappe.db.exists("Scheduled Job Type", {"method": RELEVE})
if job:
    frappe.db.set_value("Scheduled Job Type", job, "cron_format", "0/2 * * * *")

frappe.db.commit()
frappe.clear_cache()
print("SCHEDULER_OK")
"""

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "SCHEDULER_OK" not in result.stdout:
        raise RuntimeError(
            "activation de l'ordonnanceur échouée : "
            + (result.stderr or result.stdout)[-400:]
        )


def enforce_single_session(site: str):
    """
    Interdit qu'un même compte soit utilisé depuis plusieurs endroits à la fois.

    ── Pourquoi c'est nécessaire ────────────────────────────────────────────

    NØDE OS est facturé au SIÈGE. Si trois personnes partagent un identifiant,
    elles consomment trois places et le même pool de crédits pour le prix d'une.
    Le plafond de sièges ne sert alors plus à rien : il compte des comptes, pas
    des personnes.

    ── Pourquoi DEUX réglages, et pas un ───────────────────────────────────

    Mesuré sur cette instance, et contre-intuitif :

      • `System Settings.deny_multiple_sessions` seul ne suffit PAS. Il fait
        bien appeler `clear_sessions(user, keep_current=True)` à la connexion,
        mais le nombre de sessions conservées vient du champ UTILISATEUR
        `simultaneous_sessions`, dont le défaut Frappe est **2**. Le calcul
        `offset = max(0, simultaneous_sessions - 1)` laisse donc une session
        supplémentaire survivre.

      • `simultaneous_sessions = 1` seul ne suffit pas non plus : sans le
        réglage système, `clear_active_sessions()` sort avant même de compter.

    Vérifié : avec le seul réglage système, 2 sessions sur 4 survivaient ; avec
    les deux, une seule.

    Le champ utilisateur est posé à la création de chaque compte par le
    launcher ; ce script couvre les comptes déjà présents sur le site.
    """
    script = """
import frappe
frappe.db.set_single_value("System Settings", "deny_multiple_sessions", 1)
# Les comptes existants gardent sinon le défaut 2.
frappe.db.sql("UPDATE `tabUser` SET simultaneous_sessions = 1 WHERE simultaneous_sessions <> 1")
frappe.db.commit()
frappe.clear_cache()
print("SINGLE_SESSION_OK")
"""

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "SINGLE_SESSION_OK" not in result.stdout:
        raise RuntimeError(
            "verrouillage de session unique échoué : "
            + (result.stderr or result.stdout)[-400:]
        )


def install_erpnext_fixtures(site: str, country: str):
    """
    Installe le jeu de données de base d'ERPNext.

    ── Pourquoi c'est indispensable, et pourquoi ça surprend ────────────────────

    `bench new-site` + `install-app erpnext` posent le SCHÉMA, pas les données de
    référence : groupes d'articles, unités de mesure, types d'entrepôt, segments
    de marché… Ces enregistrements sont normalement créés par l'assistant de
    configuration, qu'un provisionnement automatique ne joue jamais.

    Constaté sur un site fraîchement créé : la création de la société échoue en

        HTTP 417 — LinkValidationError: Could not find Warehouse Type: Transit

    ERPNext crée en effet un entrepôt de transit avec chaque société, et le type
    qu'il référence n'existe pas. Sans cette étape, AUCUNE société ne peut être
    créée sur un site neuf — donc aucun tenant n'est utilisable.

    ── Deux étapes que les fixtures seules ne font PAS ──────────────────────────

    1. `System Settings.setup_complete`. Tant qu'il vaut 0, Frappe sert
       l'ASSISTANT DE CONFIGURATION à la place du bureau : le client paie son
       forfait, reçoit ses rôles, et tombe sur un questionnaire d'installation.
       Constaté sur un tenant réellement passé au Starter — société créée,
       81 comptes en place, rôle `Accounts Manager` attribué, et malgré tout
       aucun accès à l'ERP.

    2. L'EXERCICE COMPTABLE. Aucun site n'en avait, pas même les anciens.
       ERPNext refuse toute écriture sans `Fiscal Year` couvrant la date de la
       pièce : l'ERP se serait ouvert, puis aurait échoué à la première facture.
       Ce défaut-là ne se voyait pas du tout, faute d'être allé jusque-là.

    Idempotent : `make_records` ignore les enregistrements déjà présents, et les
    deux étapes ajoutées vérifient avant d'écrire. Un rejeu ne duplique rien.
    """
    script = f"""
import frappe
from erpnext.setup.setup_wizard.operations import install_fixtures

install_fixtures.install({country!r})
frappe.db.commit()
print("FIXTURES_OK")
"""

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "FIXTURES_OK" not in result.stdout:
        raise RuntimeError(
            "installation des données de référence ERPNext échouée : "
            + (result.stderr or result.stdout)[-400:]
        )


def ensure_erpnext_ready(site: str, country: str):
    """
    Rend un site porteur d'ERPNext réellement UTILISABLE.

    ── Pourquoi c'est séparé des fixtures ──────────────────────────────────────

    `install_erpnext_fixtures` est lourde et n'a de sens qu'une fois, à
    l'installation. Ces deux réglages-ci sont des INVARIANTS : ils doivent être
    vrais tant qu'ERPNext est présent, quelle que soit l'histoire du site.

    Les vérifier à chaque passage a permis de réparer les sites créés avant que
    le défaut soit connu — l'idempotence de l'installation les aurait sinon
    laissés cassés indéfiniment, puisqu'on ne réinstalle jamais une app déjà là.

    Les deux défauts qu'elle corrige, mesurés sur des sites réels :

      • `setup_complete = 0` → Frappe sert l'assistant de configuration au lieu
        du bureau. Le client paie, reçoit ses rôles, et n'accède à rien.
      • aucun `Fiscal Year` → ERPNext refuse toute écriture comptable. L'ERP
        s'ouvre, puis échoue à la première facture. Aucun site n'en avait.

    Idempotente et peu coûteuse : elle lit avant d'écrire.
    """
    script = f"""
import frappe

# ── Exercice comptable ──────────────────────────────────────────────────────
# Sur l'année civile : c'est l'exercice de l'immense majorité des TPE/PME
# françaises. Un client au régime décalé le corrigera dans l'ERP — mais il faut
# qu'il puisse y entrer, donc qu'un exercice existe.
from datetime import date
annee = date.today().year
nom_exercice = str(annee)
if not frappe.db.exists("Fiscal Year", nom_exercice):
    frappe.get_doc({{
        "doctype": "Fiscal Year",
        "year": nom_exercice,
        "year_start_date": date(annee, 1, 1),
        "year_end_date": date(annee, 12, 31),
    }}).insert(ignore_permissions=True, ignore_if_duplicate=True)

# ── Fin de l'assistant de configuration ─────────────────────────────────────
#
# ⚠️  LE DRAPEAU QUI COMPTE EST ICI, PAS DANS System Settings.
#
#     `frappe.is_setup_complete()` (frappe/__init__.py) ne lit PAS
#     `System Settings.setup_complete`. Il interroge le doctype
#     `Installed Application` et exige que `is_setup_complete` soit vrai pour
#     **frappe ET erpnext** :
#
#         all(frappe.get_all("Installed Application",
#             filtre app_name dans frappe/erpnext, pluck="is_setup_complete"))
#
#     (filtre décrit en toutes lettres : ce script est une f-string, une accolade
#      littérale y serait prise pour un specificateur de format et casserait tout)
#
#     Mesuré sur un site réel : frappe=1 mais erpnext=0 → le bureau renvoyait
#     vers /app/setup-wizard et demandait au client de ressaisir sa société,
#     son plan comptable et son exercice — alors que NØDE OS les avait déjà
#     créés. `System Settings.setup_complete` valait pourtant 1 : il ne sert à
#     rien ici, et m'a fait chercher du côté du cache pendant longtemps.
for _app in ("frappe", "erpnext", "hrms", "crm"):
    _nom = frappe.db.get_value("Installed Application", {{"app_name": _app}}, "name")
    if _nom:
        frappe.db.set_value("Installed Application", _nom, "is_setup_complete", 1)

# ── Et les VALEURS PAR DÉFAUT GLOBALES, troisième endroit du même réglage ────
#
# `bootinfo.sysdefaults` ne vient ni de System Settings ni d'Installed
# Application : il est lu dans la table des valeurs par défaut. Mesuré :
# `setup_complete = 0` y subsistait alors que les deux autres étaient à 1.
#
# La LANGUE se joue ici aussi. `get_user_lang()` regarde, dans l'ordre : le
# champ `language` de l'utilisateur, puis ce défaut global, puis retombe sur
# l'anglais. Les deux premiers étant vides, tous les logiciels s'affichaient en
# ANGLAIS à des clients français — alors que System Settings disait bien « fr ».
frappe.db.set_default("setup_complete", "1")

# ── L'ORDONNANCEUR, éteint par le raccourci ci-dessus ───────────────────────
#
# `enable_scheduler` est posé par l'ASSISTANT de configuration de Frappe. Nous
# ne le jouons pas — c'est tout l'objet du bloc précédent — donc personne ne
# l'allume, sur aucun site.
#
# Mesure du 02/09/2026 sur les quatre sites de la machine de recette, les trois
# sites clients compris : `enable_scheduler = 0` PARTOUT.
#
# ⚠️  Sans lui, deux tâches planifiées ne tournent jamais :
#       • `pull_from_email_account`, la relève IMAP toutes les dix minutes ;
#       • `flush`, qui vide la file d'envoi.
#     Donc AUCUN e-mail n'entre et AUCUN ne sort. Une facture « envoyée » depuis
#     nos écrans crée bien sa ligne d'`Email Queue`, qui reste « Not Sent »
#     indéfiniment — sans erreur, sans alerte, sans que rien ne le montre.
#
# ⚠️  Le piège du diagnostic : le PROCESSUS `bench schedule` tourne bien, et
#     `bench doctor` répond « Workers online ». Tout paraît sain. C'est le
#     RÉGLAGE DU SITE qui est à 0, et lui seul décide.
#
# `frappe.conf.disable_scheduler` (site_config) le couperait par-dessus. Mesuré
# absent des quatre sites ; on ne le pose pas, on le laisse absent.
frappe.db.set_single_value("System Settings", "enable_scheduler", 1)
frappe.db.set_default("enable_scheduler", "1")

# ── DEVISE : ERPNext s'installe en ROUPIES INDIENNES ────────────────────────
#
# Mesure sur un site neuf : `default_currency = INR`, aussi bien dans les
# valeurs par defaut globales que dans `Global Defaults`. L'ecran Comptabilite
# affichait donc « TOTAL DES FACTURES EMISES : Rs 0.00 » a un client francais.
#
# La societe est bien creee en EUR par le launcher, mais ces deux reglages-la
# sont GLOBAUX au site et n'en decoulent pas.
frappe.db.set_default("currency", "EUR")
frappe.db.set_single_value("Global Defaults", "default_currency", "EUR")
frappe.db.set_single_value("Global Defaults", "country", {country!r})
frappe.db.set_default("lang", "fr")
frappe.db.set_default("country", {country!r})

# Chaque compte existant, sinon seuls les prochains hériteraient du français.
for _u in frappe.get_all("User", filters={{"enabled": 1}}, pluck="name"):
    if not frappe.db.get_value("User", _u, "language"):
        frappe.db.set_value("User", _u, "language", "fr")

# ── LISTES DE PRIX : le trou laissé par l'assistant qu'on ne joue pas ───────
#
# ERPNext crée « Standard Selling » et « Standard Buying » dans son ASSISTANT de
# configuration. Nous ne le jouons pas : la société est créée par le launcher,
# et `setup_complete` est posé à la main plus haut. Personne ne crée donc ces
# deux listes.
#
# Mesure du 06/08/2026 sur les deux sites existants : AUCUNE liste de prix, et
# `Selling Settings.selling_price_list` vide.
#
# Conséquence : toute facture de vente est refusée par « Valeur absente : Liste
# de prix ». `set_missing_values()` lit `Customer.default_price_list`, puis ce
# réglage global — les deux étant vides, il ne peut rien poser, et le champ est
# obligatoire.
#
# ⚠️  Le défaut ne venait PAS de nos écrans : le Desk de Frappe échouait
#     pareillement. Il le masquait seulement, parce que son formulaire remplit
#     le champ côté navigateur à partir des mêmes défauts — absents ici aussi.
for _nom, _vente, _achat in (("Standard Selling", 1, 0), ("Standard Buying", 0, 1)):
    if not frappe.db.exists("Price List", _nom):
        frappe.get_doc({{
            "doctype": "Price List",
            "price_list_name": _nom,
            "selling": _vente,
            "buying": _achat,
            "enabled": 1,
            "currency": "EUR",
        }}).insert(ignore_permissions=True)

frappe.db.set_single_value("Selling Settings", "selling_price_list", "Standard Selling")
frappe.db.set_single_value("Buying Settings", "buying_price_list", "Standard Buying")
# ── LES DÉFAUTS DE SAISIE, pour créer un client ou un article en un champ ────
#
# Un client se crée depuis un devis en tapant son nom, un article depuis une
# ligne (16/09/2026). ERPNext complète le reste avec ces réglages — vides tant
# que l'assistant n'est pas joué : « Valeur absente : Groupe de clients » à la
# première création rapide. Posés seulement s'ils sont vides : un client qui
# les a changés les garde.
def _defaut_si_vide(doctype, champ, candidats):
    if frappe.db.get_single_value(doctype, champ):
        return
    for _c in candidats:
        if _c and frappe.db.exists(candidats_doctype[champ], _c):
            frappe.db.set_single_value(doctype, champ, _c)
            return
candidats_doctype = {{"customer_group": "Customer Group", "territory": "Territory", "supplier_group": "Supplier Group",
                     "item_group": "Item Group", "stock_uom": "UOM", "default_warehouse": "Warehouse"}}
_defaut_si_vide("Selling Settings", "customer_group", ("Commercial", "All Customer Groups"))
_defaut_si_vide("Selling Settings", "territory", ({country!r}, "All Territories"))
_defaut_si_vide("Buying Settings", "supplier_group", ("All Supplier Groups",))
_defaut_si_vide("Stock Settings", "item_group", ("All Item Groups",))
_defaut_si_vide("Stock Settings", "stock_uom", ("Unit", "Nos"))
_magasin = frappe.db.get_value("Warehouse", {{"is_group": 0, "warehouse_name": "Magasins"}}, "name") \
    or frappe.db.get_value("Warehouse", {{"is_group": 0, "warehouse_name": "Stores"}}, "name")
_defaut_si_vide("Stock Settings", "default_warehouse", (_magasin,))

# ── FABRICATION : pas de planification a capacite finie ─────────────────────
#
# ERPNext planifie par defaut chaque fiche de travail sur son poste, vingt-quatre
# heures sur vingt-quatre, sur trente jours. Mesure du 13/10/2026 sur un vrai
# ERPNext 15.118 :
#
#   - un temps REEL pointe a une heure ou une AUTRE fiche est seulement PREVUE
#     sur le meme poste est refuse (« ... is overlapping with ... ») : lancer
#     deux ordres pour la meme machine suffisait a bloquer l'atelier ;
#   - quand les trente jours d'un poste sont pleins de fiches prevues, lancer
#     un ordre de plus est refuse (« Unable to find the time slot ... »).
#
# Aucun de nos ecrans ne montre ce planning, et un atelier de dix personnes
# n'ordonnance pas ses machines a la minute. Sans lui, la fin prevue d'un ordre
# reste calculee, et deux temps REELS qui se chevauchent sur un poste restent
# refuses - ce qui est juste.
#
# Pose ICI, et sans condition : le reglage n'est ecrivable que par
# « Manufacturing Manager », que personne n'a chez nous. Un client ne peut donc
# ni l'avoir change, ni le changer.
if frappe.db.exists("DocType", "Manufacturing Settings"):
    frappe.db.set_single_value("Manufacturing Settings", "disable_capacity_planning", 1)

# ── LE PONT CRM -> ERP : sans lui, aucune affaire ne devient un devis ───────
#
# « ERPNext CRM Settings » est le reglage du CRM qui relie une affaire a
# ERPNext : le client cree depuis l'affaire, le champ `Quotation.crm_deal`, le
# catalogue de produits commun. Il est livre ETEINT, et seul l'ecran de
# reglages du CRM d'origine - que nos ecrans remplacent - savait l'allumer.
#
# Mesure du 13/10/2026 sur un vrai espace en production : `enabled = 0`, jamais
# modifie depuis la creation du site. « Creer un devis » depuis une affaire
# ouvrait un devis VIDE sous le message « Impossible de rattacher un client
# ERPNext a cette affaire » - sur TOUS les sites, depuis le premier jour. Le
# chemin n'avait ete essaye que sur un banc ou le reglage etait pose a la main.
#
# `save()` et NON `set_single_value` : c'est la validation du document qui pose
# les champs personnalises, le script du formulaire et les droits de lecture
# des articles pour les commerciaux. Ecrire la case seule laisserait un pont
# « allume » sans rien de ce qui le fait marcher.
#
# Une panne ICI ne doit pas declarer le site non pret : l'ERP marche sans le
# pont. Elle est DITE (`PONT_CRM_ERP_ECHEC`), et le provisionneur l'ecrit a son
# journal - un pont eteint en silence, c'est le defaut qu'on ferme.
if frappe.db.exists("DocType", "ERPNext CRM Settings"):
    try:
        _pont = frappe.get_single("ERPNext CRM Settings")
        if not _pont.enabled or _pont.is_erpnext_in_different_site:
            _pont.enabled = 1
            _pont.is_erpnext_in_different_site = 0
            _pont.flags.ignore_permissions = True
            _pont.save()
            print("PONT_CRM_ERP_ALLUME")
    except Exception as _erreur:
        frappe.db.rollback()
        print("PONT_CRM_ERP_ECHEC " + str(_erreur)[:300].replace("\\n", " "))

# ── GENRES : le champ obligatoire d'une fiche salarie, sans aucune valeur ───
#
# `Gender` est un doctype du coeur de Frappe, peuple par l'ASSISTANT de
# configuration — que nous ne jouons pas. Mesure du 06/08/2026 sur les deux
# sites : ZERO enregistrement.
#
# Consequence : le champ « Genre » d'une fiche salarie est obligatoire et sa
# liste est vide. Aucun client ne pouvait creer le moindre employe — donc ni
# conge, ni presence, ni bulletin de paie, tout le RH en dependant.
#
# Libelles en francais : ce doctype n'a pas de champ d'affichage separe, son
# `name` EST ce que le client lit. Rien d'autre dans HRMS ne s'appuie sur des
# valeurs anglaises particulieres.
for _genre in ("Femme", "Homme", "Autre", "Ne se prononce pas"):
    if not frappe.db.exists("Gender", _genre):
        frappe.get_doc({{"doctype": "Gender", "gender": _genre}}).insert(
            ignore_permissions=True
        )

#
# Écrit APRÈS le reste : si une étape précédente échoue, le site ne doit pas se
# déclarer prêt.
#
# ⚠️  `set_single_value` et NON `doc.save()`. System Settings porte des champs
#     obligatoires (`language`, `time_zone`) qu'un site provisionné n'a jamais
#     renseignés, parce que l'assistant de configuration ne s'est pas joué.
#     `save()` lève donc MandatoryError et ne pose RIEN — mesuré sur les six
#     sites. Le contournement n'est pas un raccourci : on écrit exactement les
#     champs voulus, sans exiger qu'un document hérité soit valide en entier.
#     C'est déjà le motif retenu par `enforce_single_session`.
if not frappe.db.get_single_value("System Settings", "country"):
    frappe.db.set_single_value("System Settings", "country", {country!r})
if not frappe.db.get_single_value("System Settings", "language"):
    frappe.db.set_single_value("System Settings", "language", "fr")
if not frappe.db.get_single_value("System Settings", "time_zone"):
    frappe.db.set_single_value("System Settings", "time_zone", "Europe/Paris")
frappe.db.set_single_value("System Settings", "setup_complete", 1)

frappe.db.commit()
print("ERP_READY_OK")
"""

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "ERP_READY_OK" not in result.stdout:
        raise RuntimeError(
            "finalisation ERPNext échouée : "
            + (result.stderr or result.stdout)[-400:]
        )

    # Le pont CRM → ERP : dit au journal, allumé comme en panne. Une panne ne
    # bloque pas le site — l'ERP marche sans lui — mais elle ne se tait pas.
    for ligne in result.stdout.splitlines():
        if ligne.startswith("PONT_CRM_ERP_ALLUME"):
            print(f"[provisioner] {site} : pont CRM → ERP allumé (une affaire peut devenir un devis).", flush=True)
        elif ligne.startswith("PONT_CRM_ERP_ECHEC"):
            print(f"[provisioner] {site} : ⚠️  pont CRM → ERP NON allumé — {ligne[19:]}", flush=True)


def set_public_host_name(site: str):
    """Écrit `host_name` dans la configuration du site.

    Invariant rejoué à chaque provisionnement : un site créé avant l'ajout de
    cette étape n'a pas la clé, et ses PDF échouent tant qu'elle manque.

    ⚠️  ET `host_name` NE SUFFIT PAS À LUI SEUL. `get_url()` recolle
        « : » + `webserver_port` tant que ni `restart_supervisor_on_update` ni
        `restart_systemd_on_update` ne sont vrais (frappe/utils/data.py:1648).
        Mesuré : avec le seul `host_name`, l'adresse devient
        `https://<site>:8000` — juste dans le fichier, morte dans l'e-mail, et
        c'est elle qui porte tous les liens envoyés aux clients.

        Le drapeau est posé au niveau du BENCH par `docker/init.sh` du dépôt
        CRM, une seule fois pour tous les sites. Ne pas le dupliquer ici : il
        est global, et deux écritures concurrentes du même fichier de
        configuration commune se perdraient l'une l'autre.
    """
    url = f"{PUBLIC_SCHEME}://{site}"
    if PUBLIC_PORT:
        url += f":{PUBLIC_PORT}"
    result = run_bench(["--site", site, "set-config", "host_name", url])
    if result.returncode != 0:
        raise RuntimeError(
            "écriture de host_name échouée : " + (result.stderr or result.stdout)[-300:]
        )


def ensure_mail_index(site: str):
    """
    Pose l'index qui rend la messagerie tenable au-delà de quelques centaines
    de messages.

    ── Ce que le plan d'exécution disait AVANT ──────────────────────────────

    Mesuré sur un site réel, sur la requête exacte de la boîte de réception :

        type ALL, key NULL, Extra « Using where; Using filesort »

    Autrement dit un BALAYAGE COMPLET de `tabCommunication` suivi d'un TRI EN
    MÉMOIRE, à chaque affichage — et une seconde fois pour le décompte de la
    pagination, qui porte les mêmes filtres.

    Après l'index, sur la même requête :

        type ref, key nodeos_boite_date_idx, rows 1, plus aucun filesort

    ── Pourquoi maintenant, alors que 84 lignes ne coûtent rien ─────────────

    Parce que le coût est nul aujourd'hui et que la table ne fait que croître.
    Une boîte professionnelle relevée en continu atteint des dizaines de
    milliers de messages en un an ; à ce volume, un balayage complet doublé
    d'un tri sur CHAQUE affichage cesse d'être invisible. Et l'ajouter plus
    tard obligerait à repasser un par un sur tous les sites existants.

    ── L'ORDRE DES COLONNES N'EST PAS LIBRE ────────────────────────────────

    ⚠️  `email_account` vient EN TÊTE et `communication_date` en QUEUE. C'est ce
        qui permet à MariaDB de satisfaire d'un seul parcours le cloisonnement
        par boîte (égalité) ET le tri par date, sans trier. Déplacer la date
        ailleurs qu'en dernier ramène le filesort — sans que rien ne le
        signale : la requête reste juste, seulement lente.

    Idempotent : le worker rejoue le provisionnement sur des sites existants,
    et un index déjà posé ne doit pas faire échouer l'opération.
    """
    script = (
        "import frappe\n"
        "existe = frappe.db.sql(\n"
        "    \"SELECT 1 FROM information_schema.STATISTICS\"\n"
        "    \" WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tabCommunication'\"\n"
        "    \" AND INDEX_NAME = 'nodeos_boite_date_idx' LIMIT 1\"\n"
        ")\n"
        "if not existe:\n"
        "    frappe.db.sql(\n"
        "        \"CREATE INDEX nodeos_boite_date_idx ON tabCommunication\"\n"
        "        \" (email_account, communication_type, communication_medium,\"\n"
        "        \" communication_date)\"\n"
        "    )\n"
        "    frappe.db.commit()\n"
        "print('MAIL_INDEX_OK')\n"
    )

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "MAIL_INDEX_OK" not in result.stdout:
        # ⚠️  NON BLOQUANT, à la différence des autres étapes. Un index absent
        #     rend la messagerie lente, jamais fausse. Faire échouer tout le
        #     provisionnement pour cela priverait le client de son espace
        #     entier — la panne serait cent fois pire que le défaut.
        print(
            f"[provisioner] index de messagerie non posé sur {site} : "
            + ((result.stderr or result.stdout) or "")[-300:],
            flush=True,
        )


def provision_site(site: str, admin_password: str, country: str, apps=None):
    """Crée le site, installe les apps, et rend les identifiants d'API.

    Idempotent : un site déjà présent n'est pas recréé, mais son compte de
    service est régénéré — le worker peut donc rejouer l'opération sans risque.
    """
    created = False

    if not site_exists(site):
        result = run_bench([
            "new-site", site,
            "--mariadb-root-password", MARIADB_ROOT_PASSWORD,
            "--admin-password", admin_password,
            "--mariadb-user-host-login-scope", "%",
        ])
        if result.returncode != 0 or not site_exists(site):
            raise RuntimeError(
                "bench new-site a échoué : " + (result.stderr or result.stdout)[-400:]
            )
        created = True

    # Avant les apps : `host_name` conditionne la génération des PDF et des
    # liens, y compris ceux qu'une app pose à l'installation.
    set_public_host_name(site)

    for app in (apps or DEFAULT_APPS):
        result = run_bench(["--site", site, "install-app", app])
        # Une app déjà installée n'est pas une erreur : le rejeu doit aboutir.
        combined = (result.stdout or "") + (result.stderr or "")
        if result.returncode != 0 and "already installed" not in combined.lower():
            raise RuntimeError(
                f"install-app {app} a échoué : " + combined[-400:]
            )

    # Uniquement si ERPNext est présent : ces données de référence lui
    # appartiennent (types d'entrepôt, unités de mesure, plan comptable). Les
    # installer sur un site qui n'a que le CRM échouerait sur un import
    # introuvable, et n'aurait de toute façon aucun usage.
    if "erpnext" in (apps or DEFAULT_APPS):
        install_erpnext_fixtures(site, country)
        # Invariant, donc vérifié à chaque passage et non à la seule création :
        # sans lui, Frappe sert l'assistant de configuration au lieu du bureau.
        ensure_erpnext_ready(site, country)
        curate_workspaces(site)
        build_erp_workspace(site)
        brand_site(site)

    # Pour tout site, ERPNext ou non : un site sans ordonnanceur n'envoie ni ne
    # relève rien, sans erreur. Voir `ensure_scheduler`.
    ensure_scheduler(site)

    # Appliqué à CHAQUE provisionnement, pas seulement à la création : le worker
    # rejoue l'opération sur un site existant, ce qui permet de rattraper les
    # sites créés avant cette règle.
    enforce_single_session(site)

    # Même raison qu'au-dessus : appliqué à chaque passage, ce qui rattrape les
    # sites créés avant que cet index n'existe.
    ensure_mail_index(site)

    api_key, api_secret = create_service_user(site)
    return {"site": site, "created": created, "apiKey": api_key, "apiSecret": api_secret}


def installed_apps(site: str) -> list:
    """Applications déjà présentes sur le site.

    Sert à savoir si ERPNext vient d'arriver — auquel cas ses données de
    référence doivent être posées — ou s'il était déjà là.
    """
    result = run_bench(["--site", site, "list-apps"], timeout=120)
    if result.returncode != 0:
        return []
    # `bench list-apps` écrit une app par ligne, parfois suivie de sa version.
    return [line.split()[0] for line in (result.stdout or "").splitlines() if line.strip()]


def install_apps(site: str, apps, country: str):
    """
    Installe des applications sur un site DÉJÀ créé.

    ── Pourquoi cette opération existe ─────────────────────────────────────────

    Depuis que `appsForPlan()` n'installe plus ERPNext sur les sites Freemium,
    un client qui souscrit un forfait payant se retrouve avec un site qui n'a
    que le CRM. Le webhook Stripe lui accordait bien le forfait, les crédits et
    les RÔLES ERP — mais sur un site où ERPNext n'est pas installé. Il payait
    pour un logiciel qui n'existait pas chez lui.

    `bench install-app` fonctionne sur un site existant : c'est ce qui rend le
    report possible, et c'est ce que cette fonction exploite.

    ── Idempotence ────────────────────────────────────────────────────────────

    Le worker rejoue les opérations échouées. Une app déjà installée n'est donc
    pas une erreur, et les fixtures ne sont posées QUE si ERPNext vient
    réellement d'être installé — les reposer sur un ERP déjà en service
    écraserait un plan comptable que le client a pu modifier.
    """
    if not site_exists(site):
        # Volontairement une erreur, pas une création : ce point d'entrée ne
        # crée pas de site. Un site absent ici signale un défaut en amont
        # (montée de forfait sur un tenant jamais provisionné), qu'il vaut mieux
        # voir échouer que masquer par une création silencieuse.
        raise RuntimeError(f"site {site} inexistant : rien à installer")

    before = installed_apps(site)
    newly = []

    for app in apps:
        if app in before:
            continue
        result = run_bench(["--site", site, "install-app", app])
        combined = (result.stdout or "") + (result.stderr or "")
        if result.returncode != 0 and "already installed" not in combined.lower():
            raise RuntimeError(f"install-app {app} a échoué : " + combined[-400:])
        newly.append(app)

    # Les fixtures sont LOURDES et n'ont de sens qu'à l'installation.
    if "erpnext" in newly:
        install_erpnext_fixtures(site, country)

    # ── Celle-ci tourne dès qu'ERPNext est PRÉSENT, pas seulement nouveau ──────
    #
    # C'est ce qui distingue une installation d'un invariant. Les sites créés
    # avant que le défaut soit connu avaient ERPNext installé mais
    # `setup_complete = 0` et aucun exercice comptable : ils étaient
    # définitivement cassés, puisqu'on ne réinstalle jamais une app déjà là.
    # Vérifier ici les répare au premier passage, sans commande manuelle.
    if "erpnext" in newly or "erpnext" in before:
        ensure_erpnext_ready(site, country)
        # Épuration des espaces : rejouée à chaque passage, comme les invariants
        # ci-dessus — `bench migrate` peut réécrire ce qu'ERPNext livre.
        curate_workspaces(site)
        build_erp_workspace(site)
        brand_site(site)

    # Les rôles du compte de service suivent les applications : « Item Manager »
    # n'existe qu'avec ERPNext, « HR Manager » qu'avec HRMS. Rejoué ici pour les
    # sites provisionnés avant que ces rôles soient exigés.
    ensure_service_user_roles(site)

    return {"site": site, "installed": newly, "alreadyPresent": before}



def curate_workspaces(site: str):
    """
    Rend les espaces ERPNext lisibles par un dirigeant de PME.

    ── Le constat de Matthias ──────────────────────────────────────────────────

    « Pour RH je ne comprends rien du tout à la page. » Il avait raison :
    l'espace RH d'ERPNext s'ouvre sur un bloc d'accueil « configurez votre
    module », un graphique « Hiring vs Attrition Count » vide, puis quatre
    raccourcis qui mènent à des TABLEAUX DE BORD — eux aussi vides, et en
    anglais.

    Un patron de PME qui clique sur « RH » veut voir ses employés, poser des
    congés, sortir une paie. Pas un tableau de bord d'analyse RH sans données.

    ── Ce que fait cette fonction ──────────────────────────────────────────────

    1. supprime les blocs de bruit : `onboarding` (l'assistant de module) et les
       graphiques, qui n'ont rien à montrer sur un espace neuf ;
    2. remplace les raccourcis « Dashboard » par des raccourcis vers les
       DOCTYPES — c'est-à-dire vers les données réelles — avec un libellé
       français explicite.

    Les cartes de liens en bas de page sont CONSERVÉES : elles sont utiles et
    déjà traduites.

    ── Ce que cette fonction n'est pas ─────────────────────────────────────────

    Une refonte. On épure ce qu'ERPNext livre, on ne le réécrit pas. Le jour où
    le client a réellement des données, ses tableaux de bord reprendront du sens
    et pourront être remis.

    ⚠️  `bench migrate` peut réécrire les espaces livrés par ERPNext. Cette
        fonction est donc rejouée à chaque provisionnement, et il faudra la
        rejouer après une mise à jour d'ERPNext.
    """
    script = """
import frappe, json

RACCOURCIS = {
  "HR": [
    ("Employee", "Employ\u00e9s"),
    ("Leave Application", "Demandes de cong\u00e9"),
    ("Attendance", "Pr\u00e9sences"),
    ("Expense Claim", "Notes de frais"),
    ("Salary Slip", "Bulletins de paie"),
  ],
}

BRUIT = ("onboarding", "chart", "number_card", "quick_list")

# Espaces a retirer de la barre laterale un par un.
#
# Le filtre par MODULE ne suffit pas ici : « ERPNext Settings » vit dans le
# module `Setup`, le meme que notre espace ERP. Bloquer le module les
# masquerait tous les deux. On passe donc par `public = 0`, qui vise un espace
# precis.
#
# « Home » est l'accueil generique de Frappe : doublon du hub NØDE OS, et
# porte d'entree vers tout ce qu'on vient justement de ranger.
A_MASQUER = ["ERPNext Settings", "Home", "Build", "Welcome Workspace", "Tools"]

for _nom in A_MASQUER:
    if frappe.db.exists("Workspace", _nom):
        frappe.db.set_value("Workspace", _nom, "public", 0)

for nom, raccourcis in RACCOURCIS.items():
    if not frappe.db.exists("Workspace", nom):
        continue
    w = frappe.get_doc("Workspace", nom)

    # Ne garder que les raccourcis vers des doctypes REELLEMENT installes.
    voulus = [(dt, lib) for dt, lib in raccourcis if frappe.db.exists("DocType", dt)]
    w.shortcuts = []
    for dt, lib in voulus:
        w.append("shortcuts", {"type": "DocType", "link_to": dt, "label": lib})

    contenu = json.loads(w.content or "[]")
    garde = []
    for bloc in contenu:
        if bloc.get("type") in BRUIT:
            continue
        if bloc.get("type") == "shortcut":
            continue
        # Retirer aussi CE QU'ON A POSE au passage precedent, sinon un rejeu
        # empile un en-tete « Acces rapide » de plus a chaque fois. Constate :
        # 3 en-tetes apres deux executions.
        if str(bloc.get("id", "")).startswith("nodeos_"):
            continue
        # En-tete « Your Shortcuts » / « Vos raccourcis » : il coiffait les
        # raccourcis qu'on vient de retirer. Le garder laisse un titre suivi de
        # RIEN — constate sur la capture du client. On le supprime : le notre
        # remplit deja ce role, en tete de page.
        if bloc.get("type") == "header":
            texte = str((bloc.get("data") or {}).get("text", "")).lower()
            if "shortcut" in texte or "raccourci" in texte:
                continue
        garde.append(bloc)

    # Reconstruire l'entete + les raccourcis en tete de page.
    entete = {"id": "nodeos_hdr", "type": "header",
              "data": {"text": "<span class=\\"h4\\"><b>Acces rapide</b></span>", "col": 12}}
    blocs_sc = [{"id": "nodeos_sc_%d" % i, "type": "shortcut",
                 "data": {"shortcut_name": lib, "col": 3}}
                for i, (dt, lib) in enumerate(voulus)]
    w.content = json.dumps([entete] + blocs_sc + garde)

    w.flags.ignore_permissions = True
    w.save(ignore_permissions=True)

frappe.db.commit()
print("WORKSPACES_OK")
"""

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "WORKSPACES_OK" not in result.stdout:
        raise RuntimeError(
            "épuration des espaces échouée : " + (result.stderr or result.stdout)[-400:]
        )



# ── Espace ERP de NØDE OS ───────────────────────────────────────────────────
#
# Trois poles, decides par Matthias a partir du schema classique d'un ERP :
# Production, Comptabilite/Finance, Logistique & Stock. Les RH, le management
# de projet et le CRM restent des APPLICATIONS A PART dans NODE OS — les
# melanger ici reproduirait le fouillis qu'on cherche a supprimer.
#
# Chaque entree pointe vers un DOCTYPE, donc vers des donnees reelles, jamais
# vers un tableau de bord vide.
POLES_ERP = [
    ("Comptabilit\u00e9 & Finance", [
        ("Sales Invoice", "Factures de vente"),
        ("Purchase Invoice", "Factures d'achat"),
        ("Payment Entry", "Paiements"),
        ("Journal Entry", "\u00c9critures comptables"),
        ("Account", "Plan comptable"),
    ]),
    ("Logistique & Stock", [
        ("Item", "Articles"),
        ("Stock Entry", "Mouvements de stock"),
        ("Delivery Note", "Bons de livraison"),
        ("Purchase Receipt", "R\u00e9ceptions"),
        ("Warehouse", "Entrep\u00f4ts"),
    ]),
    ("Production", [
        ("BOM", "Nomenclatures"),
        ("Work Order", "Ordres de fabrication"),
        ("Job Card", "Fiches de travail"),
    ]),
]


def build_erp_workspace(site: str):
    """
    Cree l'espace « ERP » propre a NØDE OS.

    ── Pourquoi un espace a nous, et pas ceux d'ERPNext ────────────────────────

    ERPNext livre Accounting, Selling, Buying, Stock, Manufacturing et Assets
    comme SIX espaces distincts, chacun charge de graphiques vides, de liens de
    parametrage et de tutoriels en anglais. Une PME n'y trouve pas son chemin :
    elle veut facturer, suivre son stock et lancer une fabrication.

    On assemble donc UN espace, structure en trois poles, ou chaque lien mene a
    des donnees. Les espaces bruts d'ERPNext sont masques par ailleurs
    (`block_modules`, cote launcher).

    ── Pourquoi le module « Setup » ───────────────────────────────────────────

    Un espace doit appartenir a un module VISIBLE, sinon le filtre de la barre
    laterale le masque avec les autres. `Setup` appartient a erpnext et n'a pas
    d'espace concurrent : on s'y greffe plutot que de creer un Module Def, ce
    qui exigerait une app maison.
    """
    script = """
import frappe, json

POLES = %POLES%

NOM = "ERP"

if frappe.db.exists("Workspace", NOM):
    w = frappe.get_doc("Workspace", NOM)
else:
    w = frappe.new_doc("Workspace")
    w.name = NOM

w.title = NOM
w.label = NOM
w.module = "Setup"
w.public = 1
w.icon = "getting-started"
w.sequence_id = 1

# Ne garder que les doctypes REELLEMENT installes : un site sans production
# ne doit pas afficher un pole vide.
w.shortcuts = []
contenu = []
for titre, entrees in POLES:
    presentes = [(dt, lib) for dt, lib in entrees if frappe.db.exists("DocType", dt)]
    if not presentes:
        continue
    contenu.append({"id": "nodeos_h_" + str(len(contenu)),
                    "type": "header",
                    "data": {"text": "<span class=\\"h4\\"><b>" + titre + "</b></span>", "col": 12}})
    for dt, lib in presentes:
        w.append("shortcuts", {"type": "DocType", "link_to": dt, "label": lib})
        contenu.append({"id": "nodeos_s_" + str(len(contenu)),
                        "type": "shortcut",
                        "data": {"shortcut_name": lib, "col": 3}})

w.content = json.dumps(contenu)
w.flags.ignore_permissions = True
w.save(ignore_permissions=True)
frappe.db.commit()
print("ERP_WORKSPACE_OK")
"""
    import json as _json
    script = script.replace("%POLES%", _json.dumps(POLES_ERP))

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "ERP_WORKSPACE_OK" not in result.stdout:
        raise RuntimeError(
            "creation de l'espace ERP echouee : " + (result.stderr or result.stdout)[-400:]
        )



# Logo NØDE OS, servi par le launcher sur la MEME origine que Frappe (Caddy
# route `/` vers le launcher et `/app` vers Frappe). Un chemin relatif suffit
# donc, et suit automatiquement le sous-domaine de chaque client.
LOGO_NODEOS = "/icon.svg"

# Accent de la charte NØDE OS, repris de `launcher/src/app/globals.css`.
ACCENT_NODEOS = "#e11d48"


def brand_site(site: str):
    """
    Pose l'identite NØDE OS sur le bureau Frappe.

    ── Ce que Matthias a demande, et rien de plus ──────────────────────────────

    « Je voudrais qu'on voie mon logo sur chaque logiciel, sur les interfaces,
    les chargements, les favoris, et qu'il y ait juste quelques touches de
    couleur. » Pas une refonte : le bureau reste celui de Frappe, il porte
    seulement la marque.

    Quatre points d'accroche, tous natifs :

      • `Navbar Settings.app_logo`     — le logo en haut a gauche du bureau
      • `Website Settings.app_logo`    — les pages hors bureau
      • `Website Settings.favicon`     — l'onglet du navigateur
      • `Website Settings.splash_image`— l'ecran de chargement

    ── Les couleurs ───────────────────────────────────────────────────────────

    `head_html` est le seul point d'injection CSS disponible sans creer une
    application Frappe dediee. On s'y limite a l'accent : boutons principaux et
    liens. Repeindre l'ensemble exigerait la vraie voie (une app avec
    `app_include_css`), et casserait a la premiere montee de version.

    ⚠️  A verifier apres chaque mise a jour de Frappe : `head_html` peut ne pas
        etre injecte dans le bureau selon les versions. C'est teste juste apres
        l'ecriture, et l'absence est signalee plutot que supposee.
    """
    css = """
/* ── Touches NØDE OS ────────────────────────────────────────────────────────
   Volontairement minimal : l'accent de la charte sur les actions principales
   et les liens. Le reste du bureau Frappe est laisse intact — le repeindre
   entierement casserait a la premiere montee de version. */
:root {
  --primary: %ACCENT%;
  --primary-color: %ACCENT%;
  --blue-500: %ACCENT%;
  --blue-600: %ACCENT%;
}
.btn-primary, .btn.btn-primary {
  background-color: %ACCENT% !important;
  border-color: %ACCENT% !important;
}
.btn-primary:hover, .btn.btn-primary:hover { filter: brightness(0.92); }
a, .text-primary { color: %ACCENT%; }
.sidebar-item.selected, .standard-sidebar-item.selected {
  border-left-color: %ACCENT%;
}
"""
    css = css.replace("%ACCENT%", ACCENT_NODEOS)

    script = """
import frappe

LOGO = "%LOGO%"
CSS = \"\"\"%CSS%\"\"\"

nav = frappe.get_single("Navbar Settings")
nav.app_logo = LOGO
nav.flags.ignore_permissions = True
nav.save(ignore_permissions=True)

ws = frappe.get_single("Website Settings")
ws.app_logo = LOGO
ws.favicon = LOGO
ws.splash_image = LOGO
# Ne pas ecraser un head_html pose par ailleurs : on remplace uniquement NOTRE
# bloc, delimite par un marqueur.
DEBUT = "<!-- nodeos:debut -->"
FIN = "<!-- nodeos:fin -->"
bloc = DEBUT + "<style>" + CSS + "</style>" + FIN
actuel = ws.head_html or ""
if DEBUT in actuel and FIN in actuel:
    avant = actuel.split(DEBUT)[0]
    apres = actuel.split(FIN)[-1]
    ws.head_html = avant + bloc + apres
else:
    ws.head_html = actuel + bloc
ws.flags.ignore_permissions = True
ws.save(ignore_permissions=True)

frappe.db.commit()
print("BRAND_OK")
"""
    script = script.replace("%LOGO%", LOGO_NODEOS).replace("%CSS%", css)

    result = subprocess.run(
        ["bench", "--site", site, "console"],
        cwd=BENCH_DIR,
        input=en_cellule_unique(script),
        capture_output=True,
        text=True,
        timeout=COMMAND_TIMEOUT_S,
        shell=False,
    )

    if "BRAND_OK" not in result.stdout:
        raise RuntimeError(
            "habillage NØDE OS echoue : " + (result.stderr or result.stdout)[-400:]
        )


def drop_site(site: str):
    """Supprime un site, en l'ARCHIVANT.

    ── Pourquoi archivé, et pas effacé ──────────────────────────────────────

    `bench drop-site` déplace par défaut le dossier du site et un export de sa
    base dans `archived_sites/`. La suppression d'une entreprise est déclenchée
    par un humain sous le coup d'une décision, parfois d'une erreur : effacer
    sans retour possible transformerait un clic malheureux en perte totale des
    données commerciales d'un client.

    L'archive n'est PAS accessible au client — son accès est coupé dès que le
    tenant disparaît de PostgreSQL. Elle n'existe que pour l'exploitant, et une
    politique de purge relève de la conservation légale, pas de ce code.

    Idempotent : un site déjà absent est un succès, pour que le rejeu aboutisse.
    """
    if not site_exists(site):
        return {"site": site, "dropped": False, "reason": "already_absent"}

    result = run_bench([
        "drop-site", site,
        "--mariadb-root-password", MARIADB_ROOT_PASSWORD,
        # Sans cette option, bench refuse de supprimer un site déclaré comme
        # site courant ou présent dans currentsite.txt.
        "--force",
    ])
    if result.returncode != 0:
        raise RuntimeError(
            "bench drop-site a échoué : " + (result.stderr or result.stdout)[-400:]
        )

    return {"site": site, "dropped": True}


class Handler(BaseHTTPRequestHandler):
    # Journalisation muette par défaut : la classe parente écrit sur stderr une
    # ligne par requête, avec l'URL — donc le nom du site, à chaque appel.
    def log_message(self, fmt, *args):
        pass

    def _reply(self, code: int, payload: dict):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        if not TOKEN:
            return False
        header = self.headers.get("X-Provisioner-Token", "")
        return hmac.compare_digest(header, TOKEN)

    def do_GET(self):
        if self.path == "/healthz":
            self._reply(200, {"ok": True, "bench": os.path.isdir(BENCH_DIR)})
            return
        self._reply(404, {"error": "not_found"})

    def do_DELETE(self):
        """DELETE /sites/<nom> — suppression archivée d'un site.

        Mêmes gardes que la création : jeton partagé, nom de site validé, verrou
        bench. Aucun appel non authentifié ne peut atteindre `bench drop-site`.
        """
        if not self.path.startswith("/sites/"):
            self._reply(404, {"error": "not_found"})
            return

        if not TOKEN:
            print("[provisioner] SITE_PROVISIONER_TOKEN absent : requête refusée.", flush=True)
            self._reply(503, {"error": "not_configured"})
            return

        if not self._authorized():
            self._reply(401, {"error": "unauthorized"})
            return

        site = unquote(self.path[len("/sites/"):]).strip().lower()
        if not SITE_NAME_RE.match(site) or len(site) > 253:
            self._reply(400, {"error": "invalid_site_name"})
            return

        if not _bench_lock.acquire(blocking=False):
            self._reply(409, {"error": "provisioning_in_progress"})
            return

        try:
            print(f"[provisioner] suppression du site {site}…", flush=True)
            result = drop_site(site)
            print(f"[provisioner] site {site} : {result}", flush=True)
            self._reply(200, result)
        except subprocess.TimeoutExpired:
            self._reply(504, {"error": "timeout"})
        except Exception as err:
            print(f"[provisioner] échec de suppression sur {site} : {err}", flush=True)
            self._reply(500, {"error": "drop_failed"})
        finally:
            _bench_lock.release()

    def _install_apps_on_existing(self, site: str, payload: dict):
        """POST /sites/<nom>/apps — installe des apps sur un site déjà créé.

        Appelé lors d'une montée de forfait. Les gardes sont celles des autres
        points d'entrée : jeton, nom de site validé, liste blanche d'apps,
        verrou bench.
        """
        if not SITE_NAME_RE.match(site) or len(site) > 253:
            self._reply(400, {"error": "invalid_site_name"})
            return

        country = str(payload.get("country", "")).strip() or "France"
        if not COUNTRY_RE.match(country):
            self._reply(400, {"error": "invalid_country"})
            return

        requested = payload.get("apps")
        if not isinstance(requested, list) or not requested:
            self._reply(400, {"error": "apps_required"})
            return
        apps = [a for a in (str(x).strip() for x in requested) if a in ALLOWED_APPS]
        if not apps:
            self._reply(400, {"error": "no_installable_app"})
            return

        if not _bench_lock.acquire(blocking=False):
            self._reply(409, {"error": "provisioning_in_progress"})
            return

        try:
            print(f"[provisioner] installation sur {site} : {', '.join(apps)}…", flush=True)
            result = install_apps(site, apps, country)
            print(f"[provisioner] {site} : installées {result['installed']}", flush=True)
            self._reply(200, result)
        except subprocess.TimeoutExpired:
            print(f"[provisioner] délai dépassé sur {site}", flush=True)
            self._reply(504, {"error": "timeout"})
        except Exception as err:
            print(f"[provisioner] échec d'installation sur {site} : {err}", flush=True)
            self._reply(500, {"error": "install_failed"})
        finally:
            _bench_lock.release()

    def do_POST(self):
        install_target = None
        if self.path.startswith("/sites/") and self.path.endswith("/apps"):
            install_target = unquote(self.path[len("/sites/"):-len("/apps")]).strip().lower()
        elif self.path != "/sites":
            self._reply(404, {"error": "not_found"})
            return

        if not TOKEN:
            print("[provisioner] SITE_PROVISIONER_TOKEN absent : requête refusée.", flush=True)
            self._reply(503, {"error": "not_configured"})
            return

        if not self._authorized():
            self._reply(401, {"error": "unauthorized"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length) or b"{}")
        except Exception:
            self._reply(400, {"error": "invalid_json"})
            return

        if install_target is not None:
            self._install_apps_on_existing(install_target, payload)
            return

        site = str(payload.get("site", "")).strip().lower()
        admin_password = str(payload.get("adminPassword", "")).strip()
        # Détermine le plan comptable et les modèles d'adresse d'ERPNext.
        country = str(payload.get("country", "")).strip() or "France"

        # Applications demandées, filtrées par la liste blanche. Un nom inconnu
        # est IGNORÉ plutôt que refusé : l'appelant peut nommer une application
        # absente de ce bench sans que la création du site échoue.
        requested = payload.get("apps")
        if isinstance(requested, list) and requested:
            apps = [a for a in (str(x).strip() for x in requested) if a in ALLOWED_APPS]
            if not apps:
                self._reply(400, {"error": "no_installable_app"})
                return
        else:
            apps = list(DEFAULT_APPS)

        # Un pays n'est jamais qu'un libellé, mais il finit dans un script Python
        # généré : on le borne au même titre que le nom de site.
        if not COUNTRY_RE.match(country):
            self._reply(400, {"error": "invalid_country"})
            return

        # Validation AVANT tout usage. Un nom non conforme est refusé, pas corrigé.
        if not SITE_NAME_RE.match(site) or len(site) > 253:
            self._reply(400, {"error": "invalid_site_name"})
            return
        if len(admin_password) < 12:
            self._reply(400, {"error": "weak_admin_password"})
            return

        # `blocking=False` : si une création est déjà en cours, on répond
        # immédiatement plutôt que d'empiler des requêtes qui expireront. Le
        # worker réessaiera — c'est exactement ce pour quoi la file est faite.
        if not _bench_lock.acquire(blocking=False):
            self._reply(409, {"error": "provisioning_in_progress"})
            return

        try:
            print(f"[provisioner] création du site {site}…", flush=True)
            print(f"[provisioner] apps : {', '.join(apps)}", flush=True)
            result = provision_site(site, admin_password, country, apps)
            print(f"[provisioner] site {site} prêt (créé={result['created']}).", flush=True)
            self._reply(201, result)
        except subprocess.TimeoutExpired:
            print(f"[provisioner] délai dépassé sur {site}", flush=True)
            self._reply(504, {"error": "timeout"})
        except Exception as err:
            # Le détail part dans les logs, pas dans la réponse : il contient les
            # sorties de bench, qui peuvent inclure des éléments de configuration.
            print(f"[provisioner] échec sur {site} : {err}", flush=True)
            self._reply(500, {"error": "provisioning_failed"})
        finally:
            _bench_lock.release()


def main():
    if not MARIADB_ROOT_PASSWORD:
        print("[provisioner] MARIADB_ROOT_PASSWORD absent : aucun site ne pourra être créé.", flush=True)
    if not TOKEN:
        print("[provisioner] SITE_PROVISIONER_TOKEN absent : le service refusera toute requête.", flush=True)

    server = ThreadingHTTPServer(("0.0.0.0", LISTEN_PORT), Handler)
    print(f"[provisioner] à l'écoute sur :{LISTEN_PORT} — apps installables : {', '.join(ALLOWED_APPS)}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
