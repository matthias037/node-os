# Cartographie de la base de données de NØDE OS

> **Document généré** le 18/10/2026 par `./ops/cartographier-base.sh` depuis la base réelle (vps).
> Ne le corrigez pas à la main : relancez le script. Le classement par domaine et les descriptions
> se modifient dans `ops/cartographier-base.py`.

## ⚠️ À classer

Ces tables existent en base mais pas dans le classement de `ops/cartographier-base.py` :

- `demandes_demo`

## 1. Vue d'ensemble : cinq endroits où vivent des données

```
                         ┌──────────────────────────────────────────────┐
   navigateur ──────────▶│  Caddy (seul service exposé)                 │
                         └───────┬──────────────────────────┬───────────┘
                                 │                          │
                    ┌────────────▼───────────┐   ┌──────────▼────────────────────┐
                    │  launcher (Next.js)    │   │  Frappe : ERPNext, HRMS, CRM  │
                    └──┬───────────┬─────────┘   └──┬───────────────────┬────────┘
                       │           │                │                   │
        ┌──────────────▼──┐   ┌────▼──────────┐  ┌──▼────────────────┐ ┌▼─────────────┐
        │ ① PostgreSQL    │   │ ④ volume      │  │ ② MariaDB         │ │ ③ Redis      │
        │   « nodeos »    │   │ sessions_audio│  │ UNE base par      │ │ cache, files │
        │   comptes, IA,  │   │ (fichiers     │  │ entreprise :      │ │ d'attente    │
        │   facturation…  │   │  audio)       │  │ le métier         │ │ (rien de     │
        └─────────────────┘   └───────────────┘  └───────────────────┘ │  durable)    │
                                                                       └──────────────┘
        ┌─────────────────┐
        │ ⑤ SQLite        │  plateforme d'agents IA (journaux d'exécution)
        └─────────────────┘
```

| # | Magasin | Ce qu'il contient | Source de vérité pour |
|---|---|---|---|
| ① | **PostgreSQL** `nodeos` (PostgreSQL 16.15, 17 MB, 105 tables, 86 migrations) | Entreprises, personnes, droits, abonnement, crédits, IA, modules maison | Qui est client, ce qu'il paie, ce qu'il a le droit de faire |
| ② | **MariaDB** de Frappe — une base PAR entreprise | Clients, fournisseurs, devis, factures, écritures comptables, salariés, congés, projets, pistes, e-mails | Tout le MÉTIER du client |
| ③ | **Redis** | Cache et files d'attente de Frappe | Rien : tout s'y reconstruit |
| ④ | **Volumes de fichiers** | Audio des Sessions IA ; pièces jointes et fichiers des sites Frappe | Les fichiers eux-mêmes |
| ⑤ | **SQLite** de la plateforme d'agents | Journaux d'exécution des agents IA | Rien de contractuel |

**Règle de partage.** PostgreSQL sait QUI est le client ; MariaDB sait CE QUE FAIT le client. Aucune donnée de gestion (facture, salarié, piste) n'est recopiée dans PostgreSQL : les modules maison n'y gardent que des RÉFÉRENCES (un nom de document Frappe), jamais le contenu — sauf `fe_factures.contenu`, qui garde la facture reçue telle que la plateforme l'a remise.

## 2. PostgreSQL « nodeos »

### 2.1 Le cloisonnement entre entreprises

- **79 tables sur 105** sont cloisonnées par la sécurité au niveau des lignes (RLS), **toutes en mode FORCÉ** : même le propriétaire des tables y est soumis.
- La règle est la même partout : `tenant_id = app_current_tenant()`. L'application pose l'entreprise courante en début de transaction (`withTenant`) ; sans elle, une requête ne voit RIEN et ne peut rien écrire.
- Les tables NON cloisonnées le sont pour une raison dite, table par table, au § 2.4.

### 2.2 Les rôles

| Rôle | Pouvoirs | Lit | Écrit | Usage |
|---|---|---:|---:|---|
| `nodeos_admin` | contourne la RLS | 79 | 1 | Lectures en travers du parc : écran /admin de l'exploitant, tâches de fond qui listent les entreprises. N'écrit presque nulle part. |
| `nodeos_app` | — | 103 | 94 | Le launcher. Soumis au cloisonnement : c'est le rôle de TOUTES les requêtes des clients. |
| `nodeos_backup` | contourne la RLS | 105 | 0 | Les sauvegardes : doit tout lire, n'écrit rien. |
| `nodeos_bootstrap` | superutilisateur, contourne la RLS | tout | tout | Superutilisateur d'amorçage et d'administration. Jamais utilisé par l'application. |
| `nodeos_owner` | — | 105 | 105 | Propriétaire des tables, utilisé par les migrations. Soumis lui aussi à la RLS forcée. |
| `nodeos_worker` | — | 15 | 7 | Les tâches de fond (file Frappe, Autopilot, Sessions IA, relances). Droits limités à quelques tables. |

### 2.3 Les tables, par domaine

Lignes = estimation des statistiques de PostgreSQL. 🔒 = cloisonnée par entreprise (RLS forcée).

#### Le socle : entreprises, personnes, droits

Tout part de `tenants`. Chaque autre table cloisonnée porte un `tenant_id` qui y renvoie.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `tenants` | 🔒 | 6 | 160 kB | Une ligne par entreprise cliente : forfait, sièges, crédits, identifiants Stripe, et l'adresse de SON site Frappe (`frappe_site`) avec la clé de service qui y donne accès (secret chiffré). | — |
| `users` | 🔒 | 17 | 224 kB | Les personnes d'une entreprise : adresse, nom, rôle (Dirigeant ou salarié), désactivation, et la photo de profil (`avatar`, en octets). | `tenants` |
| `invitations` | 🔒 | 11 | 96 kB | Invitations à rejoindre une entreprise : jeton, rôle proposé, expiration, acceptation. Le siège n'est facturé qu'à l'acceptation. | `tenants`, `users` |
| `user_app_roles` | 🔒 | 56 | 72 kB | Le rôle Frappe de chaque personne dans chaque logiciel (ERP, RH, CRM…) : c'est ce que le launcher pousse vers Frappe. | `tenants`, `users` |
| `app_role_catalog` | — | 10 | 24 kB | Catalogue FERMÉ des rôles attribuables par logiciel, avec le forfait minimal. Référentiel commun à toutes les entreprises. | — |
| `tenant_modules` | 🔒 | 28 | 40 kB | Les logiciels qu'une entreprise a choisi d'afficher. | `tenants` |
| `user_page_access` | 🔒 | 6 | 72 kB | Liste de REFUS, page par page : ce que le Dirigeant a masqué à tel salarié. Confort d'affichage, pas une sécurité — la sécurité, ce sont les rôles Frappe. | `tenants`, `users` |
| `atelier_plans` | 🔒 | 0 | 16 kB | Le PLAN de l'atelier en 3D d'une entreprise (migration 086) : dimensions de la pièce, murs, cloisons, zones, et pour chaque poste de travail d'ERPNext sa place, sa forme, le nom affiché, ses caractéristiques, et les liens entre machines (flux, convoyeur, temps de transport). Un JSON par entreprise, `version` pour ne pas écraser l'enregistrement d'un autre. Aucune donnée de personne. | `tenants` |
| `erp_metiers` | 🔒 | 1 | 32 kB | Le MÉTIER que le Dirigeant a choisi pour son entreprise (atelier, bâtiment, négoce, conseil, assurance, ou tout l'ERP), et les écrans de l'ERP qu'il a cochés ou décochés en plus — gardés comme des écarts au métier, dont le catalogue vit dans le code. Une ligne par entreprise qui a CHOISI ; aucune pour les autres, qui voient tout l'ERP. Confort d'affichage, comme `user_page_access` : ni un droit, ni une protection. Aucune donnée de personne. | `tenants` |
| `visites_guidees` | 🔒 | 27 | 24 kB | Ce que chaque personne a déjà suivi des visites guidées (le tour de l'accueil, un geste par logiciel) : le nom de la visite et son issue — suivie ou passée. Rien d'autre : ni étapes, ni contenu. Sert à ne pas reproposer. | `tenants`, `users` |

#### Les annuaires hors cloisonnement (tables « lookup »)

Avant de savoir QUI parle, l'application ne peut pas poser de contexte d'entreprise : une table cloisonnée lui répondrait « rien ». Ces tables minimales, tenues à jour par des DÉCLENCHEURS, répondent à la seule question nécessaire (quelle entreprise ?), sans rien exposer d'autre.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `user_directory` | — | 17 | 88 kB | adresse e-mail → entreprise. Sert à la connexion. Alimentée par déclencheur depuis `users`. | — |
| `site_lookup` | — | 6 | 80 kB | nom d'hôte du site Frappe → entreprise. Sert au routage par sous-domaine. Déclencheur depuis `tenants`. | — |
| `invitation_lookup` | — | 0 | 48 kB | jeton d'invitation → entreprise. Déclencheur depuis `invitations`. | — |
| `onboarding_lookup` | — | 6 | 96 kB | jeton d'onboarding → entreprise. Déclencheur depuis `tenants`. | — |
| `stripe_customer_lookup` | — | 0 | 24 kB | client Stripe → entreprise, pour les webhooks (qui arrivent sans session). Déclencheur depuis `tenants`. | — |
| `past_due_lookup` | — | 0 | 32 kB | Les entreprises en impayé, pour la tâche de relance. Déclencheur depuis `tenants`. | — |
| `credits_annuels_lookup` | — | 0 | 16 kB | Les abonnements annuels dont les crédits mensuels sont à renouveler. Déclencheur depuis `tenants`. | — |

#### Inscription, connexion, sécurité

Tables d'AVANT la session : elles ne peuvent pas être cloisonnées par entreprise, elles sont donc bornées autrement (jetons à usage unique, empreintes, expirations courtes).

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `email_verifications` | — | 4 | 40 kB | Code à 6 chiffres envoyé à l'inscription. Seule l'EMPREINTE du code est stockée. | — |
| `password_resets` | — | 3 | 72 kB | Demandes de réinitialisation : empreinte du jeton, expiration, usage unique. | `tenants`, `users` |
| `sso_tickets` | — | 0 | 64 kB | Ticket de passage entre le domaine racine et le sous-domaine d'une entreprise après une connexion Google/Microsoft. Vie très courte, usage unique. | `tenants` |
| `rate_limits` | — | 26 | 112 kB | Compteurs de limitation de débit (connexion, mot de passe oublié, inscription…) par fenêtre de temps. | — |
| `parcours_inscription` | — | 46 | 96 kB | Entonnoir d'inscription ANONYME : jusqu'à quelle étape est allé un visiteur, ce qu'il a tenté (une adresse envoyée, un bouton Google ou Microsoft) et de quel site il arrivait. Aucune identité. | — |
| `inscription_refus` | — | 0 | 8192 bytes | Les refus rencontrés pendant l'inscription : un COMPTEUR par jour, par écran et par motif (« adresse déjà utilisée », « code incorrect »…). Aucune ligne par visiteur. | — |
| `onboarding_brouillons` | — | 0 | 64 kB | Fiches proposées par l'assistant d'onboarding (lecture de fichiers Excel/PDF) en attente d'import dans l'ERP. Expirent. | `tenants` |

#### Abonnement et facturation (Stripe)

Stripe est la source de vérité de la facturation ; ces tables en gardent la trace utile et rendent les webhooks idempotents.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `stripe_events` | — | 5 | 64 kB | Chaque événement Stripe reçu, une seule fois (`event_id` unique) : c'est ce qui empêche de provisionner ou de créditer deux fois. | — |
| `billing_relances` | — | 0 | 24 kB | Relances d'impayé déjà envoyées, par épisode et par palier — pour ne jamais envoyer deux fois la même. | `tenants` |
| `instantanes_abonnement` | 🔒 | 138 | 96 kB | Photo QUOTIDIENNE de chaque abonnement (forfait, sièges, MRR). Un jour perdu ne se reconstruit pas : c'est la base du churn et du NRR. | `tenants` |

#### Crédits et intelligence artificielle

Le solde vit sur `tenants` ; chaque mouvement est écrit ici, avec le solde qui en résulte.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `credit_transactions` | 🔒 | 492 | 344 kB | Le grand livre des crédits : débit, recharge, renouvellement, avec `balance_after`. Append-only. | `tenants`, `users` |
| `ventes_recharges` | 🔒 | 1 | 80 kB | Les recharges de crédits VENDUES : une ligne par paiement abouti, avec le montant lu sur le paiement (hors taxes et toutes taxes) — ou repris du catalogue pour les achats d'avant le 12/10/2026, et la ligne le dit. C'est ce que l'écran d'exploitation additionne. Ni facture ni comptabilité : les deux sont chez Stripe. | `tenants` |
| `llm_usage` | 🔒 | 433 | 288 kB | Un enregistrement par appel à un modèle : fonction, modèle, jetons, coût réel en micro-euros, latence. Sert à l'écran « qui consomme ». | `tenants`, `users` |
| `ai_preferences` | 🔒 | 1 | 64 kB | Réglages de l'assistant : ligne sans `user_id` = réglage d'entreprise, avec = surcharge personnelle, résolue champ par champ. | `tenants`, `users` |
| `ia_conversations` | 🔒 | 4 | 72 kB | Les conversations de l'assistant généraliste, par PERSONNE (sorties du localStorage). | `tenants`, `users` |
| `ia_messages` | 🔒 | 76 | 256 kB | Les messages de ces conversations. Supprimés en cascade avec la conversation. | `ia_conversations`, `tenants` |

#### Sessions IA (enregistrement et analyse de réunions)

Données les plus sensibles du produit : voix, transcription, et parfois un entretien individuel.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `ia_sessions` | 🔒 | 2 | 144 kB | Une session : chemin de l'audio (le fichier vit dans un volume, pas en base), transcription, locuteurs, rapport, horodatage du CONSENTEMENT, visibilité. | `tenants`, `users` |
| `ia_session_acces` | 🔒 | 1 | 40 kB | Journal : qui a écouté ou supprimé la session d'un autre. Sans clé étrangère, exprès — la trace doit survivre à la suppression. | `tenants` |

#### Autopilot et Atelier

Des tâches planifiées qui agissent avec les droits de LEUR CRÉATEUR, jamais ceux du compte de service.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `autopilot_taches` | 🔒 | 5 | 48 kB | La tâche : action, paramètres, créateur, plafond de crédits par jour. | `tenants`, `users` |
| `autopilot_planifications` | 🔒 | 5 | 40 kB | Quand elle tourne (récurrence, prochaine occurrence). | `autopilot_taches`, `tenants` |
| `autopilot_executions` | 🔒 | 22 | 80 kB | Chaque exécution : état, tentatives, résultat, crédits débités. | `autopilot_taches`, `tenants` |
| `autopilot_cles` | 🔒 | 6 | 32 kB | La clé d'API Frappe PERSONNELLE de chaque personne qui crée des tâches (secret chiffré). C'est elle qui tient « jamais plus de droits que son créateur ». | `tenants`, `users` |
| `atelier_conversations` | 🔒 | 28 | 96 kB | Les conversations de l'Atelier (l'agent à outils). | `tenants`, `users` |
| `atelier_messages` | 🔒 | 283 | 488 kB | Leurs messages et appels d'outils. Suppression RESTREINTE, pas en cascade. | `atelier_conversations`, `tenants` |

#### MarketSeek (études de marché)

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `marketseek_etudes` | 🔒 | 2 | 424 kB | Une étude : sujet, plan, sources, sections rédigées, synthèse, étape en cours de la machine à états, crédits débités. | `tenants`, `users` |

#### Growth Engine (séquences commerciales)

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `growth_sequences` | 🔒 | 0 | 96 kB | Une séquence : audience, étapes, règles, boîte d'envoi, journal. | `tenants`, `users` |
| `growth_inscrits` | 🔒 | 0 | 64 kB | Les destinataires inscrits à une séquence et où ils en sont. | `growth_sequences`, `tenants` |
| `growth_envois` | 🔒 | 0 | 48 kB | Chaque message parti (ou en échec). | `growth_inscrits`, `growth_sequences`, `tenants` |
| `growth_desinscriptions` | 🔒 | 0 | 24 kB | Les adresses qui ont dit stop. Consultée AVANT tout envoi, pour toujours. | `tenants` |

#### Discussions (messagerie d'équipe)

Le mécanisme de Discord : salons, rôles, exceptions. L'ordre des messages vient d'un compteur par entreprise, pas de l'horloge.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `discussion_salons` | 🔒 | 0 | 24 kB | Les salons. Un salon s'archive, il ne se supprime pas. | `tenants`, `users` |
| `discussion_messages` | 🔒 | 0 | 24 kB | Les messages. | `discussion_salons`, `tenants`, `users` |
| `discussion_roles` | 🔒 | 0 | 32 kB | Les rôles, dont le rôle implicite « tout le monde ». | `tenants` |
| `discussion_attributions` | 🔒 | 0 | 16 kB | Qui porte quel rôle. | `discussion_roles`, `tenants`, `users` |
| `discussion_exceptions` | 🔒 | 0 | 16 kB | Les permissions d'un rôle ou d'une personne sur UN salon (c'est ce qui ferme un salon). | `discussion_roles`, `discussion_salons`, `tenants`, `users` |
| `discussion_evenements` | 🔒 | 0 | 8192 bytes | Le fil d'événements relu par les clients connectés (NOTIFY ne porte aucun contenu). | `tenants` |
| `discussion_sequences` | 🔒 | 0 | 8192 bytes | Le compteur d'ordre, une ligne par entreprise. | `tenants` |

#### Messagerie (boîtes IMAP/SMTP)

Les MESSAGES eux-mêmes vivent chez Frappe (`Communication`). Ici, seulement le rattachement des boîtes. Aucun mot de passe : il est dans `Email Account`, chez Frappe.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `mail_boites` | 🔒 | 3 | 144 kB | Une boîte rattachée : adresse, portée (personnelle ou partagée), état de la relève, signature, compte Frappe correspondant, et par où elle envoie — le SMTP de Frappe, ou l'API de Microsoft pour une boîte Microsoft 365 (personnelle, sans mot de passe nulle part ; relevée seulement si son titulaire l'a demandé). | `tenants`, `users` |
| `mail_releves_microsoft` | 🔒 | 0 | 24 kB | Où en est la relève d'une boîte Microsoft 365 dont le titulaire a demandé à recevoir ses messages dans NØDE OS : d'où elle est partie, son curseur (la réception du dernier message traité), le nombre de messages copiés, le motif d'un arrêt d'office et la trace de la dernière passe. AUCUN message : ni objet, ni expéditeur, ni texte — ils sont chez Frappe, comme ceux de toute boîte. Le rôle d'exploitation n'y lit que QUELLES boîtes relever et si cela se passe bien — ni le curseur, ni le détail d'une passe. | `mail_boites`, `tenants` |
| `mail_boite_membres` | 🔒 | 0 | 144 kB | Qui lit une boîte partagée, et qui peut écrire DEPUIS elle. | `mail_boites`, `tenants`, `users` |
| `mail_suivis` | 🔒 | 0 | 16 kB | Messages marqués « à suivre » par une personne : seulement l'identifiant du message chez Frappe, aucun contenu. | `tenants`, `users` |
| `mail_vus` | 🔒 | 3 | 56 kB | Jusqu'où chaque personne a vu chaque boîte : UNE heure, et rien d'autre — c'est ce qui permet de lui dire ce qui est NOUVEAU. Frappe n'a pas d'état de lecture exploitable (son champ `seen` reçoit les chaînes « SEEN »/« UNSEEN » dans une case à cocher). Aucun identifiant de message, aucun objet. Par personne : trois collègues sur une boîte partagée ont chacun leur pastille. Le rôle d'exploitation n'y lit que l'entreprise et l'heure — pas QUELLE boîte a été ouverte. | `mail_boites`, `tenants`, `users` |
| `mail_regles_tri` | 🔒 | 0 | 24 kB | Règles de tri posées par les personnes : « les messages de cet expéditeur, dans cette boîte, se rangent là ». Une adresse et un mot ; la catégorie de chaque message, elle, est une étiquette chez Frappe. | `tenants`, `users` |

#### Pointage (borne d'atelier)

Aucune biométrie. Les codes sont scellés (empreinte), jamais lisibles.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `pointage_bornes` | 🔒 | 2 | 56 kB | Les appareils autorisés : jeton scellé, blocage après échecs. | `tenants`, `users` |
| `pointage_codes` | 🔒 | 1 | 40 kB | Le code personnel de chaque salarié, scellé. | `tenants` |
| `pointage_reglages` | 🔒 | 1 | 24 kB | Réglages par entreprise (longueur des codes). | `tenants` |
| `pointage_declarations` | 🔒 | 0 | 48 kB | Temps déclarés sur une affaire : début, fin, pièces bonnes et rebutées. | `tenants` |
| `pointage_temps_masque` | 🔒 | 0 | 64 kB | Temps MACHINE sur une affaire, avec le nom de qui l'a lancée et arrêtée. | `tenants` |

#### Support

L'exploitant lit en travers du parc, mais écrit toujours CHEZ le client.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `support_tickets` | 🔒 | 3 | 48 kB | Une demande : sujet, catégorie, écran d'où elle est partie, cycle résolu → clos → archivé. | `tenants`, `users` |
| `support_messages` | 🔒 | 4 | 64 kB | Les échanges d'un ticket. | `support_tickets`, `tenants` |

#### Formations

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `course_progress` | 🔒 | 4 | 72 kB | Progression d'une PERSONNE dans un cours : étape, score au quiz, fin. | `tenants`, `users` |

#### Facturation électronique (plateforme agréée)

Ajoutée le 17/09/2026. Tout y est séparé par ENVIRONNEMENT (bac à sable / production) : une facture d'essai ne doit jamais passer pour émise.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `fe_connexions` | 🔒 | 1 | 32 kB | Le lien d'une entreprise avec SON compte chez la plateforme : jetons OAuth chiffrés, curseurs de relève, dernière erreur, marque « rompue ». | `tenants`, `users` |
| `fe_factures` | 🔒 | 0 | 88 kB | Le registre des factures émises et reçues : identifiant chez la plateforme, document ERPNext correspondant, frise des événements, contenu reçu (JSON). | `tenants` |
| `fe_etats_oauth` | — | 4 | 48 kB | États OAuth en attente (10 min, usage unique). Hors cloisonnement : le retour arrive sur le domaine racine, sans session. | `tenants`, `users` |

#### Connecteurs (agenda, salons, automatisations, comptes reliés)

Ajoutés le 06/10/2026 ; les comptes reliés et le miroir d'agenda, le 07/10/2026. Rien ici n'est une donnée de gestion : des réglages (où envoyer, quoi montrer), des jetons chiffrés, et la mémoire de ce qui a déjà été annoncé ou écrit. Le TEXTE d'un message ou d'un événement n'est conservé nulle part : il est composé à l'envoi, en relisant la fiche chez Frappe.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `agenda_abonnements` | 🔒 | 1 | 48 kB | L'abonnement d'agenda d'une PERSONNE : numéro de version du lien, ce qu'elle veut y voir, date et famille de la dernière application qui l'a lu. Le lien lui-même n'est pas stocké : il est signé, et se recalcule. | `tenants`, `users` |
| `connecteurs_canaux` | 🔒 | 0 | 56 kB | Un canal de l'entreprise (Slack, Discord, Google Chat, Microsoft Teams, un téléphone prévenu par WhatsApp, ou webhook d'automatisation) : adresse et clé de signature CHIFFRÉES, événements suivis, dernière réponse du service. Le rôle d'exploitation n'y lit que deux colonnes (l'entreprise, en service ou non). | `tenants`, `users` |
| `connecteurs_curseurs` | 🔒 | 0 | 24 kB | Où en est la relève, par entreprise et par événement. Les valeurs sont des heures rendues par Frappe, jamais les nôtres. | `tenants` |
| `connecteurs_occurrences` | 🔒 | 0 | 40 kB | Ce qui a été constaté : un événement et l'identifiant d'un document. C'est la mémoire qui empêche d'annoncer deux fois la même chose ; elle n'est pas purgée. | `tenants` |
| `connecteurs_envois` | 🔒 | 0 | 40 kB | Un envoi à faire, fait ou abandonné, par occurrence et par canal : tentatives, prochaine échéance, réponse du service. | `connecteurs_canaux`, `connecteurs_occurrences`, `tenants` |
| `whatsapp_invitations` | 🔒 | 0 | 32 kB | Une INVITATION à recevoir les notifications sur WhatsApp : un nom, des événements, une échéance d'un quart d'heure. Le code n'y est pas — seulement son empreinte (HMAC, clé hors de la base). Le rôle d'exploitation n'y lit que de quoi retrouver l'entreprise d'un code. | `connecteurs_canaux`, `tenants`, `users` |
| `whatsapp_destinataires` | 🔒 | 0 | 24 kB | L'EMPREINTE du destinataire d'un canal WhatsApp (son numéro, son identifiant WhatsApp) : de quoi retrouver les canaux de qui répond « STOP », sans pouvoir en tirer un numéro. Effacée dès le « STOP ». | `connecteurs_canaux`, `tenants` |
| `whatsapp_messages` | 🔒 | 0 | 40 kB | Un message parti par WhatsApp : l'identifiant que WhatsApp lui donne, sa date, son état de remise, la catégorie facturée. Ni texte ni numéro. C'est ce que compte le plafond du mois ; purgé à 90 jours. | `connecteurs_canaux`, `tenants` |
| `comptes_relies` | 🔒 | 1 | 80 kB | Le compte Microsoft 365, Google ou Dropbox qu'une PERSONNE a relié — pour son agenda, pour l'affichage de ses rendez-vous, pour le rangement des documents de l'entreprise (le SEUL usage d'un compte Dropbox, qui est délié dès que le rangement le quitte), ou (Microsoft) pour envoyer ses e-mails depuis sa boîte et, si elle le demande, y recevoir ses messages : adresse du compte, jetons CHIFFRÉS, autorisations accordées, et si la liaison ne vaut plus. Un par personne et par fournisseur. Le rôle d'exploitation n'y lit que cinq colonnes (qui, chez quel fournisseur, rompue ou non) : ni jeton, ni adresse de compte. | `tenants`, `users` |
| `comptes_relies_etats` | — | 1 | 48 kB | Une liaison EN COURS chez Microsoft, Google ou Dropbox : état à usage unique, vérificateur PKCE (Dropbox ne s'en sert pas), empreinte du témoin posé dans le navigateur, et l'usage demandé (agenda, boîte d'envoi, lecture d'un carnet de contacts, rangement des documents — le seul que la base admette chez Dropbox —, affichage des rendez-vous ou réception des messages). Trente minutes. Sans cloisonnement par ligne — le retour du fournisseur arrive avant toute session — et illisible au rôle d'exploitation. | `tenants`, `users` |
| `comptes_relies_approbations` | 🔒 | 0 | 16 kB | L'approbation de NØDE OS par l'administrateur Microsoft 365 d'une entreprise, notée au retour de Microsoft, avec les fonctions qu'elle couvrait. Une INFORMATION pour l'écran, jamais une autorisation : c'est Microsoft qui accepte ou refuse chaque jeton. | `tenants` |
| `agenda_miroirs` | 🔒 | 1 | 48 kB | Le miroir d'agenda d'un compte relié : en service ou non, ce que la personne veut y voir, l'identifiant du calendrier « NØDE OS » chez le fournisseur, la dernière passe et ce qu'elle a dit. | `comptes_relies`, `tenants`, `users` |
| `agenda_miroir_elements` | 🔒 | 1 | 48 kB | Une ligne par échéance écrite dans l'agenda de la personne : son identifiant chez nous, celui de l'événement chez le fournisseur, l'empreinte de ce qui a été écrit. Ni titre ni texte : la fiche est relue chez Frappe à chaque passe. | `agenda_miroirs`, `tenants` |
| `contacts_imports` | 🔒 | 0 | 32 kB | Le carnet de contacts qu'une PERSONNE vient de faire lire chez Google ou Microsoft, le temps qu'elle coche ceux qui deviennent des pistes : six champs par contact, aucun jeton. Un par personne et par fournisseur, lu par elle seule, vingt-quatre heures au plus — périmé, il n'est plus servi, et il est retiré toutes les cinq minutes. Le rôle d'exploitation n'y lit que deux colonnes (chez qui, jusqu'à quand), pour le purger. | `tenants`, `users` |
| `rangements` | 🔒 | 0 | 24 kB | Le rangement des documents d'une ENTREPRISE — une ligne au plus : chez quel compte relié (celui du Dirigeant qui l'a mis en place), ce qui se range (factures, devis), d'où l'on part, où en est chaque nature, le dossier de NØDE OS chez le fournisseur (Google Drive, OneDrive, Dropbox) et la trace de la dernière passe. Le rôle d'exploitation n'y lit que QUI relever et si cela se passe bien — ni le dossier, ni son adresse. | `comptes_relies`, `tenants`, `users` |
| `rangement_fichiers` | 🔒 | 0 | 24 kB | Une ligne par document déposé, ou en cours de dépôt : son numéro chez Frappe, où il va et sous quel nom, la clé qui permet de le retrouver chez le fournisseur après une coupure, l'identifiant du fichier une fois constaté, et le nombre d'essais. Ni le PDF ni son contenu : seulement de quoi ne pas déposer deux fois. Illisible au rôle d'exploitation. | `rangements` |
| `rendez_vous` | 🔒 | 1 | 64 kB | Les rendez-vous qu'une personne ENREGISTRE dans NØDE OS — depuis la carte « Ajouter à l'agenda » de NØDE Mail : titre, jour (ou plusieurs), heure de Paris, lieu, lien de visio, une phrase d'origine, et l'identifiant du message d'où il vient (une seule ligne par carte). Affichés dans le calendrier de Projets, envoyés dans l'agenda « NØDE OS » (source « Mes rendez-vous »). Par personne, jamais lus par le Dirigeant. Purgés 90 jours après leur dernier jour. Le rôle d'exploitation n'y lit que l'entreprise et la date de création. | `tenants`, `users` |
| `planning_creneaux` | 🔒 | 0 | 40 kB | Le PLANNING D'ÉQUIPE : les créneaux que le Dirigeant pose à ses salariés — la fiche salarié Frappe (`Employee.name`) et son nom, le jour, les heures de Paris, la pause, le genre (chantier, atelier…), un titre, un lieu, une note du Dirigeant, le document servi (affaire, projet ou ordre de fabrication) et la série d'une répétition. Écrit par le seul Dirigeant ; chaque salarié lit les siens (vue Semaine, source d'agenda « Mon planning », sans la note). Purgés 13 mois après leur jour. Le rôle d'exploitation n'y lit que l'entreprise et la date de création. | `tenants` |
| `rendezvous_lectures` | 🔒 | 0 | 16 kB | La DEMANDE d'une personne : « lisez mes rendez-vous dans cet agenda, et affichez-les sur mon accueil ». Une ligne par compte relié qui l'a demandé, avec la trace de la dernière lecture — sa date, le nombre de rendez-vous rendus, ou le mot qui dit pourquoi elle n'a pas abouti. AUCUN rendez-vous : ni intitulé, ni heure, ni lieu — ils sont lus chez le fournisseur à chaque ouverture de l'accueil et ne sont gardés nulle part. Illisible au rôle d'exploitation. | `comptes_relies`, `tenants`, `users` |
| `dossiers_ouverts` | 🔒 | 0 | 24 kB | Les dossiers de SON stockage (Google Drive, OneDrive) qu'une personne a OUVERTS à son assistant, pour qu'il y cherche et y lise. Une ligne par dossier coché : son identifiant chez le fournisseur, le nom qu'il portait ce jour-là, et la trace de ce qui s'y est fait — la date du dernier regard, le nombre de fichiers lus. AUCUN fichier : ni contenu, ni nom de fichier, ni liste de ce qu'un dossier contient — tout cela est lu chez le fournisseur à la demande, et ne vit que dans la conversation. C'est sur cette liste que le code s'appuie pour s'en tenir aux dossiers cochés, l'autorisation accordée couvrant tout le stockage. Illisible au rôle d'exploitation. | `comptes_relies`, `tenants`, `users` |

#### CRM (ce que NØDE OS garde à côté de Frappe)

Les pistes, les affaires et leurs adresses vivent chez Frappe. Ici, seulement ce qui s'en DÉDUIT et ne doit pas s'écrire sur une fiche.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `positions_adresses` | 🔒 | 437 | 184 kB | Le point sur la carte de chaque adresse déjà située par le CRM (service de géocodage de l'IGN) : une EMPREINTE de l'adresse — jamais l'adresse elle-même, ni le nom de la piste —, la précision obtenue (adresse, commune, introuvable) et deux coordonnées. Évite de redemander cinq cents adresses à chaque ouverture de la carte. Détruite après 13 mois sans demande. | `tenants` |
| `marches_profils` | 🔒 | 1 | 32 kB | Le réglage du tri des marchés publics, quand le Dirigeant l'a posé : ses métiers (des codes de descripteurs du BOAMP), sa zone (des codes de départements), les genres de marchés, et le département de l'entreprise. Une ligne par entreprise ; AUCUNE tant que rien n'est réglé — le tri est alors déduit à la volée, et rien de déduit n'est écrit. | `tenants` |
| `marches_suivis` | 🔒 | 4 | 32 kB | Ce que chaque équipe a décidé d'une annonce du BOAMP : suivie (avec le nom de l'affaire créée dans le CRM) ou écartée. Seul l'IDENTIFIANT de l'avis est gardé, avec sa date limite — ni son objet, ni son acheteur, ni son texte, ni qui a décidé. Détruite 13 mois après la date limite du marché. | `tenants` |
| `marches_vus` | 🔒 | 3 | 32 kB | Pour chaque personne, les NUMÉROS des avis du BOAMP qu'elle avait sous les yeux à sa dernière visite des marchés publics, et l'heure de cette visite : de quoi compter ce qui est paru depuis (la pastille du menu du CRM). Des numéros d'avis publics ; aucun texte d'avis. Détruite treize mois après la dernière visite, ou avec la personne (migration 076). | `tenants`, `users` |
| `marches_fiches` | — | 16 | 48 kB | Ce que l'assistant des marchés a écrit D'AVANCE d'un avis du BOAMP, une fois pour TOUTES les entreprises : un titre en mots de tous les jours, une phrase, le métier concerné — et les faits que le CODE a lus de l'avis (montant, durée, nombre de lots, critères, visite). Des informations publiques sur un marché public : aucune entreprise cliente n'y figure, d'où une table sans cloisonnement. Aucune personne non plus : le code refuse d'écrire une fiche qui en porterait la trace, et la base le refuse une seconde fois (une arobase, un jeton de masquage). Toujours aucun corps d'avis. Des textes vides : l'assistant n'a pas su écrire une fiche qu'on puisse garder — la ligne reste, pour compter les essais (deux au plus par consigne). Détruite quatre mois après la date limite du marché (`ops/purger-donnees-perimees.sh`) ; l'application, elle, n'en supprime jamais. | — |
| `marches_pertinences` | 🔒 | 16 | 24 kB | Ce que l'assistant a dit d'un marché pour UNE entreprise : « votre métier », « à regarder », « pas votre métier » — ou « aucun », quand il a été interrogé sans rien rendre d'utilisable (gardé aussi, pour ne pas le redemander sans fin) —, sa raison en quelques mots, et l'EMPREINTE du métier d'après lequel c'est jugé : le métier change, l'avis est rejugé. Part avec sa fiche (même script de purge) et avec l'entreprise. Le rôle d'exploitation compte les avis ; il ne lit ni quels marchés, ni pourquoi. | `tenants` |
| `marches_metiers` | 🔒 | 1 | 24 kB | La phrase par laquelle le Dirigeant dit le métier de son entreprise à l'assistant des marchés (quatre cents caractères) : ce qu'elle fait, et ce qu'elle ne fait pas. Une ligne par entreprise qui l'a écrite ; une phrase vide l'efface. Elle PART au modèle avec les fiches à juger. À part du réglage du tri (`marches_profils`) : elle vit aussi chez qui n'a rien réglé. Ni qui l'a écrite, ni quand elle a changé avant : c'est le réglage de l'entreprise. Le rôle d'exploitation sait qu'elle existe, pas ce qu'elle dit. | `tenants` |

#### Le pont vers Frappe

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `frappe_sync_queue` | 🔒 | 90 | 120 kB | File d'attente durable des écritures vers Frappe (créer un site, installer ERPNext, pousser un utilisateur ou un rôle) : tentatives, prochaine échéance, dernière erreur, alerte. | `tenants` |

#### Mesure d'audience (sans cookie, sans identité)

Des COMPTEURS par jour. Aucune adresse IP, aucun identifiant de visiteur.

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `audience_publique` | — | 145 | 80 kB | Vues par jour et par page du site public. | — |
| `audience_sources` | — | 17 | 24 kB | D'où arrivent les visites du site public, par jour : le nom du site d'origine ou l'étiquette d'un de nos liens. Jamais la page d'origine, ni une recherche. | — |
| `vues_ecrans` | 🔒 | 526 | 160 kB | Vues par jour, par logiciel et par écran, pour chaque entreprise. | `tenants` |

#### Newsletter

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `newsletter_abonnes` | — | 11 | 80 kB | Abonnés à la lettre d'information : adresse, jeton de désinscription, consentement. | — |
| `newsletter_envois` | — | 10 | 32 kB | Ce qui a été envoyé à qui. | `newsletter_abonnes` |

#### Technique

| Table | | Lignes | Taille | À quoi elle sert | Renvoie vers |
|---|---|---:|---:|---|---|
| `schema_migrations` | — | 86 | 32 kB | Les migrations appliquées, dans l'ordre. | — |

### 2.4 Les tables hors cloisonnement, et pourquoi

| Table | Raison |
|---|---|
| `app_role_catalog` | Référentiel commun, aucune donnée de client. |
| `audience_publique` | Compteurs du site public : aucune entreprise n'est concernée. |
| `audience_sources` | Compteurs du site public : aucune entreprise n'est concernée. |
| `billing_relances` | Écrite par la tâche de relance, qui travaille en travers du parc. |
| `comptes_relies_etats` | ⚠️ raison non documentée — à examiner |
| `credits_annuels_lookup` | Annuaire pour une tâche de fond (déclencheur). |
| `demandes_demo` | ⚠️ raison non documentée — à examiner |
| `email_verifications` | Avant l'inscription : l'entreprise n'existe pas encore. |
| `fe_etats_oauth` | Le retour d'OAuth arrive sur le domaine racine, sans session. |
| `inscription_refus` | Compteurs de visiteurs anonymes, avant toute entreprise. |
| `invitation_lookup` | Annuaire : il faut trouver l'entreprise À PARTIR du jeton. |
| `marches_fiches` | Des informations publiques sur des marchés publics, les mêmes pour toutes les entreprises : aucune n'y figure, ni aucune personne. |
| `newsletter_abonnes` | Des visiteurs, pas des clients. |
| `newsletter_envois` | Idem. |
| `onboarding_brouillons` | Accédée par jeton, avant que la session existe. |
| `onboarding_lookup` | Annuaire (déclencheur). |
| `parcours_inscription` | Visiteurs anonymes. |
| `password_resets` | La personne n'est pas connectée, par définition. |
| `past_due_lookup` | Annuaire pour la tâche de relance (déclencheur). |
| `rate_limits` | Compteurs techniques, souvent AVANT toute identité. |
| `schema_migrations` | Technique. |
| `site_lookup` | Annuaire : il faut trouver l'entreprise à partir du nom d'hôte. |
| `sso_tickets` | Passage entre deux domaines, avant la session. |
| `stripe_customer_lookup` | Annuaire pour les webhooks Stripe, qui arrivent sans session. |
| `stripe_events` | Webhooks Stripe : reçus avant de savoir à qui ils s'adressent. |
| `user_directory` | Annuaire de connexion (déclencheur). |

**Les déclencheurs** tiennent les annuaires à jour, et eux seuls : `invitations_sync_lookup` (sur `invitations`), `tenants_sync_onboarding_lookup` (sur `tenants`), `tenants_sync_site_lookup` (sur `tenants`), `tenants_sync_stripe_lookup` (sur `tenants`), `trg_sync_credits_annuels_lookup` (sur `tenants`), `trg_sync_past_due_lookup` (sur `tenants`), `users_sync_directory` (sur `users`).

**Les fonctions** : `app_current_tenant`, `sync_credits_annuels_lookup` (SECURITY DEFINER), `sync_invitation_lookup` (SECURITY DEFINER), `sync_onboarding_lookup` (SECURITY DEFINER), `sync_past_due_lookup` (SECURITY DEFINER), `sync_site_lookup` (SECURITY DEFINER), `sync_stripe_customer_lookup` (SECURITY DEFINER), `sync_user_directory` (SECURITY DEFINER).

### 2.5 Les colonnes sensibles, et comment elles sont protégées

| Colonne | Ce que c'est | Protection |
|---|---|---|
| `tenants.frappe_api_secret_encrypted` | Secret de la clé de SERVICE du site Frappe de l'entreprise | Chiffré AES-256-GCM (`LAUNCHER_ENCRYPTION_KEY`, hors base) |
| `tenants.frappe_api_key` | Identifiant de cette clé | En clair — inutile sans le secret |
| `autopilot_cles.api_secret_chiffre` | Secret de la clé d'API Frappe PERSONNELLE | Chiffré AES-256-GCM |
| `fe_connexions.jeton_acces / jeton_rafraichissement` | Jetons OAuth de la plateforme agréée | Chiffrés AES-256-GCM |
| `fe_etats_oauth.verificateur` | Vérificateur PKCE d'une connexion en cours | En clair, 10 minutes, usage unique |
| `connecteurs_canaux.adresse_chiffree, cle_chiffree` | Adresse d'un webhook (qui la connaît peut écrire dans le salon) et clé de signature | Chiffrées AES-256-GCM ; illisibles au rôle d'exploitation, qui n'a droit qu'à deux autres colonnes |
| `connecteurs_canaux.adresse_chiffree (canal WhatsApp)` | Le NUMÉRO DE TÉLÉPHONE d'une personne — celui que WhatsApp nous a transmis quand elle s'est inscrite | Chiffré AES-256-GCM ; illisible au rôle d'exploitation ; effacé dès que la personne répond « STOP » |
| `whatsapp_invitations.code_empreinte, whatsapp_destinataires.empreinte` | Empreintes d'un code d'invitation et d'un numéro de téléphone | HMAC-SHA256 dont la clé vit hors de la base : ni le code ni le numéro ne s'en déduisent |
| `comptes_relies.jeton_acces, jeton_rafraichissement` | Jetons OAuth du compte Microsoft 365 ou Google d'une personne — ils permettent d'écrire dans son agenda et, selon ce qu'elle a accordé, d'y lire ses rendez-vous ou de déposer dans son stockage | Chiffrés AES-256-GCM ; illisibles au rôle d'exploitation, qui n'a droit qu'à cinq autres colonnes |
| `comptes_relies.compte, nom` | Adresse et nom du compte relié | En clair, cloisonnés par entreprise et lus par la seule personne ; illisibles au rôle d'exploitation |
| `comptes_relies_etats.verificateur` | Vérificateur PKCE d'une liaison en cours | En clair, trente minutes, usage unique ; table illisible au rôle d'exploitation |
| `contacts_imports.contacts, compte` | Carnet d'adresses d'une personne (des TIERS : nom, organisation, fonction, e-mail, téléphone) et adresse du compte dont il vient | En clair, vingt-quatre heures au plus ; cloisonnés par entreprise et lus par la seule personne ; illisibles au rôle d'exploitation |
| `rangement_fichiers.document, nom` | Numéro d'un devis ou d'une facture, et nom du fichier déposé (qui porte le nom du CLIENT) | En clair, cloisonnés par entreprise ; illisibles au rôle d'exploitation. Le PDF lui-même n'est jamais gardé chez nous |
| `sso_tickets.sid` | Identifiant de session Frappe en transit | En clair, vie très courte, usage unique |
| `email_verifications.code_hash, password_resets.token_hash` | Codes et jetons de vérification | Empreinte SHA-256 seulement |
| `pointage_bornes.jeton_sceau, pointage_codes.code_sceau` | Jeton d'appareil, code personnel | Scellés (empreinte à clé), illisibles |
| `invitations.token, tenants.onboarding_token, newsletter_abonnes.jeton` | Jetons de lien | En clair — ce sont des liens envoyés par e-mail, à expiration |
| `ia_sessions.transcription, rapport` | Propos tenus en réunion ou en entretien | En clair en base ; cloisonnés par entreprise ET par visibilité ; l'audio est dans un volume |
| `users.avatar` | Photo de profil | En clair (octets), type relu dans les octets à l'envoi |
| `fe_factures.contenu` | Contenu complet d'une facture reçue | En clair (JSON), cloisonné par entreprise |

⚠️ La clé `LAUNCHER_ENCRYPTION_KEY` vit hors de la base. La perdre rend tous les secrets chiffrés illisibles, sans message d'erreur à la restauration : elle se sauvegarde À PART des dumps.

## 3. MariaDB : le métier, une base par entreprise

*Relevé du 13/10/2026 (MariaDB 10.11).* Chaque entreprise a SON site Frappe, donc SA base : le cloisonnement y est physique, pas logique. La correspondance est dans `tenants.frappe_site`.

| Site | Applications installées | Tables | Taille |
|---|---|---:|---:|
| `node-tech.node-os.fr` | frappe, crm, erpnext, hrms, nodeos_sso | 893 | 93 Mo |
| `client-a.node-os.fr` | frappe, crm, nodeos_sso, erpnext, hrms | 893 | 58 Mo |
| `client-b.node-os.fr` | frappe, crm, nodeos_sso | 282 | 21 Mo |
| `client-c.node-os.fr` | frappe, crm, nodeos_sso | 282 | 21 Mo |
| `gmail-atelier.node-os.fr` | frappe, crm, nodeos_sso | 282 | 16 Mo |
| `client-d.node-os.fr` | frappe, crm, nodeos_sso | 282 | 16 Mo |
| `crm.localhost` | frappe, crm (site technique d'origine) | 282 | 23 Mo |

Un espace **Freemium** n'a que Frappe + CRM (282 tables) ; ERPNext et HRMS (611 tables de plus) ne s'installent qu'avec un forfait qui inclut la gestion. Sur un site complet : 970 types de documents — frappe 273, erpnext 502, hrms 149, crm 46.

**Ce que NØDE OS y a ajouté** (le reste est le schéma standard de Frappe/ERPNext, que nous ne modifions pas) :

| Document | Champ | Rôle |
|---|---|---|
| `Company`, `Customer`, `Supplier` | `siren` | Adresse de facturation électronique (annuaire de la réforme) |
| `Company` | `regime_tva`, `nature_activite` | Ce que la facture électronique doit déclarer |
| `Customer`, `Quotation` | `crm_deal` | Rattache un client ou un devis à l'affaire CRM d'origine |

Ces champs sont posés par `ensureErpInvariants` (launcher), rejouable. L'application `nodeos_sso` n'ajoute aucune table : seulement des points d'entrée de connexion.

**Ce que lisent et écrivent les écrans maison**, par logiciel :

| Logiciel | Types de documents Frappe |
|---|---|
| ERP | Customer, Supplier, Item, Quotation, Sales Order, Delivery Note, Sales Invoice, Payment Entry, Purchase Order, Purchase Receipt, Purchase Invoice, Journal Entry, Account, modèles de taxes (vente et achat), Warehouse, Stock Entry, BOM, Work Order, Job Card |
| CRM | CRM Lead, CRM Deal, CRM Organization, Contact, CRM Task, FCRM Note, CRM Call Log, CRM Product, CRM Lost Reason |
| RH | Employee, Department, Designation, Leave Application, Leave Allocation, Holiday List, Expense Claim, Attendance, Salary Slip |
| Projets | Project, Task, Timesheet, Activity Type |
| Messagerie | Email Account, Communication, File |
| Comptabilité (lecture) | GL Entry — l'export FEC et les tableaux de bord en sortent |

## 4. Redis

Cache et files d'attente de Frappe (≈ 500 clés, la moitié à expiration). Instantanés sur disque par défaut, mais **rien n'y est source de vérité** : le vider ralentit, ne perd rien.

## 5. SQLite de la plateforme d'agents

*Relevé du 17/09/2026.* `agent_platform.db` (volume `nodeos_agent_data`, 4,9 Mo) : `agent_sessions`, `agent_logs`, `learning_runs`, `learned_knowledge`, `learned_documents`, `workflows`, `workflow_logs`, `system_settings`.

⚠️ `learning_runs` comptait **56 118 lignes** ce jour-là alors que toutes les autres tables sont presque vides : c'est un journal qui grossit sans purge. Sans gravité aujourd'hui (5 Mo), à borner avant que ce ne le soit.

## 6. Les volumes de fichiers

| Volume | Contenu | Taille relevée |
|---|---|---:|
| `nodeos_postgres_data` | La base PostgreSQL | 72 Mo |
| `crm_mariadb-data` | Toutes les bases MariaDB | 714 Mo |
| `crm_frappe-bench-data` | Code de Frappe ET fichiers des sites (pièces jointes, PDF) | 2,3 Go |
| `nodeos_sessions_audio` | Audio des Sessions IA (référencé par `ia_sessions.audio_chemin`) | 13 Mo |
| `nodeos_agent_data` | La base SQLite des agents | 5 Mo |
| `nodeos_caddy_data` | Certificats TLS | — |
| `crm_mariadb-avant-1011` | ⚠️ Copie de retour arrière de la montée MariaDB 10.8 → 10.11 : **à supprimer** | 700 Mo |

## 7. Ce qui relie les magasins entre eux

Aucune clé étrangère ne traverse deux bases : ces liens ne tiennent que par le code. Ce sont donc les endroits où une incohérence peut naître.

| De (PostgreSQL) | Vers | Nature du lien |
|---|---|---|
| `tenants.frappe_site` | un site Frappe = une base MariaDB | LE lien principal. Se tromper de site dépose les données d'un client chez un autre : toute écriture passe par `resolveTenantTarget`. |
| `users.email` | `User` de Frappe | Même adresse des deux côtés ; la file `frappe_sync_queue` pousse les créations et les rôles. |
| `user_app_roles` | rôles du `User` Frappe | PostgreSQL décide, Frappe applique. |
| `autopilot_cles` | clé d'API du `User` Frappe | Une tâche planifiée agit avec les droits de son créateur. |
| `mail_boites.compte_frappe` | `Email Account` | Le mot de passe de la boîte est chez Frappe. |
| `mail_releves_microsoft.boite_id` | `Communication` (par `mail_boites.compte_frappe`) | Les messages relevés d'une boîte Microsoft 365 sont enregistrés chez Frappe ; ici, seulement le curseur. |
| `mail_suivis.message_id` | `Communication` | Référence seule. |
| `fe_factures.document` | `Sales Invoice` / `Purchase Invoice` | Référence par nom de document. |
| `pointage_*.affaire` | `Project` ou `Task` (`affaire_type`) | Référence par nom de document. |
| `ia_sessions.audio_chemin` | volume `nodeos_sessions_audio` | Chemin de fichier. |
| `tenants.stripe_customer_id` | Stripe | Source de vérité de la facturation, hors de nos murs. |

## 8. Sauvegardes

`ops/backup.sh` archive PostgreSQL, **chaque** base MariaDB (une par site), les fichiers des sites et l'audio, chiffre le tout (age) ; le Mac de l'exploitant récupère l'archive toutes les 6 heures. `ops/verify-restore.sh` restaure dans une base jetable et rejoue les contrôles de cloisonnement. La clé privée age et `LAUNCHER_ENCRYPTION_KEY` ne sont PAS dans l'archive : sans elles, elle est inutilisable.

## Annexe — toutes les colonnes de PostgreSQL

### `agenda_abonnements`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `user_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `version` | integer | non | 1 |
| `actif` | boolean | non | true |
| `sources` | text[] | non | ARRAY['rendezvous'::text, 'planning'::text, 'relances'::text, 'taches' |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `derniere_lecture_le` | timestamp with time zone | oui |  |
| `dernier_lecteur` | character varying(40) | oui |  |
| `lectures` | integer | non | 0 |

- *contrôle* : `CHECK ((version > 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (user_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `agenda_miroir_elements`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `compte_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `uid` | character varying(200) | non |  |
| `evenement` | text | oui |  |
| `transaction` | character varying(40) | non |  |
| `empreinte` | character varying(64) | non | ''::character varying |
| `maj_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (compte_id) REFERENCES agenda_miroirs(compte_id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (compte_id, uid)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `agenda_miroirs`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `compte_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `actif` | boolean | non | true |
| `sources` | text[] | non | ARRAY['rendezvous'::text, 'planning'::text, 'relances'::text, 'taches' |
| `calendrier` | text | oui |  |
| `arret_motif` | character varying(300) | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `derniere_passe_le` | timestamp with time zone | oui |  |
| `dernier_succes_le` | timestamp with time zone | oui |  |
| `dernier_detail` | character varying(300) | oui |  |
| `echecs_de_suite` | integer | non | 0 |
| `a_jour` | integer | non | 0 |
| `passe_debutee_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK ((a_jour >= 0))`
- *contrôle* : `CHECK ((echecs_de_suite >= 0))`
- *clé étrangère* : `FOREIGN KEY (compte_id) REFERENCES comptes_relies(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (compte_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `ai_preferences`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `tone` | character varying(32) | oui |  |
| `language` | character varying(32) | oui |  |
| `model` | character varying(32) | oui |  |
| `business_context` | text | oui |  |
| `guardrails` | text | oui |  |
| `updated_by` | uuid | oui |  |
| `updated_at` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE NULLS NOT DISTINCT (tenant_id, user_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select

### `app_role_catalog`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `app_key` | character varying(64) | non |  |
| `frappe_role` | character varying(64) | non |  |
| `label_fr` | character varying(255) | non |  |
| `min_plan` | character varying(32) | non | 'starter'::character varying |

- *contrôle* : `CHECK (((min_plan)::text = ANY ((ARRAY['freemium'::character varying, 'starter'::character varying, 'pro_business'::character varying, 'enterprise'::character varying])::text[])))`
- *clé primaire* : `PRIMARY KEY (app_key, frappe_role)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select ; `nodeos_worker` select

### `atelier_conversations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `auteur` | uuid | non |  |
| `titre` | character varying(200) | non | 'Nouvelle conversation'::character varying |
| `archivee` | boolean | non | false |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `origine` | character varying(32) | non | 'atelier'::character varying |
| `niveau` | character varying(8) | oui |  |
| `contexte` | jsonb | oui |  |

- *contrôle* : `CHECK (((niveau IS NULL) OR ((niveau)::text = ANY ((ARRAY['faible'::character varying, 'moyen'::character varying, 'fort'::character varying])::text[]))))`
- *contrôle* : `CHECK (((origine)::text ~ '^[a-z_]{2,32}$'::text))`
- *clé étrangère* : `FOREIGN KEY (auteur) REFERENCES users(id) ON DELETE RESTRICT`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `atelier_messages`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `conversation_id` | uuid | non |  |
| `rang` | integer | non |  |
| `role` | character varying(16) | non |  |
| `contenu` | text | non | ''::text |
| `outil_nom` | character varying(64) | oui |  |
| `outil_appel_id` | character varying(128) | oui |  |
| `outil_params` | jsonb | oui |  |
| `outil_resultat` | jsonb | oui |  |
| `outil_statut` | character varying(16) | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `pieces` | jsonb | oui |  |

- *contrôle* : `CHECK (((outil_statut)::text = ANY ((ARRAY['execute'::character varying, 'en_attente'::character varying, 'refuse'::character varying, 'echec'::character varying])::text[])))`
- *contrôle* : `CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying, 'outil'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (conversation_id) REFERENCES atelier_conversations(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (conversation_id, rang)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `atelier_plans`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `plan` | jsonb | non |  |
| `version` | integer | non | 1 |
| `modifie_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((jsonb_typeof(plan) = 'object'::text))`
- *contrôle* : `CHECK ((pg_column_size(plan) <= 262144))`
- *contrôle* : `CHECK ((version >= 1))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` insert,select,update ; `nodeos_backup` select

### `audience_publique`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `jour` | date | non |  |
| `chemin` | character varying(64) | non |  |
| `vues` | integer | non | 0 |
| `visites_entrantes` | integer | non | 0 |

- *contrôle* : `CHECK ((visites_entrantes >= 0))`
- *contrôle* : `CHECK ((vues >= 0))`
- *clé primaire* : `PRIMARY KEY (jour, chemin)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `audience_sources`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `jour` | date | non | CURRENT_DATE |
| `source` | character varying(40) | non |  |
| `visites` | integer | non | 0 |

- *contrôle* : `CHECK (((source)::text ~ '^[a-z0-9][a-z0-9.:-]{0,39}$'::text))`
- *contrôle* : `CHECK ((visites >= 0))`
- *clé primaire* : `PRIMARY KEY (jour, source)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `autopilot_cles`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `api_key` | character varying(64) | non |  |
| `api_secret_chiffre` | text | non |  |
| `cree_le` | timestamp with time zone | non | now() |
| `utilisee_le` | timestamp with time zone | oui |  |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, user_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select

### `autopilot_executions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `tache_id` | uuid | non |  |
| `occurrence` | timestamp with time zone | non |  |
| `statut` | character varying(16) | non | 'encours'::character varying |
| `demarre_le` | timestamp with time zone | non | now() |
| `termine_le` | timestamp with time zone | oui |  |
| `duree_ms` | integer | oui |  |
| `action` | character varying(64) | non |  |
| `tache_nom` | character varying(140) | non |  |
| `resume` | text | oui |  |
| `erreur` | text | oui |  |
| `credits_debites` | integer | non | 0 |

- *contrôle* : `CHECK (((statut)::text = ANY ((ARRAY['encours'::character varying, 'succes'::character varying, 'echec'::character varying, 'ignoree'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tache_id) REFERENCES autopilot_taches(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (tenant_id, tache_id, occurrence)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select,update

### `autopilot_planifications`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tache_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `type` | character varying(16) | non |  |
| `cron` | character varying(120) | oui |  |
| `echeance` | timestamp with time zone | oui |  |
| `fuseau` | character varying(64) | non | 'Europe/Paris'::character varying |
| `prochaine_execution` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK (((((type)::text = 'recurrent'::text) AND (cron IS NOT NULL)) OR (((type)::text = 'unique'::text) AND (echeance IS NOT NULL))))`
- *contrôle* : `CHECK (((type)::text = ANY ((ARRAY['unique'::character varying, 'recurrent'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tache_id) REFERENCES autopilot_taches(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tache_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select

### `autopilot_taches`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `nom` | character varying(140) | non |  |
| `description` | text | oui |  |
| `createur` | uuid | non |  |
| `statut` | character varying(16) | non | 'actif'::character varying |
| `action` | character varying(64) | non |  |
| `parametres` | jsonb | non | '{}'::jsonb |
| `max_tentatives` | smallint | non | 3 |
| `delai_reprise_s` | integer | non | 300 |
| `plafond_credits_jour` | integer | non | 50 |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((delai_reprise_s >= 60) AND (delai_reprise_s <= 86400)))`
- *contrôle* : `CHECK (((max_tentatives >= 1) AND (max_tentatives <= 10)))`
- *contrôle* : `CHECK (((plafond_credits_jour >= 0) AND (plafond_credits_jour <= 5000)))`
- *contrôle* : `CHECK (((statut)::text = ANY ((ARRAY['actif'::character varying, 'pause'::character varying, 'archive'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (createur) REFERENCES users(id) ON DELETE RESTRICT`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select

### `billing_relances`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `episode` | timestamp with time zone | non |  |
| `palier` | smallint | non |  |
| `envoye_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, episode, palier)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select ; `nodeos_worker` insert,select

### `comptes_relies`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `fournisseur` | character varying(16) | non |  |
| `compte` | character varying(254) | non |  |
| `nom` | character varying(200) | oui |  |
| `identifiant` | character varying(80) | non |  |
| `annuaire` | character varying(80) | non |  |
| `portees` | text[] | non | ARRAY[]::text[] |
| `jeton_acces` | text | non |  |
| `acces_expire_le` | timestamp with time zone | non |  |
| `jeton_rafraichissement` | text | non |  |
| `relie_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `rompue_le` | timestamp with time zone | oui |  |
| `erreur` | character varying(300) | oui |  |

- *contrôle* : `CHECK (((fournisseur)::text = ANY ((ARRAY['microsoft'::character varying, 'google'::character varying, 'dropbox'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (id, user_id, tenant_id)`
- *unicité* : `UNIQUE (user_id, fournisseur)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `comptes_relies_approbations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `fournisseur` | character varying(16) | non |  |
| `annuaire` | character varying(80) | oui |  |
| `approuve_le` | timestamp with time zone | non | now() |
| `usages` | text[] | non | '{agenda}'::text[] |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, fournisseur)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `comptes_relies_etats`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `etat` | text | non |  |
| `fournisseur` | character varying(16) | non |  |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `frappe_site` | character varying(200) | non |  |
| `verificateur` | text | non |  |
| `empreinte_navigateur` | text | non |  |
| `portees` | text[] | non |  |
| `expire_le` | timestamp with time zone | non |  |
| `cree_le` | timestamp with time zone | non | now() |
| `usage` | character varying(16) | non | 'agenda'::character varying |

- *contrôle* : `CHECK ((((fournisseur)::text <> 'dropbox'::text) OR ((usage)::text = 'fichiers'::text)))`
- *contrôle* : `CHECK (((usage)::text = ANY ((ARRAY['agenda'::character varying, 'courrier'::character varying, 'contacts'::character varying, 'fichiers'::character varying, 'rendezvous'::character varying, 'reception'::character varyin`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (etat)`

- *droits* : `nodeos_app` delete,insert,select ; `nodeos_backup` select

### `connecteurs_canaux`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `genre` | character varying(16) | non |  |
| `libelle` | character varying(80) | non |  |
| `adresse_chiffree` | text | non |  |
| `adresse_apercu` | character varying(120) | non |  |
| `cle_chiffree` | text | oui |  |
| `evenements` | text[] | non | ARRAY[]::text[] |
| `actif` | boolean | non | true |
| `coupe_motif` | character varying(300) | oui |  |
| `cree_par` | uuid | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `dernier_envoi_le` | timestamp with time zone | oui |  |
| `dernier_succes_le` | timestamp with time zone | oui |  |
| `dernier_detail` | character varying(300) | oui |  |
| `echecs_de_suite` | integer | non | 0 |

- *contrôle* : `CHECK ((echecs_de_suite >= 0))`
- *contrôle* : `CHECK (((genre)::text = ANY ((ARRAY['slack'::character varying, 'discord'::character varying, 'google_chat'::character varying, 'teams'::character varying, 'whatsapp'::character varying, 'webhook'::character varying])::t`
- *contrôle* : `CHECK ((((genre)::text <> 'whatsapp'::text) OR (cle_chiffree IS NULL)))`
- *clé étrangère* : `FOREIGN KEY (cree_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (id, tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `connecteurs_curseurs`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `evenement` | character varying(40) | non |  |
| `curseur` | character varying(40) | non |  |
| `actif_depuis` | character varying(40) | non |  |
| `releve_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, evenement)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `connecteurs_envois`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `occurrence_id` | bigint | non |  |
| `canal_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `etat` | character varying(12) | non | 'attente'::character varying |
| `tentatives` | integer | non | 0 |
| `prochaine_le` | timestamp with time zone | non | now() |
| `cree_le` | timestamp with time zone | non | now() |
| `termine_le` | timestamp with time zone | oui |  |
| `detail` | character varying(300) | oui |  |

- *contrôle* : `CHECK (((etat)::text = ANY ((ARRAY['attente'::character varying, 'envoye'::character varying, 'abandonne'::character varying])::text[])))`
- *contrôle* : `CHECK ((tentatives >= 0))`
- *clé étrangère* : `FOREIGN KEY (canal_id) REFERENCES connecteurs_canaux(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (occurrence_id) REFERENCES connecteurs_occurrences(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (occurrence_id, canal_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `connecteurs_occurrences`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | bigint | non |  |
| `tenant_id` | uuid | non |  |
| `evenement` | character varying(40) | non |  |
| `occurrence` | character varying(140) | non |  |
| `document` | character varying(140) | non |  |
| `detectee_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (tenant_id, evenement, occurrence)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `contacts_imports`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `fournisseur` | character varying(16) | non |  |
| `compte` | character varying(320) | non |  |
| `contacts` | jsonb | non |  |
| `nombre` | integer | non |  |
| `tronque` | boolean | non | false |
| `cree_le` | timestamp with time zone | non | now() |
| `expire_le` | timestamp with time zone | non | (now() + '24:00:00'::interval) |

- *contrôle* : `CHECK (((fournisseur)::text = ANY ((ARRAY['microsoft'::character varying, 'google'::character varying])::text[])))`
- *contrôle* : `CHECK ((nombre >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (user_id, fournisseur)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `course_progress`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `course_id` | character varying(64) | non |  |
| `step_index` | integer | non | 0 |
| `quiz_score` | integer | oui |  |
| `completed_at` | timestamp with time zone | oui |  |
| `started_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((quiz_score >= 0) AND (quiz_score <= 100)))`
- *contrôle* : `CHECK ((step_index >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (user_id, course_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `credit_transactions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `delta` | integer | non |  |
| `balance_after` | integer | non |  |
| `reason` | character varying(64) | non |  |
| `feature` | character varying(64) | oui |  |
| `model` | character varying(128) | oui |  |
| `ref` | text | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `achetes_consommes` | integer | non | 0 |

- *contrôle* : `CHECK ((achetes_consommes >= 0))`
- *contrôle* : `CHECK ((balance_after >= 0))`
- *contrôle* : `CHECK ((delta <> 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select ; `nodeos_backup` select

### `credits_annuels_lookup`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `plan` | text | non |  |
| `credits_renewed_at` | timestamp with time zone | oui |  |

- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select

### `demandes_demo`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `recue_le` | timestamp with time zone | non | now() |
| `reponses` | jsonb | non |  |
| `email` | character varying(160) | non |  |
| `entreprise` | character varying(120) | non |  |
| `piste` | character varying(140) | oui |  |
| `erreur` | text | oui |  |
| `prevenu_le` | timestamp with time zone | oui |  |
| `confirme_le` | timestamp with time zone | oui |  |

- *clé primaire* : `PRIMARY KEY (id)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `discussion_attributions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `role_id` | uuid | non |  |
| `user_id` | uuid | non |  |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id, role_id) REFERENCES discussion_roles(tenant_id, id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (role_id, user_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `discussion_evenements`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `seq` | bigint | non |  |
| `type` | character varying(32) | non |  |
| `salon_id` | uuid | oui |  |
| `ref_id` | uuid | oui |  |
| `cree_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((type)::text = ANY ((ARRAY['message_cree'::character varying, 'message_modifie'::character varying, 'message_supprime'::character varying, 'salon_cree'::character varying, 'salon_modifie'::character varying, 'sal`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, seq)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `discussion_exceptions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `salon_id` | uuid | non |  |
| `role_id` | uuid | oui |  |
| `user_id` | uuid | oui |  |
| `autorise` | integer | non | 0 |
| `refuse` | integer | non | 0 |

- *contrôle* : `CHECK ((autorise >= 0))`
- *contrôle* : `CHECK (((role_id IS NULL) <> (user_id IS NULL)))`
- *contrôle* : `CHECK (((autorise & refuse) = 0))`
- *contrôle* : `CHECK ((refuse >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id, role_id) REFERENCES discussion_roles(tenant_id, id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id, salon_id) REFERENCES discussion_salons(tenant_id, id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `discussion_messages`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `salon_id` | uuid | non |  |
| `auteur` | uuid | oui |  |
| `contenu` | text | non |  |
| `cree_le` | timestamp with time zone | non | clock_timestamp() |
| `modifie_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK (((char_length(contenu) >= 1) AND (char_length(contenu) <= 4000)))`
- *clé étrangère* : `FOREIGN KEY (auteur) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id, salon_id) REFERENCES discussion_salons(tenant_id, id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `discussion_roles`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `nom` | character varying(40) | non |  |
| `couleur` | character varying(7) | oui |  |
| `permissions` | integer | non | 0 |
| `position` | integer | non | 0 |
| `par_defaut` | boolean | non | false |
| `cree_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((couleur IS NULL) OR ((couleur)::text ~ '^#[0-9a-f]{6}$'::text)))`
- *contrôle* : `CHECK (((char_length(btrim((nom)::text)) >= 1) AND (char_length(btrim((nom)::text)) <= 40)))`
- *contrôle* : `CHECK ((permissions >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (tenant_id, id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `discussion_salons`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `nom` | character varying(40) | non |  |
| `sujet` | character varying(300) | oui |  |
| `position` | integer | non | 0 |
| `cree_par` | uuid | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `archive_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK (((nom)::text ~ '^[a-z0-9][a-z0-9_-]{0,39}$'::text))`
- *clé étrangère* : `FOREIGN KEY (cree_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (tenant_id, id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `discussion_sequences`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `dernier` | bigint | non | 0 |

- *contrôle* : `CHECK ((dernier >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `dossiers_ouverts`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `compte_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `dossier` | character varying(200) | non |  |
| `nom` | character varying(200) | non |  |
| `ouvert_le` | timestamp with time zone | non | now() |
| `lu_le` | timestamp with time zone | oui |  |
| `fichiers_lus` | integer | non | 0 |

- *contrôle* : `CHECK (((dossier)::text <> ''::text))`
- *contrôle* : `CHECK ((fichiers_lus >= 0))`
- *clé étrangère* : `FOREIGN KEY (compte_id, user_id, tenant_id) REFERENCES comptes_relies(id, user_id, tenant_id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (compte_id, dossier)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `email_verifications`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `email` | character varying(320) | non |  |
| `code_hash` | character(64) | non |  |
| `essais` | smallint | non | 0 |
| `expire_le` | timestamp with time zone | non | (now() + '00:15:00'::interval) |
| `verifie_le` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |

- *clé primaire* : `PRIMARY KEY (email)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `erp_metiers`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `metier` | character varying(24) | non |  |
| `ajoutes` | text[] | non | '{}'::text[] |
| `retires` | text[] | non | '{}'::text[] |
| `modifie_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((array_to_string((ajoutes \|\| retires), ','::text) ~ '^([a-z]+/[a-z0-9-]+(,\|$))*$'::text))`
- *contrôle* : `CHECK (((metier)::text ~ '^[a-z][a-z-]{1,23}$'::text))`
- *contrôle* : `CHECK (((cardinality(ajoutes) <= 100) AND (cardinality(retires) <= 100)))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` insert,select,update ; `nodeos_backup` select

### `fe_connexions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `entreprise_id` | bigint | non |  |
| `entreprise_nom` | character varying(200) | non |  |
| `entreprise_numero` | character varying(40) | non |  |
| `numero_schema` | character varying(40) | non |  |
| `environnement` | character varying(12) | non |  |
| `jeton_acces` | text | non |  |
| `acces_expire_le` | timestamp with time zone | non |  |
| `jeton_rafraichissement` | text | oui |  |
| `connecte_par` | uuid | oui |  |
| `connecte_le` | timestamp with time zone | non | now() |
| `dernier_id_facture` | bigint | non | 0 |
| `dernier_id_evenement` | bigint | non | 0 |
| `derniere_synchro` | timestamp with time zone | oui |  |
| `erreur` | text | oui |  |
| `rompue_le` | timestamp with time zone | oui |  |
| `synchro_debutee_le` | timestamp with time zone | oui |  |
| `mode` | character varying(12) | non | 'autorisation'::character varying |

- *contrôle* : `CHECK ((dernier_id_evenement >= 0))`
- *contrôle* : `CHECK ((dernier_id_facture >= 0))`
- *contrôle* : `CHECK (((environnement)::text = ANY ((ARRAY['sandbox'::character varying, 'production'::character varying])::text[])))`
- *contrôle* : `CHECK ((((mode)::text = 'application'::text) OR (jeton_rafraichissement IS NOT NULL)))`
- *contrôle* : `CHECK (((mode)::text = ANY ((ARRAY['autorisation'::character varying, 'application'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (connecte_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `fe_etats_oauth`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `etat` | text | non |  |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `frappe_site` | character varying(200) | non |  |
| `verificateur` | text | non |  |
| `expire_le` | timestamp with time zone | non | (now() + '00:10:00'::interval) |
| `cree_le` | timestamp with time zone | non | now() |
| `empreinte_navigateur` | character(64) | oui |  |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (etat)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select ; `nodeos_backup` select

### `fe_factures`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `sens` | character varying(6) | non |  |
| `environnement` | character varying(12) | non |  |
| `id_plateforme` | bigint | oui |  |
| `numero` | character varying(140) | non |  |
| `tiers` | character varying(200) | oui |  |
| `total_ttc` | numeric(14,2) | oui |  |
| `devise` | character varying(3) | oui |  |
| `date_facture` | date | oui |  |
| `doctype` | character varying(40) | oui |  |
| `document` | character varying(140) | oui |  |
| `etat` | character varying(40) | non | 'api:uploaded'::character varying |
| `evenements` | jsonb | non | '[]'::jsonb |
| `contenu` | jsonb | oui |  |
| `erreur` | text | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((environnement)::text = ANY ((ARRAY['sandbox'::character varying, 'production'::character varying])::text[])))`
- *contrôle* : `CHECK (((sens)::text = ANY ((ARRAY['emise'::character varying, 'recue'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (tenant_id, environnement, id_plateforme)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `frappe_sync_queue`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `operation` | character varying(64) | non |  |
| `payload` | jsonb | non |  |
| `status` | character varying(32) | non | 'pending'::character varying |
| `attempts` | integer | non | 0 |
| `max_attempts` | integer | non | 8 |
| `next_attempt_at` | timestamp with time zone | non | now() |
| `last_error` | text | oui |  |
| `alerted_at` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((attempts >= 0))`
- *contrôle* : `CHECK ((max_attempts > 0))`
- *contrôle* : `CHECK (((operation)::text = ANY ((ARRAY['provision_site'::character varying, 'provision_tenant'::character varying, 'create_user'::character varying, 'update_app_roles'::character varying, 'deactivate_user'::character va`
- *contrôle* : `CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'done'::character varying, 'failed'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`
- *cloisonnement* `worker_cross_tenant` : `true`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select,update

### `growth_desinscriptions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `email` | character varying(320) | non |  |
| `le` | timestamp with time zone | non | now() |
| `sequence_id` | uuid | oui |  |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, email)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `growth_envois`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `sequence_id` | uuid | non |  |
| `inscrit_id` | uuid | non |  |
| `etape` | smallint | non |  |
| `email` | character varying(320) | non |  |
| `communication` | character varying(200) | oui |  |
| `envoye_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (inscrit_id) REFERENCES growth_inscrits(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (sequence_id) REFERENCES growth_sequences(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `growth_inscrits`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `sequence_id` | uuid | non |  |
| `email` | character varying(320) | non |  |
| `nom` | character varying(200) | non | ''::character varying |
| `entreprise` | character varying(200) | non | ''::character varying |
| `ref_doctype` | character varying(80) | oui |  |
| `ref_nom` | character varying(200) | oui |  |
| `donnees` | jsonb | non | '{}'::jsonb |
| `etape` | smallint | non | 0 |
| `statut` | text | non | 'en_cours'::text |
| `motif` | text | oui |  |
| `tentatives` | smallint | non | 0 |
| `prochaine_le` | timestamp with time zone | oui |  |
| `inscrit_le` | timestamp with time zone | non | now() |
| `dernier_envoi_le` | timestamp with time zone | oui |  |
| `journal` | jsonb | non | '[]'::jsonb |

- *contrôle* : `CHECK ((statut = ANY (ARRAY['en_cours'::text, 'termine'::text, 'repondu'::text, 'arrete'::text, 'desinscrit'::text, 'echec'::text])))`
- *clé étrangère* : `FOREIGN KEY (sequence_id) REFERENCES growth_sequences(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (sequence_id, email)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `growth_sequences`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `createur` | uuid | oui |  |
| `createur_nom` | character varying(200) | non | ''::character varying |
| `nom` | character varying(160) | non |  |
| `objectif` | text | non | ''::text |
| `audience` | jsonb | non |  |
| `etapes` | jsonb | non | '[]'::jsonb |
| `regles` | jsonb | non | '{}'::jsonb |
| `boite` | uuid | oui |  |
| `statut` | text | non | 'brouillon'::text |
| `motif_pause` | text | oui |  |
| `journal` | jsonb | non | '[]'::jsonb |
| `traitement_debute_le` | timestamp with time zone | oui |  |
| `derniere_passe_le` | timestamp with time zone | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((statut = ANY (ARRAY['brouillon'::text, 'active'::text, 'pause'::text, 'terminee'::text])))`
- *clé étrangère* : `FOREIGN KEY (createur) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `ia_conversations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `auteur` | uuid | non |  |
| `module` | character varying(32) | non |  |
| `titre` | character varying(200) | non | 'Nouvelle conversation'::character varying |
| `archivee` | boolean | non | false |
| `epingle` | boolean | non | false |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (auteur) REFERENCES users(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `ia_messages`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `conversation_id` | uuid | non |  |
| `rang` | integer | non |  |
| `role` | character varying(16) | non |  |
| `contenu` | text | non | ''::text |
| `meta` | jsonb | oui |  |
| `cree_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'assistant'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (conversation_id) REFERENCES ia_conversations(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (conversation_id, rang)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `ia_session_acces`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `session_id` | uuid | oui |  |
| `titre` | character varying(200) | oui |  |
| `user_id` | uuid | oui |  |
| `auteur` | character varying(200) | oui |  |
| `geste` | character varying(24) | non |  |
| `fait_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select ; `nodeos_backup` select

### `ia_sessions`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `titre` | character varying(200) | non |  |
| `type` | ia_session_type | non |  |
| `statut` | ia_session_statut | non | 'brouillon'::ia_session_statut |
| `audio_chemin` | character varying(300) | oui |  |
| `audio_mime` | character varying(80) | oui |  |
| `audio_octets` | bigint | oui |  |
| `duree_ms` | integer | oui |  |
| `langue` | character varying(12) | oui |  |
| `transcription` | text | oui |  |
| `segments` | jsonb | non | '[]'::jsonb |
| `locuteurs` | jsonb | non | '[]'::jsonb |
| `rapport` | jsonb | oui |  |
| `credits_debites` | integer | non | 0 |
| `erreur` | text | oui |  |
| `consentement_le` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |
| `traitement_debute_le` | timestamp with time zone | oui |  |
| `visibilite` | ia_session_visibilite | non |  |
| `sujet_user_id` | uuid | oui |  |

- *clé étrangère* : `FOREIGN KEY (sujet_user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` delete,insert,select,update

### `inscription_refus`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `jour` | date | non | CURRENT_DATE |
| `etape` | character varying(16) | non |  |
| `motif` | character varying(40) | non |  |
| `n` | integer | non | 0 |

- *contrôle* : `CHECK (((etape)::text = ANY ((ARRAY['adresse'::character varying, 'code'::character varying, 'espace'::character varying, 'fournisseur'::character varying])::text[])))`
- *contrôle* : `CHECK (((motif)::text ~ '^[a-z][a-z0-9_]{1,39}$'::text))`
- *contrôle* : `CHECK ((n >= 0))`
- *clé primaire* : `PRIMARY KEY (jour, etape, motif)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `instantanes_abonnement`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `jour` | date | non |  |
| `plan` | character varying(32) | non |  |
| `sieges` | integer | non |  |
| `mrr_cents` | integer | non |  |
| `avec_abonnement` | boolean | non | false |
| `past_due` | boolean | non | false |

- *contrôle* : `CHECK ((mrr_cents >= 0))`
- *contrôle* : `CHECK ((sieges >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, jour)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` insert,select,update ; `nodeos_backup` select

### `invitation_lookup`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `token` | text | non |  |
| `tenant_id` | uuid | non |  |

- *clé primaire* : `PRIMARY KEY (token)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select

### `invitations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `email` | character varying(255) | non |  |
| `role` | character varying(32) | non | 'employee'::character varying |
| `token` | text | non |  |
| `invited_by` | uuid | oui |  |
| `expires_at` | timestamp with time zone | non |  |
| `accepted_at` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((role)::text = ANY ((ARRAY['manager'::character varying, 'employee'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (token)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `llm_usage`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `feature` | character varying(64) | non |  |
| `provider` | character varying(32) | non | 'mistral'::character varying |
| `model` | character varying(128) | non |  |
| `prompt_tokens` | integer | non | 0 |
| `completion_tokens` | integer | non | 0 |
| `cost_micros` | bigint | non | 0 |
| `price_known` | boolean | non | true |
| `latency_ms` | integer | oui |  |
| `created_at` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((completion_tokens >= 0))`
- *contrôle* : `CHECK ((cost_micros >= 0))`
- *contrôle* : `CHECK (((latency_ms IS NULL) OR (latency_ms >= 0)))`
- *contrôle* : `CHECK ((prompt_tokens >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select ; `nodeos_backup` select ; `nodeos_worker` select

### `mail_boite_membres`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `boite_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `peut_envoyer` | boolean | non | false |
| `ajoute_le` | timestamp with time zone | non | now() |
| `signature` | jsonb | oui |  |

- *clé étrangère* : `FOREIGN KEY (boite_id) REFERENCES mail_boites(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (boite_id, user_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `mail_boites`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `adresse` | character varying(255) | non |  |
| `libelle` | character varying(120) | non |  |
| `portee` | mail_portee | non |  |
| `proprietaire` | uuid | oui |  |
| `entrant` | boolean | non | true |
| `sortant` | boolean | non | true |
| `creer_prospect` | boolean | non | false |
| `compte_frappe` | character varying(140) | oui |  |
| `etat` | character varying(24) | non | 'a_verifier'::character varying |
| `etat_detail` | text | oui |  |
| `etat_le` | timestamp with time zone | oui |  |
| `cree_par` | uuid | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |
| `adressage_direct` | boolean | non | false |
| `suivi_ouverture` | boolean | non | false |
| `signature` | jsonb | oui |  |
| `signature_active` | boolean | non | false |
| `signature_titulaire` | jsonb | oui |  |
| `transport` | character varying(16) | non | 'frappe'::character varying |

- *contrôle* : `CHECK (((compte_frappe IS NULL) OR (length((compte_frappe)::text) > 0)))`
- *contrôle* : `CHECK ((((transport)::text <> 'microsoft'::text) OR ((portee = 'personnelle'::mail_portee) AND (proprietaire IS NOT NULL))))`
- *contrôle* : `CHECK ((((portee = 'personnelle'::mail_portee) AND (proprietaire IS NOT NULL)) OR ((portee = 'partagee'::mail_portee) AND (proprietaire IS NULL))))`
- *contrôle* : `CHECK (((transport)::text = ANY ((ARRAY['frappe'::character varying, 'microsoft'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (cree_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (proprietaire) REFERENCES users(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (id, tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `mail_regles_tri`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `compte_frappe` | character varying(140) | non |  |
| `expediteur` | character varying(320) | non |  |
| `categorie` | character varying(16) | non |  |
| `cree_par` | uuid | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((categorie)::text = ANY ((ARRAY['principal'::character varying, 'notifications'::character varying, 'promotions'::character varying, 'reseaux'::character varying])::text[])))`
- *contrôle* : `CHECK (((expediteur)::text = lower((expediteur)::text)))`
- *clé étrangère* : `FOREIGN KEY (cree_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, compte_frappe, expediteur)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `mail_releves_microsoft`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `boite_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `demande_le` | timestamp with time zone | non | now() |
| `depuis` | timestamp with time zone | non |  |
| `curseur` | timestamp with time zone | non |  |
| `copies` | integer | non | 0 |
| `rattrapage_le` | timestamp with time zone | oui |  |
| `arret_motif` | character varying(300) | oui |  |
| `derniere_passe_le` | timestamp with time zone | oui |  |
| `dernier_succes_le` | timestamp with time zone | oui |  |
| `dernier_detail` | character varying(300) | oui |  |
| `echecs_de_suite` | integer | non | 0 |
| `passe_debutee_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK ((copies >= 0))`
- *contrôle* : `CHECK ((echecs_de_suite >= 0))`
- *clé étrangère* : `FOREIGN KEY (boite_id) REFERENCES mail_boites(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (boite_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `mail_suivis`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `message_id` | character varying(140) | non |  |
| `cree_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, user_id, message_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `mail_vus`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `boite_id` | uuid | non |  |
| `vu_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (boite_id, tenant_id) REFERENCES mail_boites(id, tenant_id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (user_id, boite_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` insert,select,update ; `nodeos_backup` select

### `marches_fiches`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `annonce` | character varying(12) | non |  |
| `titre` | character varying(120) | non | ''::character varying |
| `en_clair` | character varying(340) | non | ''::character varying |
| `pour_qui` | character varying(170) | non | ''::character varying |
| `faits` | jsonb | non | '{}'::jsonb |
| `echeance` | date | oui |  |
| `version` | smallint | non |  |
| `essais` | smallint | non | 1 |
| `ecrite_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((annonce)::text ~ '^[0-9]{2}-[0-9]{1,7}$'::text))`
- *contrôle* : `CHECK (((essais >= 1) AND (essais <= 9)))`
- *contrôle* : `CHECK (((jsonb_typeof(faits) = 'object'::text) AND (pg_column_size(faits) <= 2000)))`
- *contrôle* : `CHECK (((((((titre)::text \|\| ' '::text) \|\| (en_clair)::text) \|\| ' '::text) \|\| (pour_qui)::text) !~ '@\|__PII_'::text))`
- *contrôle* : `CHECK ((version > 0))`
- *clé primaire* : `PRIMARY KEY (annonce)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `marches_metiers`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `phrase` | character varying(400) | non |  |
| `modifie_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((btrim((phrase)::text) <> ''::text))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `marches_pertinences`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `annonce` | character varying(12) | non |  |
| `avis` | character varying(9) | non |  |
| `raison` | character varying(170) | non | ''::character varying |
| `empreinte` | character varying(8) | non |  |
| `essais` | smallint | non | 1 |
| `juge_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((annonce)::text ~ '^[0-9]{2}-[0-9]{1,7}$'::text))`
- *contrôle* : `CHECK (((avis)::text = ANY ((ARRAY['oui'::character varying, 'peut-etre'::character varying, 'non'::character varying, 'aucun'::character varying])::text[])))`
- *contrôle* : `CHECK (((empreinte)::text ~ '^[0-9a-f]{8}$'::text))`
- *contrôle* : `CHECK (((essais >= 1) AND (essais <= 9)))`
- *contrôle* : `CHECK (((raison)::text !~ '@\|__PII_'::text))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, annonce)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `marches_profils`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `descripteurs` | integer[] | non | '{}'::integer[] |
| `departements` | text[] | non | '{}'::text[] |
| `types` | text[] | non | '{}'::text[] |
| `siege` | character varying(4) | oui |  |
| `modifie_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((siege IS NULL) OR ((siege)::text ~ '^[0-9]{1,3}[AB]?$'::text)))`
- *contrôle* : `CHECK (((cardinality(descripteurs) <= 40) AND (cardinality(departements) <= 120) AND (cardinality(types) <= 3)))`
- *contrôle* : `CHECK ((types <@ ARRAY['TRAVAUX'::text, 'SERVICES'::text, 'FOURNITURES'::text]))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `marches_suivis`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `annonce` | character varying(12) | non |  |
| `etat` | character varying(8) | non |  |
| `affaire` | character varying(140) | oui |  |
| `limite` | timestamp with time zone | oui |  |
| `le` | timestamp with time zone | non | now() |
| `suites` | text[] | non | '{}'::text[] |
| `bouge_le` | timestamp with time zone | oui |  |
| `motif` | character varying(12) | oui |  |

- *contrôle* : `CHECK (((affaire IS NULL) OR ((etat)::text = 'suivie'::text)))`
- *contrôle* : `CHECK (((annonce)::text ~ '^[0-9]{2}-[0-9]{1,7}$'::text))`
- *contrôle* : `CHECK (((motif IS NULL) = (bouge_le IS NULL)))`
- *contrôle* : `CHECK (((etat)::text = ANY ((ARRAY['suivie'::character varying, 'ecartee'::character varying])::text[])))`
- *contrôle* : `CHECK (((motif IS NULL) OR ((motif)::text = ANY ((ARRAY['rectifie'::character varying, 'annule'::character varying, 'resultat'::character varying, 'relance'::character varying])::text[]))))`
- *contrôle* : `CHECK ((cardinality(suites) <= 60))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, annonce)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `marches_vus`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `vues` | text[] | non | '{}'::text[] |
| `vu_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((cardinality(vues) <= 600))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (user_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` insert,select,update ; `nodeos_backup` select

### `marketseek_etudes`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | oui |  |
| `auteur_nom` | character varying(200) | non | ''::character varying |
| `sujet` | character varying(200) | non |  |
| `perimetre` | character varying(200) | non | ''::character varying |
| `objectif` | text | non | ''::text |
| `statut` | text | non | 'en_cours'::text |
| `etape` | smallint | non | 0 |
| `etapes_total` | smallint | non | 0 |
| `tentatives` | smallint | non | 0 |
| `plan` | jsonb | oui |  |
| `interne` | jsonb | oui |  |
| `sources` | jsonb | non | '[]'::jsonb |
| `sections` | jsonb | non | '[]'::jsonb |
| `synthese` | jsonb | oui |  |
| `erreur` | text | oui |  |
| `credits_debites` | integer | non | 0 |
| `credit_ref` | character varying(120) | oui |  |
| `traitement_debute_le` | timestamp with time zone | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `terminee_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK ((statut = ANY (ARRAY['en_cours'::text, 'terminee'::text, 'echec'::text])))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `newsletter_abonnes`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `email` | character varying(255) | non |  |
| `jeton` | character varying(64) | non |  |
| `consentement_le` | timestamp with time zone | non | now() |
| `source` | character varying(40) | non |  |
| `consentement_ip` | inet | oui |  |
| `desinscrit_le` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |

- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (jeton)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `newsletter_envois`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `campagne` | character varying(80) | non |  |
| `abonne_id` | uuid | non |  |
| `envoye_le` | timestamp with time zone | non | now() |
| `echec` | text | oui |  |

- *clé étrangère* : `FOREIGN KEY (abonne_id) REFERENCES newsletter_abonnes(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (campagne, abonne_id)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select ; `nodeos_backup` select

### `onboarding_brouillons`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `jeton` | text | non |  |
| `fiches` | jsonb | non | '[]'::jsonb |
| `tenant_id` | uuid | oui |  |
| `importe_le` | timestamp with time zone | oui |  |
| `echanges` | integer | non | 0 |
| `expire_le` | timestamp with time zone | non | (now() + '24:00:00'::interval) |
| `created_at` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (jeton)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` delete,select,update

### `onboarding_lookup`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `token` | text | non |  |
| `tenant_id` | uuid | non |  |
| `expires_at` | timestamp with time zone | non |  |

- *clé primaire* : `PRIMARY KEY (token)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select

### `parcours_inscription`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `jeton` | text | non |  |
| `etape_max` | smallint | non | 0 |
| `plan_choisi` | character varying(32) | oui |  |
| `abouti` | boolean | non | false |
| `via` | character varying(16) | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |
| `adresse_envoyee` | boolean | non | false |
| `fournisseur_tente` | character varying(16) | oui |  |
| `source` | character varying(40) | oui |  |

- *contrôle* : `CHECK (((fournisseur_tente)::text = ANY ((ARRAY['google'::character varying, 'microsoft'::character varying])::text[])))`
- *contrôle* : `CHECK (((source)::text ~ '^[a-z0-9][a-z0-9.:-]{0,39}$'::text))`
- *clé primaire* : `PRIMARY KEY (jeton)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `password_resets`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `token_hash` | character(64) | non |  |
| `user_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `expire_le` | timestamp with time zone | non | (now() + '01:00:00'::interval) |
| `created_at` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (token_hash)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select ; `nodeos_backup` select

### `past_due_lookup`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `stripe_subscription_id` | text | oui |  |
| `past_due_since` | timestamp with time zone | non |  |

- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select ; `nodeos_worker` select

### `planning_creneaux`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `salarie` | text | non |  |
| `salarie_nom` | text | non | ''::text |
| `jour` | date | non |  |
| `debut` | time without time zone | non |  |
| `fin` | time without time zone | non |  |
| `pause_minutes` | smallint | non | 0 |
| `genre` | text | non | 'chantier'::text |
| `titre` | text | non | ''::text |
| `lieu` | text | non | ''::text |
| `note` | text | non | ''::text |
| `lien_type` | text | oui |  |
| `lien_ref` | text | oui |  |
| `lien_libelle` | text | non | ''::text |
| `serie` | uuid | oui |  |
| `cree_par` | uuid | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `modifie_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((genre = ANY (ARRAY['chantier'::text, 'atelier'::text, 'bureau'::text, 'deplacement'::text, 'formation'::text, 'astreinte'::text, 'autre'::text])))`
- *contrôle* : `CHECK ((fin > debut))`
- *contrôle* : `CHECK (((lien_type IS NULL) = (lien_ref IS NULL)))`
- *contrôle* : `CHECK ((char_length(lien_libelle) <= 200))`
- *contrôle* : `CHECK (((lien_ref IS NULL) OR ((char_length(lien_ref) >= 1) AND (char_length(lien_ref) <= 140))))`
- *contrôle* : `CHECK (((lien_type IS NULL) OR (lien_type = ANY (ARRAY['affaire'::text, 'projet'::text, 'ordre'::text]))))`
- *contrôle* : `CHECK ((char_length(lieu) <= 200))`
- *contrôle* : `CHECK ((char_length(note) <= 600))`
- *contrôle* : `CHECK (((pause_minutes >= 0) AND (pause_minutes <= 240)))`
- *contrôle* : `CHECK (((char_length(salarie) >= 1) AND (char_length(salarie) <= 140)))`
- *contrôle* : `CHECK ((char_length(salarie_nom) <= 140))`
- *contrôle* : `CHECK ((char_length(titre) <= 200))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `pointage_bornes`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `nom` | character varying(120) | non |  |
| `jeton_sceau` | character varying(64) | non |  |
| `installee_par` | uuid | non |  |
| `active` | boolean | non | true |
| `echecs` | integer | non | 0 |
| `bloquee_jusqua` | timestamp with time zone | oui |  |
| `derniere_activite` | timestamp with time zone | oui |  |
| `cree_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (installee_par) REFERENCES users(id) ON DELETE RESTRICT`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (jeton_sceau)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `pointage_codes`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `employe` | character varying(140) | non |  |
| `employe_nom` | character varying(200) | non |  |
| `code_sceau` | character varying(64) | non |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `longueur` | smallint | non | 6 |

- *contrôle* : `CHECK (((longueur >= 2) AND (longueur <= 6)))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, employe)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `pointage_declarations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `numero` | character varying(40) | non |  |
| `affaire_type` | text | non |  |
| `affaire` | character varying(140) | non |  |
| `affaire_libelle` | character varying(300) | non |  |
| `employe` | character varying(140) | non |  |
| `employe_nom` | character varying(200) | non |  |
| `debut` | timestamp with time zone | non |  |
| `fin` | timestamp with time zone | non |  |
| `pieces_bonnes` | integer | non | 0 |
| `pieces_rebutees` | integer | non | 0 |
| `borne` | character varying(120) | non |  |
| `cree_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((fin >= debut))`
- *contrôle* : `CHECK ((affaire_type = ANY (ARRAY['projet'::text, 'tache'::text, 'fiche'::text])))`
- *contrôle* : `CHECK (((pieces_bonnes >= 0) AND (pieces_bonnes <= 1000000)))`
- *contrôle* : `CHECK (((pieces_rebutees >= 0) AND (pieces_rebutees <= 1000000)))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `pointage_reglages`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `longueur_code` | smallint | non | 6 |
| `production_active` | boolean | non | false |
| `maj_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((longueur_code >= 2) AND (longueur_code <= 6)))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `pointage_temps_masque`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `affaire_type` | text | non |  |
| `affaire` | character varying(140) | non |  |
| `affaire_libelle` | character varying(300) | non |  |
| `debut` | timestamp with time zone | non | now() |
| `fin` | timestamp with time zone | oui |  |
| `ouvert_par` | character varying(140) | non |  |
| `ouvert_par_nom` | character varying(200) | non |  |
| `ferme_par` | character varying(140) | oui |  |
| `ferme_par_nom` | character varying(200) | oui |  |
| `borne` | character varying(120) | non |  |

- *contrôle* : `CHECK ((affaire_type = ANY (ARRAY['projet'::text, 'tache'::text, 'fiche'::text])))`
- *contrôle* : `CHECK (((fin IS NULL) OR (fin >= debut)))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `positions_adresses`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `empreinte` | text | non |  |
| `precision` | character varying(12) | non |  |
| `latitude` | double precision | oui |  |
| `longitude` | double precision | oui |  |
| `calculee_le` | timestamp with time zone | non | now() |
| `demandee_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((((latitude >= ('-90'::integer)::double precision) AND (latitude <= (90)::double precision)) AND ((longitude >= ('-180'::integer)::double precision) AND (longitude <= (180)::double precision))))`
- *contrôle* : `CHECK ((empreinte ~ '^[0-9a-f]{64}$'::text))`
- *contrôle* : `CHECK ((((latitude IS NULL) = (longitude IS NULL)) AND ((("precision")::text = 'introuvable'::text) = (latitude IS NULL))))`
- *contrôle* : `CHECK ((("precision")::text = ANY ((ARRAY['adresse'::character varying, 'commune'::character varying, 'introuvable'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, empreinte)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` insert,select,update ; `nodeos_backup` select

### `rangement_fichiers`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `nature` | character varying(16) | non |  |
| `document` | character varying(140) | non |  |
| `chemin` | character varying(80) | non |  |
| `nom` | character varying(260) | non |  |
| `cle` | character varying(40) | non |  |
| `fichier` | text | oui |  |
| `essais` | integer | non | 0 |
| `erreur` | character varying(40) | oui |  |
| `range_le` | timestamp with time zone | oui |  |
| `essaye_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK ((essais >= 0))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES rangements(tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, nature, document)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `rangements`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `compte_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `actif` | boolean | non | true |
| `natures` | text[] | non | ARRAY['factures'::text, 'devis'::text] |
| `depuis` | character varying(26) | non |  |
| `curseurs` | jsonb | non | '{}'::jsonb |
| `racine` | text | oui |  |
| `lien` | text | oui |  |
| `dossiers` | jsonb | non | '{}'::jsonb |
| `arret_motif` | character varying(300) | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `derniere_passe_le` | timestamp with time zone | oui |  |
| `dernier_succes_le` | timestamp with time zone | oui |  |
| `dernier_detail` | character varying(300) | oui |  |
| `echecs_de_suite` | integer | non | 0 |
| `passe_debutee_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK ((echecs_de_suite >= 0))`
- *clé étrangère* : `FOREIGN KEY (compte_id) REFERENCES comptes_relies(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `rate_limits`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `bucket` | text | non |  |
| `window_start` | timestamp with time zone | non |  |
| `hits` | integer | non | 1 |

- *contrôle* : `CHECK ((hits >= 0))`
- *clé primaire* : `PRIMARY KEY (bucket, window_start)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `rendez_vous`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `titre` | text | non |  |
| `jour` | date | non |  |
| `dernier_jour` | date | oui |  |
| `debut` | time without time zone | oui |  |
| `fin` | time without time zone | oui |  |
| `lieu` | text | non | ''::text |
| `visio` | text | oui |  |
| `note` | text | non | ''::text |
| `origine` | text | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `modifie_le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((fin IS NULL) OR (fin > debut)))`
- *contrôle* : `CHECK (((debut IS NOT NULL) OR (fin IS NULL)))`
- *contrôle* : `CHECK (((dernier_jour IS NULL) OR ((dernier_jour > jour) AND (dernier_jour <= (jour + 14)) AND (debut IS NULL))))`
- *contrôle* : `CHECK ((char_length(lieu) <= 200))`
- *contrôle* : `CHECK ((char_length(note) <= 600))`
- *contrôle* : `CHECK (((origine IS NULL) OR (char_length(origine) <= 140)))`
- *contrôle* : `CHECK (((char_length(titre) >= 1) AND (char_length(titre) <= 200)))`
- *contrôle* : `CHECK (((visio IS NULL) OR ((visio ~~ 'https://%'::text) AND (char_length(visio) <= 1500))))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `rendezvous_lectures`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `compte_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `demande_le` | timestamp with time zone | non | now() |
| `lu_le` | timestamp with time zone | oui |  |
| `nombre` | integer | oui |  |
| `refus` | character varying(24) | oui |  |
| `refus_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK (((nombre IS NULL) OR (nombre >= 0)))`
- *clé étrangère* : `FOREIGN KEY (compte_id) REFERENCES comptes_relies(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (compte_id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `schema_migrations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `version` | text | non |  |
| `name` | text | non |  |
| `applied_at` | timestamp with time zone | non | now() |

- *clé primaire* : `PRIMARY KEY (version)`

- *droits* : `nodeos_admin` select ; `nodeos_backup` select

### `site_lookup`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `frappe_site` | text | non |  |
| `tenant_id` | uuid | non |  |

- *clé primaire* : `PRIMARY KEY (frappe_site)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select

### `sso_tickets`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `ticket` | text | non |  |
| `tenant_id` | uuid | non |  |
| `frappe_site` | character varying(200) | non |  |
| `sid` | text | non |  |
| `email` | character varying(320) | non |  |
| `expire_le` | timestamp with time zone | non | (now() + '00:01:00'::interval) |
| `created_at` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (ticket)`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select ; `nodeos_backup` select

### `stripe_customer_lookup`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `stripe_customer_id` | text | non |  |
| `tenant_id` | uuid | non |  |

- *clé primaire* : `PRIMARY KEY (stripe_customer_id)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select

### `stripe_events`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `event_id` | text | non |  |
| `type` | character varying(128) | non |  |
| `tenant_id` | uuid | oui |  |
| `processed_at` | timestamp with time zone | non | now() |
| `status` | character varying(32) | non | 'done'::character varying |
| `attempts` | integer | non | 1 |
| `last_error` | text | oui |  |

- *contrôle* : `CHECK ((attempts >= 0))`
- *contrôle* : `CHECK (((status)::text = ANY ((ARRAY['processing'::character varying, 'done'::character varying])::text[])))`
- *clé primaire* : `PRIMARY KEY (event_id)`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `support_messages`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `ticket_id` | uuid | non |  |
| `de_lexploitant` | boolean | non | false |
| `auteur_nom` | character varying(200) | non |  |
| `corps` | text | non |  |
| `cree_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `support_tickets`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `auteur` | uuid | oui |  |
| `auteur_nom` | character varying(200) | non |  |
| `auteur_email` | character varying(320) | non |  |
| `sujet` | character varying(200) | non |  |
| `categorie` | text | non | 'question'::text |
| `statut` | text | non | 'ouvert'::text |
| `ecran` | character varying(200) | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `maj_le` | timestamp with time zone | non | now() |
| `lu_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK ((categorie = ANY (ARRAY['probleme'::text, 'question'::text, 'suggestion'::text, 'facturation'::text])))`
- *contrôle* : `CHECK ((statut = ANY (ARRAY['ouvert'::text, 'en_cours'::text, 'resolu'::text, 'clos'::text, 'archive'::text])))`
- *clé étrangère* : `FOREIGN KEY (auteur) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `tenant_modules`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `app_key` | character varying(64) | non |  |
| `selected_at` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, app_key)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `tenants`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `name` | character varying(255) | non |  |
| `plan` | character varying(32) | non | 'en_attente'::character varying |
| `credits_pool_balance` | integer | non | 200 |
| `credits_included` | integer | non | 200 |
| `max_seats` | integer | non | 2 |
| `stripe_customer_id` | text | oui |  |
| `stripe_subscription_id` | text | oui |  |
| `current_period_end` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |
| `industry` | character varying(128) | oui |  |
| `declared_team_size` | integer | oui |  |
| `frappe_company` | character varying(255) | oui |  |
| `company_abbr` | character varying(16) | oui |  |
| `country` | character varying(64) | non | 'France'::character varying |
| `currency` | character varying(8) | non | 'EUR'::character varying |
| `onboarding_token` | text | oui |  |
| `onboarding_token_expires_at` | timestamp with time zone | oui |  |
| `onboarding_completed_at` | timestamp with time zone | oui |  |
| `requested_plan` | character varying(32) | oui |  |
| `frappe_site` | character varying(253) | oui |  |
| `frappe_api_key` | character varying(128) | oui |  |
| `frappe_api_secret_encrypted` | text | oui |  |
| `frappe_site_created_at` | timestamp with time zone | oui |  |
| `ai_conversations_shared` | boolean | non | true |
| `past_due_since` | timestamp with time zone | oui |  |
| `sessions_visibilite_reunion` | ia_session_visibilite | non | 'entreprise'::ia_session_visibilite |
| `sessions_visibilite_entretien` | ia_session_visibilite | non | 'privee'::ia_session_visibilite |
| `sessions_visibilite_audit` | ia_session_visibilite | non | 'entreprise'::ia_session_visibilite |
| `sessions_visibilite_imposee` | boolean | non | false |
| `billing_interval` | text | non | 'month'::text |
| `credits_renewed_at` | timestamp with time zone | oui |  |
| `credits_achetes` | integer | non | 0 |
| `gratuit_garanti` | boolean | non | false |

- *contrôle* : `CHECK ((billing_interval = ANY (ARRAY['month'::text, 'year'::text])))`
- *contrôle* : `CHECK ((credits_achetes >= 0))`
- *contrôle* : `CHECK ((credits_included >= 0))`
- *contrôle* : `CHECK ((credits_pool_balance >= 0))`
- *contrôle* : `CHECK ((declared_team_size > 0))`
- *contrôle* : `CHECK (((frappe_site IS NULL) OR ((frappe_site)::text ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'::text)))`
- *contrôle* : `CHECK ((max_seats > 0))`
- *contrôle* : `CHECK (((plan)::text = ANY ((ARRAY['en_attente'::character varying, 'freemium'::character varying, 'essentiel'::character varying, 'starter'::character varying, 'pro_business'::character varying, 'enterprise'::character `
- *contrôle* : `CHECK (((requested_plan)::text = ANY ((ARRAY['freemium'::character varying, 'essentiel'::character varying, 'starter'::character varying, 'pro_business'::character varying, 'enterprise'::character varying])::text[])))`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (stripe_customer_id)`

- *cloisonnement* `tenant_isolation` : `(id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select

### `user_app_roles`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `user_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `app_key` | character varying(64) | non |  |
| `frappe_role` | character varying(64) | non |  |
| `updated_by` | uuid | oui |  |
| `updated_at` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (user_id, app_key)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `user_directory`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `email` | character varying(255) | non |  |
| `user_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |

- *clé primaire* : `PRIMARY KEY (email)`

- *droits* : `nodeos_admin` select ; `nodeos_app` select ; `nodeos_backup` select

### `user_page_access`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `base` | character varying(16) | non |  |
| `slug` | character varying(64) | non |  |
| `refuse_par` | uuid | oui |  |
| `refuse_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (refuse_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (user_id, base, slug)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` delete,insert,select,update

### `users`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `email` | character varying(255) | non |  |
| `full_name` | character varying(255) | non |  |
| `role` | character varying(32) | non |  |
| `frappe_synced` | boolean | non | false |
| `frappe_synced_at` | timestamp with time zone | oui |  |
| `deactivated_at` | timestamp with time zone | oui |  |
| `created_at` | timestamp with time zone | non | now() |
| `updated_at` | timestamp with time zone | non | now() |
| `avatar` | bytea | oui |  |
| `avatar_type` | character varying(32) | oui |  |
| `avatar_modifie_le` | timestamp with time zone | oui |  |

- *contrôle* : `CHECK (((role)::text = ANY ((ARRAY['manager'::character varying, 'employee'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` delete,insert,select,update ; `nodeos_backup` select ; `nodeos_worker` select,update

### `ventes_recharges`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `pack` | character varying(32) | non |  |
| `credits` | integer | non |  |
| `montant_ht_cents` | integer | non |  |
| `montant_ttc_cents` | integer | non |  |
| `devise` | character varying(3) | non |  |
| `origine` | character varying(10) | non |  |
| `ref` | text | non |  |
| `le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK ((credits > 0))`
- *contrôle* : `CHECK (((devise)::text ~ '^[a-z]{3}$'::text))`
- *contrôle* : `CHECK ((montant_ht_cents >= 0))`
- *contrôle* : `CHECK (((origine)::text = ANY ((ARRAY['stripe'::character varying, 'catalogue'::character varying])::text[])))`
- *contrôle* : `CHECK (((pack)::text ~ '^[a-z][a-z0-9_]{1,31}$'::text))`
- *contrôle* : `CHECK ((ref <> ''::text))`
- *contrôle* : `CHECK ((montant_ttc_cents >= montant_ht_cents))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (tenant_id, ref)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select ; `nodeos_backup` select

### `visites_guidees`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `user_id` | uuid | non |  |
| `visite` | character varying(40) | non |  |
| `etat` | character varying(8) | non |  |
| `le` | timestamp with time zone | non | now() |

- *contrôle* : `CHECK (((etat)::text = ANY ((ARRAY['faite'::character varying, 'passee'::character varying])::text[])))`
- *contrôle* : `CHECK (((visite)::text ~ '^[a-z][a-z0-9-]{1,39}$'::text))`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (user_id, visite)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `vues_ecrans`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `tenant_id` | uuid | non |  |
| `jour` | date | non | CURRENT_DATE |
| `application` | character varying(32) | non |  |
| `ecran` | character varying(64) | non |  |
| `vues` | integer | non | 0 |

- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (tenant_id, jour, application, ecran)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_admin` select ; `nodeos_app` insert,select,update ; `nodeos_backup` select

### `whatsapp_destinataires`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `canal_id` | uuid | non |  |
| `tenant_id` | uuid | non |  |
| `empreinte` | character varying(64) | non |  |
| `cree_le` | timestamp with time zone | non | now() |

- *clé étrangère* : `FOREIGN KEY (canal_id, tenant_id) REFERENCES connecteurs_canaux(id, tenant_id) ON DELETE CASCADE`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (canal_id, empreinte)`
- *unicité* : `UNIQUE (tenant_id, empreinte)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `whatsapp_invitations`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | uuid | non | gen_random_uuid() |
| `tenant_id` | uuid | non |  |
| `code_empreinte` | character varying(64) | non |  |
| `libelle` | character varying(80) | non |  |
| `evenements` | text[] | non |  |
| `cree_par` | uuid | oui |  |
| `cree_le` | timestamp with time zone | non | now() |
| `expire_le` | timestamp with time zone | non |  |
| `acceptee_le` | timestamp with time zone | oui |  |
| `canal_id` | uuid | oui |  |
| `detail` | character varying(300) | oui |  |

- *contrôle* : `CHECK (((expire_le > cree_le) AND (expire_le <= (cree_le + '01:00:00'::interval))))`
- *contrôle* : `CHECK ((cardinality(evenements) > 0))`
- *clé étrangère* : `FOREIGN KEY (canal_id) REFERENCES connecteurs_canaux(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (cree_par) REFERENCES users(id) ON DELETE SET NULL`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (code_empreinte)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

### `whatsapp_messages`

| Colonne | Type | Vide admis | Défaut |
|---|---|---|---|
| `id` | bigint | non |  |
| `tenant_id` | uuid | non |  |
| `canal_id` | uuid | oui |  |
| `wamid` | character varying(200) | non |  |
| `nature` | character varying(12) | non |  |
| `envoye_le` | timestamp with time zone | non | now() |
| `etat` | character varying(12) | non | 'accepte'::character varying |
| `etat_le` | timestamp with time zone | oui |  |
| `erreur` | character varying(300) | oui |  |
| `categorie` | character varying(24) | oui |  |
| `facturable` | boolean | oui |  |

- *contrôle* : `CHECK (((etat)::text = ANY ((ARRAY['accepte'::character varying, 'envoye'::character varying, 'remis'::character varying, 'echec'::character varying])::text[])))`
- *contrôle* : `CHECK (((nature)::text = ANY ((ARRAY['evenement'::character varying, 'essai'::character varying, 'reponse'::character varying])::text[])))`
- *clé étrangère* : `FOREIGN KEY (canal_id, tenant_id) REFERENCES connecteurs_canaux(id, tenant_id) ON DELETE SET NULL (canal_id)`
- *clé étrangère* : `FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE`
- *clé primaire* : `PRIMARY KEY (id)`
- *unicité* : `UNIQUE (wamid)`

- *cloisonnement* `tenant_isolation` : `(tenant_id = app_current_tenant())`

- *droits* : `nodeos_app` delete,insert,select,update ; `nodeos_backup` select

