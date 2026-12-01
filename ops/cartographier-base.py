#!/usr/bin/env python3
"""Rend `docs/base-de-donnees.md` à partir du relevé de `cartographier-base.sh`.

Ce fichier porte la SEULE partie écrite à la main : le classement des tables par
domaine et la phrase qui dit à quoi sert chacune. Tout le reste (colonnes, clés,
cloisonnement, tailles) vient du catalogue de PostgreSQL.

⚠️  Une table créée par une migration et oubliée ici n'est pas perdue : elle
    sort dans « À classer », en tête du document. C'est voulu.
"""

import datetime
import json
import re
import sys

# ── Le classement, écrit à la main ──────────────────────────────────────────
#
# (titre du domaine, phrase d'introduction, [(table, à quoi elle sert), …])
DOMAINES = [
    (
        "Le socle : entreprises, personnes, droits",
        "Tout part de `tenants`. Chaque autre table cloisonnée porte un `tenant_id` qui y renvoie.",
        [
            ("tenants", "Une ligne par entreprise cliente : forfait, sièges, crédits, identifiants Stripe, et l'adresse de SON site Frappe (`frappe_site`) avec la clé de service qui y donne accès (secret chiffré)."),
            ("users", "Les personnes d'une entreprise : adresse, nom, rôle (Dirigeant ou salarié), désactivation, et la photo de profil (`avatar`, en octets)."),
            ("invitations", "Invitations à rejoindre une entreprise : jeton, rôle proposé, expiration, acceptation. Le siège n'est facturé qu'à l'acceptation."),
            ("user_app_roles", "Le rôle Frappe de chaque personne dans chaque logiciel (ERP, RH, CRM…) : c'est ce que le launcher pousse vers Frappe."),
            ("app_role_catalog", "Catalogue FERMÉ des rôles attribuables par logiciel, avec le forfait minimal. Référentiel commun à toutes les entreprises."),
            ("tenant_modules", "Les logiciels qu'une entreprise a choisi d'afficher."),
            ("user_page_access", "Liste de REFUS, page par page : ce que le Dirigeant a masqué à tel salarié. Confort d'affichage, pas une sécurité — la sécurité, ce sont les rôles Frappe."),
            ("atelier_plans", "Le PLAN de l'atelier en 3D d'une entreprise (migration 086) : dimensions de la pièce, murs, cloisons, zones, et pour chaque poste de travail d'ERPNext sa place, sa forme, le nom affiché, ses caractéristiques, et les liens entre machines (flux, convoyeur, temps de transport). Un JSON par entreprise, `version` pour ne pas écraser l'enregistrement d'un autre. Aucune donnée de personne."),
            ("erp_metiers", "Le MÉTIER que le Dirigeant a choisi pour son entreprise (atelier, bâtiment, négoce, conseil, assurance, ou tout l'ERP), et les écrans de l'ERP qu'il a cochés ou décochés en plus — gardés comme des écarts au métier, dont le catalogue vit dans le code. Une ligne par entreprise qui a CHOISI ; aucune pour les autres, qui voient tout l'ERP. Confort d'affichage, comme `user_page_access` : ni un droit, ni une protection. Aucune donnée de personne."),
            ("visites_guidees", "Ce que chaque personne a déjà suivi des visites guidées (le tour de l'accueil, un geste par logiciel) : le nom de la visite et son issue — suivie ou passée. Rien d'autre : ni étapes, ni contenu. Sert à ne pas reproposer."),
            ("accompagnement", "Où en est chaque Dirigeant dans l'accompagnement de la mise en route (la fenêtre en bas à droite) : ouverte, en pause ou terminée, l'étape à l'écran, et les étapes qu'il a déclarées faites ou passées À LA MAIN — des noms d'étapes, rien de ce qu'il a saisi dans ses logiciels : ce qui est fait se constate dans ses données. Une ligne par personne, partie avec elle. Le rôle d'exploitation n'y lit que l'état et les dates."),
        ],
    ),
    (
        "Les annuaires hors cloisonnement (tables « lookup »)",
        "Avant de savoir QUI parle, l'application ne peut pas poser de contexte d'entreprise : une table cloisonnée lui répondrait « rien ». Ces tables minimales, tenues à jour par des DÉCLENCHEURS, répondent à la seule question nécessaire (quelle entreprise ?), sans rien exposer d'autre.",
        [
            ("user_directory", "adresse e-mail → entreprise. Sert à la connexion. Alimentée par déclencheur depuis `users`."),
            ("site_lookup", "nom d'hôte du site Frappe → entreprise. Sert au routage par sous-domaine. Déclencheur depuis `tenants`."),
            ("invitation_lookup", "jeton d'invitation → entreprise. Déclencheur depuis `invitations`."),
            ("onboarding_lookup", "jeton d'onboarding → entreprise. Déclencheur depuis `tenants`."),
            ("stripe_customer_lookup", "client Stripe → entreprise, pour les webhooks (qui arrivent sans session). Déclencheur depuis `tenants`."),
            ("past_due_lookup", "Les entreprises en impayé, pour la tâche de relance. Déclencheur depuis `tenants`."),
            ("credits_annuels_lookup", "Les abonnements annuels dont les crédits mensuels sont à renouveler. Déclencheur depuis `tenants`."),
        ],
    ),
    (
        "Inscription, connexion, sécurité",
        "Tables d'AVANT la session : elles ne peuvent pas être cloisonnées par entreprise, elles sont donc bornées autrement (jetons à usage unique, empreintes, expirations courtes).",
        [
            ("email_verifications", "Code à 6 chiffres envoyé à l'inscription. Seule l'EMPREINTE du code est stockée."),
            ("password_resets", "Demandes de réinitialisation : empreinte du jeton, expiration, usage unique."),
            ("sso_tickets", "Ticket de passage entre le domaine racine et le sous-domaine d'une entreprise après une connexion Google/Microsoft. Vie très courte, usage unique."),
            ("rate_limits", "Compteurs de limitation de débit (connexion, mot de passe oublié, inscription…) par fenêtre de temps."),
            ("parcours_inscription", "Entonnoir d'inscription ANONYME : jusqu'à quelle étape est allé un visiteur, ce qu'il a tenté (une adresse envoyée, un bouton Google ou Microsoft) et de quel site il arrivait. Aucune identité."),
            ("inscription_refus", "Les refus rencontrés pendant l'inscription : un COMPTEUR par jour, par écran et par motif (« adresse déjà utilisée », « code incorrect »…). Aucune ligne par visiteur."),
            ("onboarding_brouillons", "Fiches proposées par l'assistant d'onboarding (lecture de fichiers Excel/PDF) en attente d'import dans l'ERP. Expirent."),
        ],
    ),
    (
        "Abonnement et facturation (Stripe)",
        "Stripe est la source de vérité de la facturation ; ces tables en gardent la trace utile et rendent les webhooks idempotents.",
        [
            ("stripe_events", "Chaque événement Stripe reçu, une seule fois (`event_id` unique) : c'est ce qui empêche de provisionner ou de créditer deux fois."),
            ("billing_relances", "Relances d'impayé déjà envoyées, par épisode et par palier — pour ne jamais envoyer deux fois la même."),
            ("instantanes_abonnement", "Photo QUOTIDIENNE de chaque abonnement (forfait, sièges, MRR). Un jour perdu ne se reconstruit pas : c'est la base du churn et du NRR."),
        ],
    ),
    (
        "Crédits et intelligence artificielle",
        "Le solde vit sur `tenants` ; chaque mouvement est écrit ici, avec le solde qui en résulte.",
        [
            ("credit_transactions", "Le grand livre des crédits : débit, recharge, renouvellement, avec `balance_after`. Append-only."),
            ("ventes_recharges", "Les recharges de crédits VENDUES : une ligne par paiement abouti, avec le montant lu sur le paiement (hors taxes et toutes taxes) — ou repris du catalogue pour les achats d'avant le 12/10/2026, et la ligne le dit. C'est ce que l'écran d'exploitation additionne. Ni facture ni comptabilité : les deux sont chez Stripe."),
            ("llm_usage", "Un enregistrement par appel à un modèle : fonction, modèle, jetons, coût réel en micro-euros, latence. Sert à l'écran « qui consomme »."),
            ("ai_preferences", "Réglages de l'assistant : ligne sans `user_id` = réglage d'entreprise, avec = surcharge personnelle, résolue champ par champ."),
            ("ia_conversations", "Les conversations de l'assistant généraliste, par PERSONNE (sorties du localStorage)."),
            ("ia_messages", "Les messages de ces conversations. Supprimés en cascade avec la conversation."),
        ],
    ),
    (
        "Sessions IA (enregistrement et analyse de réunions)",
        "Données les plus sensibles du produit : voix, transcription, et parfois un entretien individuel.",
        [
            ("ia_sessions", "Une session : chemin de l'audio (le fichier vit dans un volume, pas en base), transcription, locuteurs, rapport, horodatage du CONSENTEMENT, visibilité."),
            ("ia_session_acces", "Journal : qui a écouté ou supprimé la session d'un autre. Sans clé étrangère, exprès — la trace doit survivre à la suppression."),
        ],
    ),
    (
        "Documents d'entreprise (base de connaissances des assistants)",
        "Ce qu'une entreprise dépose pour que ses assistants le lisent et le citent. Le texte est en base ; l'original, dans un volume.",
        [
            ("documents_entreprise", "Un document déposé : nom, nature, empreinte (pas de doublon), chemin de l'ORIGINAL sur le volume `documents_entreprise`, état de la lecture et ce qui n'a pas été lu, et s'il est « écrit par un tiers » (migration 093 : ses passages se lisent alors comme un texte extérieur)."),
            ("documents_passages", "Son texte découpé en passages d'environ 1 500 caractères, avec la page d'un PDF et l'index de recherche plein texte (français, sans accents). Supprimés en cascade avec le document."),
            ("documents_ocr_mois", "Les pages lues par le service de lecture, par entreprise et par mois : le quota. À part, pour qu'un document retiré ne rende pas ses pages."),
        ],
    ),
    (
        "Autopilot et Atelier",
        "Des tâches planifiées qui agissent avec les droits de LEUR CRÉATEUR, jamais ceux du compte de service.",
        [
            ("autopilot_taches", "La tâche : action, paramètres, créateur, plafond de crédits par jour."),
            ("autopilot_planifications", "Quand elle tourne (récurrence, prochaine occurrence)."),
            ("autopilot_executions", "Chaque exécution : état, tentatives, résultat, crédits débités."),
            ("autopilot_cles", "La clé d'API Frappe PERSONNELLE de chaque personne qui crée des tâches (secret chiffré). C'est elle qui tient « jamais plus de droits que son créateur »."),
            ("atelier_conversations", "Les conversations de l'Atelier (l'agent à outils)."),
            ("atelier_messages", "Leurs messages et appels d'outils. Suppression RESTREINTE, pas en cascade."),
        ],
    ),
    (
        "MarketSeek (études de marché)",
        "",
        [("marketseek_etudes", "Une étude : sujet, plan, sources, sections rédigées, synthèse, étape en cours de la machine à états, crédits débités.")],
    ),
    (
        "Growth Engine (séquences commerciales)",
        "",
        [
            ("growth_sequences", "Une séquence : audience, étapes, règles, boîte d'envoi, journal."),
            ("growth_inscrits", "Les destinataires inscrits à une séquence et où ils en sont."),
            ("growth_envois", "Chaque message parti (ou en échec)."),
            ("growth_desinscriptions", "Les adresses qui ont dit stop. Consultée AVANT tout envoi, pour toujours."),
        ],
    ),
    (
        "Discussions (messagerie d'équipe)",
        "Le mécanisme de Discord : salons, rôles, exceptions. L'ordre des messages vient d'un compteur par entreprise, pas de l'horloge.",
        [
            ("discussion_salons", "Les salons. Un salon s'archive, il ne se supprime pas."),
            ("discussion_messages", "Les messages."),
            ("discussion_roles", "Les rôles, dont le rôle implicite « tout le monde »."),
            ("discussion_attributions", "Qui porte quel rôle."),
            ("discussion_exceptions", "Les permissions d'un rôle ou d'une personne sur UN salon (c'est ce qui ferme un salon)."),
            ("discussion_evenements", "Le fil d'événements relu par les clients connectés (NOTIFY ne porte aucun contenu)."),
            ("discussion_sequences", "Le compteur d'ordre, une ligne par entreprise."),
        ],
    ),
    (
        "Messagerie (boîtes IMAP/SMTP)",
        "Les MESSAGES eux-mêmes vivent chez Frappe (`Communication`). Ici, seulement le rattachement des boîtes. Aucun mot de passe : il est dans `Email Account`, chez Frappe.",
        [
            ("mail_boites", "Une boîte rattachée : adresse, portée (personnelle ou partagée), état de la relève, signature, compte Frappe correspondant, et par où elle envoie — le SMTP de Frappe, ou l'API de Microsoft pour une boîte Microsoft 365 (personnelle, sans mot de passe nulle part ; relevée seulement si son titulaire l'a demandé)."),
            ("mail_releves_microsoft", "Où en est la relève d'une boîte Microsoft 365 dont le titulaire a demandé à recevoir ses messages dans NØDE OS : d'où elle est partie, son curseur (la réception du dernier message traité), le nombre de messages copiés, le motif d'un arrêt d'office et la trace de la dernière passe. AUCUN message : ni objet, ni expéditeur, ni texte — ils sont chez Frappe, comme ceux de toute boîte. Le rôle d'exploitation n'y lit que QUELLES boîtes relever et si cela se passe bien — ni le curseur, ni le détail d'une passe."),
            ("mail_boite_membres", "Qui lit une boîte partagée, et qui peut écrire DEPUIS elle."),
            ("mail_suivis", "Messages marqués « à suivre » par une personne : seulement l'identifiant du message chez Frappe, aucun contenu."),
            ("mail_vus", "Jusqu'où chaque personne a vu chaque boîte : UNE heure, et rien d'autre — c'est ce qui permet de lui dire ce qui est NOUVEAU. Frappe n'a pas d'état de lecture exploitable (son champ `seen` reçoit les chaînes « SEEN »/« UNSEEN » dans une case à cocher). Aucun identifiant de message, aucun objet. Par personne : trois collègues sur une boîte partagée ont chacun leur pastille. Le rôle d'exploitation n'y lit que l'entreprise et l'heure — pas QUELLE boîte a été ouverte."),
            ("mail_lectures", "Les messages qu'une personne a ouverts, ou remis en non lu : l'identifiant du message chez Frappe et un booléen, aucun contenu. C'est ce qui met en gras les messages pas encore ouverts PAR ELLE — ses collègues sur la même boîte ont les leurs. Le rôle d'exploitation n'y lit que l'entreprise et l'heure. Purgé à 13 mois."),
            ("mail_regles_tri", "Règles de tri posées par les personnes : « les messages de cet expéditeur, dans cette boîte, se rangent là ». Une adresse et un mot ; la catégorie de chaque message, elle, est une étiquette chez Frappe."),
        ],
    ),
    (
        "Pointage (borne d'atelier)",
        "Aucune biométrie. Les codes sont scellés (empreinte), jamais lisibles.",
        [
            ("pointage_bornes", "Les appareils autorisés : jeton scellé, blocage après échecs."),
            ("pointage_codes", "Le code personnel de chaque salarié, scellé."),
            ("pointage_reglages", "Réglages par entreprise (longueur des codes)."),
            ("pointage_declarations", "Temps déclarés sur une affaire : début, fin, pièces bonnes et rebutées."),
            ("pointage_temps_masque", "Temps MACHINE sur une affaire, avec le nom de qui l'a lancée et arrêtée."),
        ],
    ),
    (
        "Support",
        "L'exploitant lit en travers du parc, mais écrit toujours CHEZ le client.",
        [
            ("support_tickets", "Une demande : sujet, catégorie, écran d'où elle est partie, cycle résolu → clos → archivé."),
            ("support_messages", "Les échanges d'un ticket."),
        ],
    ),
    (
        "Formations",
        "",
        [
            ("course_progress", "Progression d'une PERSONNE dans un cours : étape, score au quiz, fin."),
            ("cours_exercices", "Les exercices d'une PERSONNE dans ses formations : ouvert quand, constaté fait quand, et ce qui a été vu (« 1 piste créée ») — rien de ce qu'elle a saisi. Une formation n'est validée qu'examen réussi ET exercices faits."),
        ],
    ),
    (
        "Facturation électronique (plateforme agréée)",
        "Ajoutée le 17/09/2026. Tout y est séparé par ENVIRONNEMENT (bac à sable / production) : une facture d'essai ne doit jamais passer pour émise.",
        [
            ("fe_connexions", "Le lien d'une entreprise avec SON compte chez la plateforme : jetons OAuth chiffrés, curseurs de relève, dernière erreur, marque « rompue »."),
            ("fe_factures", "Le registre des factures émises et reçues : identifiant chez la plateforme, document ERPNext correspondant, frise des événements, contenu reçu (JSON)."),
            ("fe_etats_oauth", "États OAuth en attente (10 min, usage unique). Hors cloisonnement : le retour arrive sur le domaine racine, sans session."),
        ],
    ),
    (
        "Connecteurs (agenda, salons, automatisations, comptes reliés)",
        "Ajoutés le 06/10/2026 ; les comptes reliés et le miroir d'agenda, le 07/10/2026. Rien ici n'est une donnée de gestion : des réglages (où envoyer, quoi montrer), des jetons chiffrés, et la mémoire de ce qui a déjà été annoncé ou écrit. Le TEXTE d'un message ou d'un événement n'est conservé nulle part : il est composé à l'envoi, en relisant la fiche chez Frappe.",
        [
            ("agenda_abonnements", "L'abonnement d'agenda d'une PERSONNE : numéro de version du lien, ce qu'elle veut y voir, date et famille de la dernière application qui l'a lu. Le lien lui-même n'est pas stocké : il est signé, et se recalcule."),
            ("connecteurs_canaux", "Un canal de l'entreprise (Slack, Discord, Google Chat, Microsoft Teams, un téléphone prévenu par WhatsApp, ou webhook d'automatisation) : adresse et clé de signature CHIFFRÉES, événements suivis, dernière réponse du service. Le rôle d'exploitation n'y lit que deux colonnes (l'entreprise, en service ou non)."),
            ("connecteurs_curseurs", "Où en est la relève, par entreprise et par événement. Les valeurs sont des heures rendues par Frappe, jamais les nôtres."),
            ("connecteurs_occurrences", "Ce qui a été constaté : un événement et l'identifiant d'un document. C'est la mémoire qui empêche d'annoncer deux fois la même chose ; elle n'est pas purgée."),
            ("connecteurs_envois", "Un envoi à faire, fait ou abandonné, par occurrence et par canal : tentatives, prochaine échéance, réponse du service."),
            ("whatsapp_invitations", "Une INVITATION à recevoir les notifications sur WhatsApp : un nom, des événements, une échéance d'un quart d'heure. Le code n'y est pas — seulement son empreinte (HMAC, clé hors de la base). Le rôle d'exploitation n'y lit que de quoi retrouver l'entreprise d'un code."),
            ("whatsapp_destinataires", "L'EMPREINTE du destinataire d'un canal WhatsApp (son numéro, son identifiant WhatsApp) : de quoi retrouver les canaux de qui répond « STOP », sans pouvoir en tirer un numéro. Effacée dès le « STOP »."),
            ("whatsapp_messages", "Un message parti par WhatsApp : l'identifiant que WhatsApp lui donne, sa date, son état de remise, la catégorie facturée. Ni texte ni numéro. C'est ce que compte le plafond du mois ; purgé à 90 jours."),
            ("comptes_relies", "Le compte Microsoft 365, Google ou Dropbox qu'une PERSONNE a relié — pour son agenda, pour l'affichage de ses rendez-vous, pour le rangement des documents de l'entreprise (le SEUL usage d'un compte Dropbox, qui est délié dès que le rangement le quitte), ou (Microsoft) pour envoyer ses e-mails depuis sa boîte et, si elle le demande, y recevoir ses messages : adresse du compte, jetons CHIFFRÉS, autorisations accordées, et si la liaison ne vaut plus. Un par personne et par fournisseur. Le rôle d'exploitation n'y lit que cinq colonnes (qui, chez quel fournisseur, rompue ou non) : ni jeton, ni adresse de compte."),
            ("comptes_relies_etats", "Une liaison EN COURS chez Microsoft, Google ou Dropbox : état à usage unique, vérificateur PKCE (Dropbox ne s'en sert pas), empreinte du témoin posé dans le navigateur, et l'usage demandé (agenda, boîte d'envoi, lecture d'un carnet de contacts, rangement des documents — le seul que la base admette chez Dropbox —, affichage des rendez-vous ou réception des messages). Trente minutes. Sans cloisonnement par ligne — le retour du fournisseur arrive avant toute session — et illisible au rôle d'exploitation."),
            ("comptes_relies_approbations", "L'approbation de NØDE OS par l'administrateur Microsoft 365 d'une entreprise, notée au retour de Microsoft, avec les fonctions qu'elle couvrait. Une INFORMATION pour l'écran, jamais une autorisation : c'est Microsoft qui accepte ou refuse chaque jeton."),
            ("agenda_miroirs", "Le miroir d'agenda d'un compte relié : en service ou non, ce que la personne veut y voir, l'identifiant du calendrier « NØDE OS » chez le fournisseur, la dernière passe et ce qu'elle a dit."),
            ("agenda_miroir_elements", "Une ligne par échéance écrite dans l'agenda de la personne : son identifiant chez nous, celui de l'événement chez le fournisseur, l'empreinte de ce qui a été écrit. Ni titre ni texte : la fiche est relue chez Frappe à chaque passe."),
            ("contacts_imports", "Le carnet de contacts qu'une PERSONNE vient de faire lire chez Google ou Microsoft, le temps qu'elle coche ceux qui deviennent des pistes : six champs par contact, aucun jeton. Un par personne et par fournisseur, lu par elle seule, vingt-quatre heures au plus — périmé, il n'est plus servi, et il est retiré toutes les cinq minutes. Le rôle d'exploitation n'y lit que deux colonnes (chez qui, jusqu'à quand), pour le purger."),
            ("rangements", "Le rangement des documents d'une ENTREPRISE — une ligne au plus : chez quel compte relié (celui du Dirigeant qui l'a mis en place), ce qui se range (factures, devis), d'où l'on part, où en est chaque nature, le dossier de NØDE OS chez le fournisseur (Google Drive, OneDrive, Dropbox) et la trace de la dernière passe. Le rôle d'exploitation n'y lit que QUI relever et si cela se passe bien — ni le dossier, ni son adresse."),
            ("rangement_fichiers", "Une ligne par document déposé, ou en cours de dépôt : son numéro chez Frappe, où il va et sous quel nom, la clé qui permet de le retrouver chez le fournisseur après une coupure, l'identifiant du fichier une fois constaté, et le nombre d'essais. Ni le PDF ni son contenu : seulement de quoi ne pas déposer deux fois. Illisible au rôle d'exploitation."),
            ("rendez_vous", "Les rendez-vous qu'une personne ENREGISTRE dans NØDE OS — depuis la carte « Ajouter à l'agenda » de NØDE Mail : titre, jour (ou plusieurs), heure de Paris, lieu, lien de visio, une phrase d'origine, et l'identifiant du message d'où il vient (une seule ligne par carte). Affichés dans le calendrier de Projets, envoyés dans l'agenda « NØDE OS » (source « Mes rendez-vous »). Par personne, jamais lus par le Dirigeant. Purgés 90 jours après leur dernier jour. Le rôle d'exploitation n'y lit que l'entreprise et la date de création."),
            ("planning_creneaux", "Le PLANNING D'ÉQUIPE : les créneaux que le Dirigeant pose à ses salariés — la fiche salarié Frappe (`Employee.name`) et son nom, le jour, les heures de Paris, la pause, le genre (chantier, atelier…), un titre, un lieu, une note du Dirigeant, le document servi (affaire, projet ou ordre de fabrication) et la série d'une répétition. Écrit par le seul Dirigeant ; chaque salarié lit les siens (vue Semaine, source d'agenda « Mon planning », sans la note). Purgés 13 mois après leur jour. Le rôle d'exploitation n'y lit que l'entreprise et la date de création."),
            ("rendezvous_lectures", "La DEMANDE d'une personne : « lisez mes rendez-vous dans cet agenda, et affichez-les sur mon accueil ». Une ligne par compte relié qui l'a demandé, avec la trace de la dernière lecture — sa date, le nombre de rendez-vous rendus, ou le mot qui dit pourquoi elle n'a pas abouti. AUCUN rendez-vous : ni intitulé, ni heure, ni lieu — ils sont lus chez le fournisseur à chaque ouverture de l'accueil et ne sont gardés nulle part. Illisible au rôle d'exploitation."),
            ("dossiers_ouverts", "Les dossiers de SON stockage (Google Drive, OneDrive) qu'une personne a OUVERTS à son assistant, pour qu'il y cherche et y lise. Une ligne par dossier coché : son identifiant chez le fournisseur, le nom qu'il portait ce jour-là, et la trace de ce qui s'y est fait — la date du dernier regard, le nombre de fichiers lus. AUCUN fichier : ni contenu, ni nom de fichier, ni liste de ce qu'un dossier contient — tout cela est lu chez le fournisseur à la demande, et ne vit que dans la conversation. C'est sur cette liste que le code s'appuie pour s'en tenir aux dossiers cochés, l'autorisation accordée couvrant tout le stockage. Illisible au rôle d'exploitation."),
        ],
    ),
    (
        "CRM (ce que NØDE OS garde à côté de Frappe)",
        "Les pistes, les affaires et leurs adresses vivent chez Frappe. Ici, seulement ce qui s'en DÉDUIT et ne doit pas s'écrire sur une fiche.",
        [
            ("positions_adresses", "Le point sur la carte de chaque adresse déjà située par le CRM (service de géocodage de l'IGN) : une EMPREINTE de l'adresse — jamais l'adresse elle-même, ni le nom de la piste —, la précision obtenue (adresse, commune, introuvable) et deux coordonnées. Évite de redemander cinq cents adresses à chaque ouverture de la carte. Détruite après 13 mois sans demande."),
            ("marches_profils", "Le réglage du tri des marchés publics, quand le Dirigeant l'a posé : ses métiers (des codes de descripteurs du BOAMP), sa zone (des codes de départements), les genres de marchés, et le département de l'entreprise. Une ligne par entreprise ; AUCUNE tant que rien n'est réglé — le tri est alors déduit à la volée, et rien de déduit n'est écrit."),
            ("marches_suivis", "Ce que chaque équipe a décidé d'une annonce du BOAMP : suivie (avec le nom de l'affaire créée dans le CRM) ou écartée. Seul l'IDENTIFIANT de l'avis est gardé, avec sa date limite — ni son objet, ni son acheteur, ni son texte, ni qui a décidé. Détruite 13 mois après la date limite du marché."),
            ("marches_vus", "Pour chaque personne, les NUMÉROS des avis du BOAMP qu'elle avait sous les yeux à sa dernière visite des marchés publics, et l'heure de cette visite : de quoi compter ce qui est paru depuis (la pastille du menu du CRM). Des numéros d'avis publics ; aucun texte d'avis. Détruite treize mois après la dernière visite, ou avec la personne (migration 076)."),
            ("marches_fiches", "Ce que l'assistant des marchés a écrit D'AVANCE d'un avis du BOAMP, une fois pour TOUTES les entreprises : un titre en mots de tous les jours, une phrase, le métier concerné — et les faits que le CODE a lus de l'avis (montant, durée, nombre de lots, critères, visite). Des informations publiques sur un marché public : aucune entreprise cliente n'y figure, d'où une table sans cloisonnement. Aucune personne non plus : le code refuse d'écrire une fiche qui en porterait la trace, et la base le refuse une seconde fois (une arobase, un jeton de masquage). Toujours aucun corps d'avis. Des textes vides : l'assistant n'a pas su écrire une fiche qu'on puisse garder — la ligne reste, pour compter les essais (deux au plus par consigne). Détruite quatre mois après la date limite du marché (`ops/purger-donnees-perimees.sh`) ; l'application, elle, n'en supprime jamais."),
            ("marches_pertinences", "Ce que l'assistant a dit d'un marché pour UNE entreprise : « votre métier », « à regarder », « pas votre métier » — ou « aucun », quand il a été interrogé sans rien rendre d'utilisable (gardé aussi, pour ne pas le redemander sans fin) —, sa raison en quelques mots, et l'EMPREINTE du métier d'après lequel c'est jugé : le métier change, l'avis est rejugé. Part avec sa fiche (même script de purge) et avec l'entreprise. Le rôle d'exploitation compte les avis ; il ne lit ni quels marchés, ni pourquoi."),
            ("marches_metiers", "La phrase par laquelle le Dirigeant dit le métier de son entreprise à l'assistant des marchés (quatre cents caractères) : ce qu'elle fait, et ce qu'elle ne fait pas. Une ligne par entreprise qui l'a écrite ; une phrase vide l'efface. Elle PART au modèle avec les fiches à juger. À part du réglage du tri (`marches_profils`) : elle vit aussi chez qui n'a rien réglé. Ni qui l'a écrite, ni quand elle a changé avant : c'est le réglage de l'entreprise. Le rôle d'exploitation sait qu'elle existe, pas ce qu'elle dit."),
        ],
    ),
    (
        "Le pont vers Frappe",
        "",
        [("frappe_sync_queue", "File d'attente durable des écritures vers Frappe (créer un site, installer ERPNext, pousser un utilisateur ou un rôle) : tentatives, prochaine échéance, dernière erreur, alerte.")],
    ),
    (
        "Mesure d'audience (sans cookie, sans identité)",
        "Des COMPTEURS par jour. Aucune adresse IP, aucun identifiant de visiteur.",
        [
            ("audience_publique", "Vues par jour et par page du site public."),
            ("audience_visiteurs", "Visites du site public par jour, selon le combientième passage du navigateur et l'écart depuis le précédent : de quoi compter les visiteurs différents, sans identifiant."),
            ("audience_sources", "D'où arrivent les visites du site public, par jour : le nom du site d'origine ou l'étiquette d'un de nos liens. Jamais la page d'origine, ni une recherche."),
            ("vues_ecrans", "Vues par jour, par logiciel et par écran, pour chaque entreprise."),
            ("temps_utilisation", "Minutes actives et personnes actives par jour, pour chaque entreprise : des totaux, sans nom."),
        ],
    ),
    (
        "Newsletter",
        "",
        [
            ("newsletter_abonnes", "Abonnés à la lettre d'information : adresse, jeton de désinscription, consentement."),
            ("newsletter_envois", "Ce qui a été envoyé à qui."),
        ],
    ),
    (
        "Technique",
        "",
        [("schema_migrations", "Les migrations appliquées, dans l'ordre.")],
    ),
]

# Colonnes à signaler, et ce qu'on sait de leur protection. Écrit à la main,
# vérifié dans le code le 17/09/2026.
SENSIBLES = [
    ("tenants.frappe_api_secret_encrypted", "Secret de la clé de SERVICE du site Frappe de l'entreprise", "Chiffré AES-256-GCM (`LAUNCHER_ENCRYPTION_KEY`, hors base)"),
    ("tenants.frappe_api_key", "Identifiant de cette clé", "En clair — inutile sans le secret"),
    ("autopilot_cles.api_secret_chiffre", "Secret de la clé d'API Frappe PERSONNELLE", "Chiffré AES-256-GCM"),
    ("fe_connexions.jeton_acces / jeton_rafraichissement", "Jetons OAuth de la plateforme agréée", "Chiffrés AES-256-GCM"),
    ("fe_etats_oauth.verificateur", "Vérificateur PKCE d'une connexion en cours", "En clair, 10 minutes, usage unique"),
    ("connecteurs_canaux.adresse_chiffree, cle_chiffree", "Adresse d'un webhook (qui la connaît peut écrire dans le salon) et clé de signature", "Chiffrées AES-256-GCM ; illisibles au rôle d'exploitation, qui n'a droit qu'à deux autres colonnes"),
    ("connecteurs_canaux.adresse_chiffree (canal WhatsApp)", "Le NUMÉRO DE TÉLÉPHONE d'une personne — celui que WhatsApp nous a transmis quand elle s'est inscrite", "Chiffré AES-256-GCM ; illisible au rôle d'exploitation ; effacé dès que la personne répond « STOP »"),
    ("whatsapp_invitations.code_empreinte, whatsapp_destinataires.empreinte", "Empreintes d'un code d'invitation et d'un numéro de téléphone", "HMAC-SHA256 dont la clé vit hors de la base : ni le code ni le numéro ne s'en déduisent"),
    ("comptes_relies.jeton_acces, jeton_rafraichissement", "Jetons OAuth du compte Microsoft 365 ou Google d'une personne — ils permettent d'écrire dans son agenda et, selon ce qu'elle a accordé, d'y lire ses rendez-vous ou de déposer dans son stockage", "Chiffrés AES-256-GCM ; illisibles au rôle d'exploitation, qui n'a droit qu'à cinq autres colonnes"),
    ("comptes_relies.compte, nom", "Adresse et nom du compte relié", "En clair, cloisonnés par entreprise et lus par la seule personne ; illisibles au rôle d'exploitation"),
    ("comptes_relies_etats.verificateur", "Vérificateur PKCE d'une liaison en cours", "En clair, trente minutes, usage unique ; table illisible au rôle d'exploitation"),
    ("contacts_imports.contacts, compte", "Carnet d'adresses d'une personne (des TIERS : nom, organisation, fonction, e-mail, téléphone) et adresse du compte dont il vient", "En clair, vingt-quatre heures au plus ; cloisonnés par entreprise et lus par la seule personne ; illisibles au rôle d'exploitation"),
    ("rangement_fichiers.document, nom", "Numéro d'un devis ou d'une facture, et nom du fichier déposé (qui porte le nom du CLIENT)", "En clair, cloisonnés par entreprise ; illisibles au rôle d'exploitation. Le PDF lui-même n'est jamais gardé chez nous"),
    ("sso_tickets.sid", "Identifiant de session Frappe en transit", "En clair, vie très courte, usage unique"),
    ("email_verifications.code_hash, password_resets.token_hash", "Codes et jetons de vérification", "Empreinte SHA-256 seulement"),
    ("pointage_bornes.jeton_sceau, pointage_codes.code_sceau", "Jeton d'appareil, code personnel", "Scellés (empreinte à clé), illisibles"),
    ("invitations.token, tenants.onboarding_token, newsletter_abonnes.jeton", "Jetons de lien", "En clair — ce sont des liens envoyés par e-mail, à expiration"),
    ("ia_sessions.transcription, rapport", "Propos tenus en réunion ou en entretien", "En clair en base ; cloisonnés par entreprise ET par visibilité ; l'audio est dans un volume"),
    ("documents_entreprise.nom, documents_passages.texte", "Le contenu des documents d'une entreprise : conditions, tarifs, procédures — parfois des noms de clients ou de salariés", "En clair, cloisonnés par entreprise ; illisibles au rôle d'exploitation ; masqués de leurs données personnelles à chaque envoi au modèle. L'original est dans un volume"),
    ("users.avatar", "Photo de profil", "En clair (octets), type relu dans les octets à l'envoi"),
    ("fe_factures.contenu", "Contenu complet d'une facture reçue", "En clair (JSON), cloisonné par entreprise"),
]


def md(texte):
    return str(texte).replace("|", "\\|").replace("\n", " ")


def main():
    releve, sortie, cible = sys.argv[1], sys.argv[2], sys.argv[3]
    d = json.load(open(releve, encoding="utf-8"))
    tables = {t["nom"]: t for t in d["tables"]}
    classees = {nom for _, _, ts in DOMAINES for nom, _ in ts}
    a_classer = sorted(set(tables) - classees)
    disparues = sorted(classees - set(tables))

    o = []
    w = o.append
    aujourd_hui = datetime.date.today().strftime("%d/%m/%Y")
    version = re.match(r"PostgreSQL [\d.]+", d["version"])
    w("# Cartographie de la base de données de NØDE OS")
    w("")
    w(f"> **Document généré** le {aujourd_hui} par `./ops/cartographier-base.sh` depuis la base réelle ({cible}).")
    w("> Ne le corrigez pas à la main : relancez le script. Le classement par domaine et les descriptions")
    w("> se modifient dans `ops/cartographier-base.py`.")
    w("")

    if a_classer:
        w("## ⚠️ À classer")
        w("")
        w("Ces tables existent en base mais pas dans le classement de `ops/cartographier-base.py` :")
        w("")
        for n in a_classer:
            w(f"- `{n}`")
        w("")
    if disparues:
        w("## ⚠️ Classées mais absentes de la base")
        w("")
        for n in disparues:
            w(f"- `{n}`")
        w("")

    # ── 1. Vue d'ensemble ────────────────────────────────────────────────────
    w("## 1. Vue d'ensemble : cinq endroits où vivent des données")
    w("")
    w("```")
    w("                         ┌──────────────────────────────────────────────┐")
    w("   navigateur ──────────▶│  Caddy (seul service exposé)                 │")
    w("                         └───────┬──────────────────────────┬───────────┘")
    w("                                 │                          │")
    w("                    ┌────────────▼───────────┐   ┌──────────▼────────────────────┐")
    w("                    │  launcher (Next.js)    │   │  Frappe : ERPNext, HRMS, CRM  │")
    w("                    └──┬───────────┬─────────┘   └──┬───────────────────┬────────┘")
    w("                       │           │                │                   │")
    w("        ┌──────────────▼──┐   ┌────▼──────────┐  ┌──▼────────────────┐ ┌▼─────────────┐")
    w("        │ ① PostgreSQL    │   │ ④ volume      │  │ ② MariaDB         │ │ ③ Redis      │")
    w("        │   « nodeos »    │   │ sessions_audio│  │ UNE base par      │ │ cache, files │")
    w("        │   comptes, IA,  │   │ (fichiers     │  │ entreprise :      │ │ d'attente    │")
    w("        │   facturation…  │   │  audio)       │  │ le métier         │ │ (rien de     │")
    w("        └─────────────────┘   └───────────────┘  └───────────────────┘ │  durable)    │")
    w("                                                                       └──────────────┘")
    w("        ┌─────────────────┐")
    w("        │ ⑤ SQLite        │  plateforme d'agents IA (journaux d'exécution)")
    w("        └─────────────────┘")
    w("```")
    w("")
    w("| # | Magasin | Ce qu'il contient | Source de vérité pour |")
    w("|---|---|---|---|")
    w(f"| ① | **PostgreSQL** `nodeos` ({version.group(0) if version else 'PostgreSQL'}, {d['taille_base']}, {len(tables)} tables, {d['migrations']} migrations) | Entreprises, personnes, droits, abonnement, crédits, IA, modules maison | Qui est client, ce qu'il paie, ce qu'il a le droit de faire |")
    w("| ② | **MariaDB** de Frappe — une base PAR entreprise | Clients, fournisseurs, devis, factures, écritures comptables, salariés, congés, projets, pistes, e-mails | Tout le MÉTIER du client |")
    w("| ③ | **Redis** | Cache et files d'attente de Frappe | Rien : tout s'y reconstruit |")
    w("| ④ | **Volumes de fichiers** | Audio des Sessions IA ; pièces jointes et fichiers des sites Frappe | Les fichiers eux-mêmes |")
    w("| ⑤ | **SQLite** de la plateforme d'agents | Journaux d'exécution des agents IA | Rien de contractuel |")
    w("")
    w("**Règle de partage.** PostgreSQL sait QUI est le client ; MariaDB sait CE QUE FAIT le client. Aucune donnée de gestion (facture, salarié, piste) n'est recopiée dans PostgreSQL : les modules maison n'y gardent que des RÉFÉRENCES (un nom de document Frappe), jamais le contenu — sauf `fe_factures.contenu`, qui garde la facture reçue telle que la plateforme l'a remise.")
    w("")

    # ── 2. PostgreSQL ────────────────────────────────────────────────────────
    w("## 2. PostgreSQL « nodeos »")
    w("")
    w("### 2.1 Le cloisonnement entre entreprises")
    w("")
    cloisonnees = [t for t in tables.values() if t["rls"]]
    non_forcees = [t["nom"] for t in cloisonnees if not t["rls_forcee"]]
    w(f"- **{len(cloisonnees)} tables sur {len(tables)}** sont cloisonnées par la sécurité au niveau des lignes (RLS), **toutes en mode FORCÉ**" + (f" — sauf {', '.join(non_forcees)} ⚠️" if non_forcees else "") + " : même le propriétaire des tables y est soumis.")
    w("- La règle est la même partout : `tenant_id = app_current_tenant()`. L'application pose l'entreprise courante en début de transaction (`withTenant`) ; sans elle, une requête ne voit RIEN et ne peut rien écrire.")
    w("- Les tables NON cloisonnées le sont pour une raison dite, table par table, au § 2.4.")
    w("")
    w("### 2.2 Les rôles")
    w("")
    w("| Rôle | Pouvoirs | Lit | Écrit | Usage |")
    w("|---|---|---:|---:|---|")
    usages = {
        "nodeos_app": "Le launcher. Soumis au cloisonnement : c'est le rôle de TOUTES les requêtes des clients.",
        "nodeos_worker": "Les tâches de fond (file Frappe, Autopilot, Sessions IA, relances). Droits limités à quelques tables.",
        "nodeos_admin": "Lectures en travers du parc : écran /admin de l'exploitant, tâches de fond qui listent les entreprises. N'écrit presque nulle part.",
        "nodeos_backup": "Les sauvegardes : doit tout lire, n'écrit rien.",
        "nodeos_owner": "Propriétaire des tables, utilisé par les migrations. Soumis lui aussi à la RLS forcée.",
        "nodeos_bootstrap": "Superutilisateur d'amorçage et d'administration. Jamais utilisé par l'application.",
    }
    for r in d["roles"]:
        pouvoirs = ", ".join(p for p, vrai in (("superutilisateur", r["super"]), ("contourne la RLS", r["bypassrls"])) if vrai) or "—"
        lit = ecrit = 0
        for t in tables.values():
            for g in t.get("droits") or []:
                if g["role"] == r["nom"]:
                    lit += "SELECT" in g["droits"]
                    ecrit += any(x in g["droits"] for x in ("INSERT", "UPDATE", "DELETE"))
        tout = r["super"]
        w(f"| `{r['nom']}` | {pouvoirs} | {'tout' if tout else lit} | {'tout' if tout else ecrit} | {usages.get(r['nom'], '—')} |")
    w("")
    w("### 2.3 Les tables, par domaine")
    w("")
    w("Lignes = estimation des statistiques de PostgreSQL. 🔒 = cloisonnée par entreprise (RLS forcée).")
    w("")
    for titre, intro, ts in DOMAINES:
        presentes = [(n, s) for n, s in ts if n in tables]
        if not presentes:
            continue
        w(f"#### {titre}")
        w("")
        if intro:
            w(intro)
            w("")
        w("| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |")
        w("|---|---|---:|---:|---|---|")
        for nom, sert in presentes:
            t = tables[nom]
            fks = sorted({c["vers"] for c in (t["contraintes"] or []) if c["genre"] == "f" and c["vers"]})
            w(f"| `{nom}` | {'🔒' if t['rls_forcee'] else ('🔓' if t['rls'] else '—')} | {t['lignes'] or 0} | {t['taille']} | {md(sert)} | {', '.join(f'`{f}`' for f in fks) or '—'} |")
        w("")

    w("### 2.4 Les tables hors cloisonnement, et pourquoi")
    w("")
    raisons = {
        "app_role_catalog": "Référentiel commun, aucune donnée de client.",
        "audience_publique": "Compteurs du site public : aucune entreprise n'est concernée.",
        "audience_sources": "Compteurs du site public : aucune entreprise n'est concernée.",
        "billing_relances": "Écrite par la tâche de relance, qui travaille en travers du parc.",
        "credits_annuels_lookup": "Annuaire pour une tâche de fond (déclencheur).",
        "email_verifications": "Avant l'inscription : l'entreprise n'existe pas encore.",
        "fe_etats_oauth": "Le retour d'OAuth arrive sur le domaine racine, sans session.",
        "inscription_refus": "Compteurs de visiteurs anonymes, avant toute entreprise.",
        "marches_fiches": "Des informations publiques sur des marchés publics, les mêmes pour toutes les entreprises : aucune n'y figure, ni aucune personne.",
        "invitation_lookup": "Annuaire : il faut trouver l'entreprise À PARTIR du jeton.",
        "newsletter_abonnes": "Des visiteurs, pas des clients.",
        "newsletter_envois": "Idem.",
        "onboarding_brouillons": "Accédée par jeton, avant que la session existe.",
        "onboarding_lookup": "Annuaire (déclencheur).",
        "parcours_inscription": "Visiteurs anonymes.",
        "password_resets": "La personne n'est pas connectée, par définition.",
        "past_due_lookup": "Annuaire pour la tâche de relance (déclencheur).",
        "rate_limits": "Compteurs techniques, souvent AVANT toute identité.",
        "schema_migrations": "Technique.",
        "site_lookup": "Annuaire : il faut trouver l'entreprise à partir du nom d'hôte.",
        "sso_tickets": "Passage entre deux domaines, avant la session.",
        "stripe_customer_lookup": "Annuaire pour les webhooks Stripe, qui arrivent sans session.",
        "stripe_events": "Webhooks Stripe : reçus avant de savoir à qui ils s'adressent.",
        "user_directory": "Annuaire de connexion (déclencheur).",
    }
    w("| Table | Raison |")
    w("|---|---|")
    for t in sorted(tables.values(), key=lambda x: x["nom"]):
        if not t["rls"]:
            w(f"| `{t['nom']}` | {raisons.get(t['nom'], '⚠️ raison non documentée — à examiner')} |")
    w("")
    w("**Les déclencheurs** tiennent les annuaires à jour, et eux seuls : " + ", ".join(sorted({f"`{g['nom']}` (sur `{g['table']}`)" for g in (d["declencheurs"] or [])})) + ".")
    w("")
    w("**Les fonctions** : " + ", ".join(f"`{f['nom']}`" + (" (SECURITY DEFINER)" if f["securite_definer"] else "") for f in (d["fonctions"] or [])) + ".")
    w("")

    w("### 2.5 Les colonnes sensibles, et comment elles sont protégées")
    w("")
    w("| Colonne | Ce que c'est | Protection |")
    w("|---|---|---|")
    for col, quoi, protection in SENSIBLES:
        w(f"| `{col}` | {quoi} | {protection} |")
    w("")
    w("⚠️ La clé `LAUNCHER_ENCRYPTION_KEY` vit hors de la base. La perdre rend tous les secrets chiffrés illisibles, sans message d'erreur à la restauration : elle se sauvegarde À PART des dumps.")
    w("")

    # ── 3 à 6 : les autres magasins (relevé daté) ───────────────────────────
    w("## 3. MariaDB : le métier, une base par entreprise")
    w("")
    # ⚠️  Ce tableau-ci est le SEUL du document écrit à la main : le script ne
    #     relève que le catalogue de PostgreSQL, et MariaDB vit derrière le
    #     bench. Il est donc daté, et se re-mesure en lecture seule par :
    #
    #       ssh … 'docker exec -i crm-frappe-1 sh -c "cd /home/frappe/frappe-bench/sites && ../env/bin/python -"'
    #
    #     puis, pour chaque dossier de site : `frappe.init` + `frappe.connect`,
    #     `frappe.get_installed_apps()`, et un `count(*)` / `sum(data_length +
    #     index_length)` sur `information_schema.tables` du `database()` courant.
    #
    #     Relevé du 13/10/2026 : `recette-vps` et `test1`, les deux espaces de
    #     développement, ont été supprimés ce jour-là (voir ops/DEPLOIEMENT.md) ;
    #     `client-a` est apparu. Un tableau qu'on oublie de re-mesurer est pire que
    #     pas de tableau — c'est tout l'objet du reste de ce script.
    w("*Relevé du 13/10/2026 (MariaDB 10.11).* Chaque entreprise a SON site Frappe, donc SA base : le cloisonnement y est physique, pas logique. La correspondance est dans `tenants.frappe_site`.")
    w("")
    w("| Site | Applications installées | Tables | Taille |")
    w("|---|---|---:|---:|")
    w("| `node-tech.node-os.fr` | frappe, crm, erpnext, hrms, nodeos_sso | 893 | 93 Mo |")
    w("| `client-a.node-os.fr` | frappe, crm, nodeos_sso, erpnext, hrms | 893 | 58 Mo |")
    w("| `client-b.node-os.fr` | frappe, crm, nodeos_sso | 282 | 21 Mo |")
    w("| `client-c.node-os.fr` | frappe, crm, nodeos_sso | 282 | 21 Mo |")
    w("| `gmail-atelier.node-os.fr` | frappe, crm, nodeos_sso | 282 | 16 Mo |")
    w("| `client-d.node-os.fr` | frappe, crm, nodeos_sso | 282 | 16 Mo |")
    w("| `crm.localhost` | frappe, crm (site technique d'origine) | 282 | 23 Mo |")
    w("")
    w("Un espace **Freemium** n'a que Frappe + CRM (282 tables) ; ERPNext et HRMS (611 tables de plus) ne s'installent qu'avec un forfait qui inclut la gestion. Sur un site complet : 970 types de documents — frappe 273, erpnext 502, hrms 149, crm 46.")
    w("")
    w("**Ce que NØDE OS y a ajouté** (le reste est le schéma standard de Frappe/ERPNext, que nous ne modifions pas) :")
    w("")
    w("| Document | Champ | Rôle |")
    w("|---|---|---|")
    w("| `Company`, `Customer`, `Supplier` | `siren` | Adresse de facturation électronique (annuaire de la réforme) |")
    w("| `Company` | `regime_tva`, `nature_activite` | Ce que la facture électronique doit déclarer |")
    w("| `Customer`, `Quotation` | `crm_deal` | Rattache un client ou un devis à l'affaire CRM d'origine |")
    w("")
    w("Ces champs sont posés par `ensureErpInvariants` (launcher), rejouable. L'application `nodeos_sso` n'ajoute aucune table : seulement des points d'entrée de connexion.")
    w("")
    w("**Ce que lisent et écrivent les écrans maison**, par logiciel :")
    w("")
    w("| Logiciel | Types de documents Frappe |")
    w("|---|---|")
    w("| ERP | Customer, Supplier, Item, Quotation, Sales Order, Delivery Note, Sales Invoice, Payment Entry, Purchase Order, Purchase Receipt, Purchase Invoice, Journal Entry, Account, modèles de taxes (vente et achat), Warehouse, Stock Entry, BOM, Work Order, Job Card |")
    w("| CRM | CRM Lead, CRM Deal, CRM Organization, Contact, CRM Task, FCRM Note, CRM Call Log, CRM Product, CRM Lost Reason |")
    w("| RH | Employee, Department, Designation, Leave Application, Leave Allocation, Holiday List, Expense Claim, Attendance, Salary Slip |")
    w("| Projets | Project, Task, Timesheet, Activity Type |")
    w("| Messagerie | Email Account, Communication, File |")
    w("| Comptabilité (lecture) | GL Entry — l'export FEC et les tableaux de bord en sortent |")
    w("")
    w("## 4. Redis")
    w("")
    w("Cache et files d'attente de Frappe (≈ 500 clés, la moitié à expiration). Instantanés sur disque par défaut, mais **rien n'y est source de vérité** : le vider ralentit, ne perd rien.")
    w("")
    w("## 5. SQLite de la plateforme d'agents")
    w("")
    w("*Relevé du 17/09/2026.* `agent_platform.db` (volume `nodeos_agent_data`, 4,9 Mo) : `agent_sessions`, `agent_logs`, `learning_runs`, `learned_knowledge`, `learned_documents`, `workflows`, `workflow_logs`, `system_settings`.")
    w("")
    w("⚠️ `learning_runs` comptait **56 118 lignes** ce jour-là alors que toutes les autres tables sont presque vides : c'est un journal qui grossit sans purge. Sans gravité aujourd'hui (5 Mo), à borner avant que ce ne le soit.")
    w("")
    w("## 6. Les volumes de fichiers")
    w("")
    w("| Volume | Contenu | Taille relevée |")
    w("|---|---|---:|")
    w("| `nodeos_postgres_data` | La base PostgreSQL | 72 Mo |")
    w("| `crm_mariadb-data` | Toutes les bases MariaDB | 714 Mo |")
    w("| `crm_frappe-bench-data` | Code de Frappe ET fichiers des sites (pièces jointes, PDF) | 2,3 Go |")
    w("| `nodeos_sessions_audio` | Audio des Sessions IA (référencé par `ia_sessions.audio_chemin`) | 13 Mo |")
    w("| `nodeos_documents_entreprise` | Originaux des Documents d'entreprise (référencés par `documents_entreprise.chemin`) | — |")
    w("| `nodeos_agent_data` | La base SQLite des agents | 5 Mo |")
    w("| `nodeos_caddy_data` | Certificats TLS | — |")
    w("| `crm_mariadb-avant-1011` | ⚠️ Copie de retour arrière de la montée MariaDB 10.8 → 10.11 : **à supprimer** | 700 Mo |")
    w("")
    w("## 7. Ce qui relie les magasins entre eux")
    w("")
    w("Aucune clé étrangère ne traverse deux bases : ces liens ne tiennent que par le code. Ce sont donc les endroits où une incohérence peut naître.")
    w("")
    w("| De (PostgreSQL) | Vers | Nature du lien |")
    w("|---|---|---|")
    w("| `tenants.frappe_site` | un site Frappe = une base MariaDB | LE lien principal. Se tromper de site dépose les données d'un client chez un autre : toute écriture passe par `resolveTenantTarget`. |")
    w("| `users.email` | `User` de Frappe | Même adresse des deux côtés ; la file `frappe_sync_queue` pousse les créations et les rôles. |")
    w("| `user_app_roles` | rôles du `User` Frappe | PostgreSQL décide, Frappe applique. |")
    w("| `autopilot_cles` | clé d'API du `User` Frappe | Une tâche planifiée agit avec les droits de son créateur. |")
    w("| `mail_boites.compte_frappe` | `Email Account` | Le mot de passe de la boîte est chez Frappe. |")
    w("| `mail_releves_microsoft.boite_id` | `Communication` (par `mail_boites.compte_frappe`) | Les messages relevés d'une boîte Microsoft 365 sont enregistrés chez Frappe ; ici, seulement le curseur. |")
    w("| `mail_suivis.message_id` | `Communication` | Référence seule. |")
    w("| `mail_lectures.message_id` | `Communication` | Référence seule. |")
    w("| `fe_factures.document` | `Sales Invoice` / `Purchase Invoice` | Référence par nom de document. |")
    w("| `pointage_*.affaire` | `Project` ou `Task` (`affaire_type`) | Référence par nom de document. |")
    w("| `ia_sessions.audio_chemin` | volume `nodeos_sessions_audio` | Chemin de fichier. |")
    w("| `documents_entreprise.chemin` | volume `nodeos_documents_entreprise` | Chemin de fichier (`<entreprise>/<document>`). Le volume est vidé à la suppression de l'espace. |")
    w("| `tenants.stripe_customer_id` | Stripe | Source de vérité de la facturation, hors de nos murs. |")
    w("")
    w("## 8. Sauvegardes")
    w("")
    w("`ops/backup.sh` archive PostgreSQL, **chaque** base MariaDB (une par site), les fichiers des sites et l'audio, chiffre le tout (age) ; le Mac de l'exploitant récupère l'archive toutes les 6 heures. `ops/verify-restore.sh` restaure dans une base jetable et rejoue les contrôles de cloisonnement. La clé privée age et `LAUNCHER_ENCRYPTION_KEY` ne sont PAS dans l'archive : sans elles, elle est inutilisable.")
    w("")

    # ── Annexe : toutes les colonnes ────────────────────────────────────────
    w("## Annexe — toutes les colonnes de PostgreSQL")
    w("")
    for nom in sorted(tables):
        t = tables[nom]
        w(f"### `{nom}`")
        w("")
        pk = [c["definition"] for c in (t["contraintes"] or []) if c["genre"] == "p"]
        w("| Colonne | Type | Vide admis | Défaut |")
        w("|---|---|---|---|")
        for c in t["colonnes"]:
            w(f"| `{c['nom']}` | {md(c['type'])} | {'oui' if c['nul'] else 'non'} | {md(c['defaut'] or '')[:70]} |")
        w("")
        autres = [c for c in (t["contraintes"] or []) if c["genre"] in ("p", "f", "u", "c")]
        if autres:
            libelles = {"p": "clé primaire", "f": "clé étrangère", "u": "unicité", "c": "contrôle"}
            for c in autres:
                w(f"- *{libelles[c['genre']]}* : `{md(c['definition'])[:220]}`")
            w("")
        for p in t["policies"] or []:
            w(f"- *cloisonnement* `{p['nom']}` : `{md(p['using'])}`")
        if t["policies"]:
            w("")
        if t.get("droits"):
            w("- *droits* : " + " ; ".join(f"`{g['role']}` {g['droits'].lower()}" for g in sorted(t["droits"], key=lambda g: g["role"]) if g["role"] != "nodeos_owner"))
            w("")

    open(sortie, "w", encoding="utf-8").write("\n".join(o) + "\n")
    if a_classer:
        print(f"  ⚠️  {len(a_classer)} table(s) à classer : {', '.join(a_classer)}")


if __name__ == "__main__":
    main()
