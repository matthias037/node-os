#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# NØDE OS — essai des connecteurs contre une VRAIE base PostgreSQL, jetable.
#
#   cd "chemin/vers/node-os" && ./ops/essai-connecteurs.sh
#
# ── Ce qu'il fait ───────────────────────────────────────────────────────────
#
#   1-2. monte une base PostgreSQL jetable, avec les rôles du serveur et TOUTES
#      les migrations (`ops/lib/base-jetable.sh`) ;
#   3. lance `launcher/scripts/essai-connecteurs.mts`, qui exerce le vrai code
#      des connecteurs et de l'agenda contre cette base — cloisonnement entre
#      entreprises compris — puis `essai-microsoft365.mts` : les comptes
#      reliés, leurs jetons, et le miroir d'agenda Outlook — puis
#      `essai-courrier-microsoft.mts` : la boîte d'envoi Microsoft 365 — puis
#      `essai-contacts.mts` : le carnet de contacts en attente de relecture —
#      puis `essai-rangement.mts` : le rangement des documents — puis
#      `essai-rendezvous.mts` : la lecture des rendez-vous — puis
#      `essai-reception.mts` : la réception des messages Microsoft 365 — puis
#      `essai-dropbox.mts` : le rangement chez Dropbox, et le compte qui ne
#      sert qu'à cela — puis `essai-whatsapp.mts` : l'inscription d'un
#      téléphone, le « STOP », le plafond du mois et les états de remise —
#      puis `essai-dossiers.mts` : les dossiers ouverts à l'assistant, à
#      chacun les siens, l'enclos et ce qui les referme — puis
#      `essai-inscription.mts` : la preuve d'adresse à l'inscription (code ou
#      fournisseur, à usage unique, périmée au bout d'une heure) — puis
#      `essai-mesure.mts` : ce que l'inscription compte (tentatives, refus,
#      provenances) et l'entonnoir relu pour des visites connues d'avance ;
#      `essai-visites.mts` : ce que chacun a déjà suivi des visites guidées ;
#      `essai-recharges.mts` : les recharges de crédits vendues, et la reprise
#      des achats d'avant écrite dans la migration 073 ;
#      `essai-positions.mts` : la carte du CRM — le point de chaque adresse,
#      gardé sous forme d'empreinte (le service de l'IGN y est remplacé) ;
#      `essai-marches.mts` : les marchés publics du CRM — le réglage du tri et
#      ce que chaque équipe a suivi ou écarté, sans aucune annonce gardée — et
#      l'assistant : la fiche d'un avis (la même pour tous), l'avis « votre
#      métier ? » (à chacun les siens), et la passe entière avec le vrai dépôt ;
#      `essai-metier.mts` : le métier de l'entreprise — ce que son ERP affiche,
#      et ce que la liste des écrans non proposés rend à chacun ;
#      `essai-paiements.mts` : la vraie route du webhook Stripe, à qui l'on
#      remet des événements signés — ce qu'elle livre, ce qu'elle clôt, et ce
#      qu'elle ne refait pas quand Stripe renvoie ;
#      `essai-roles.mts` : le rôle d'atelier au catalogue (migration 078), et
#      ce qu'une invitation acceptée ou un changement de forfait met en file
#      pour Frappe — les rôles choisis AVEC ceux qu'ils impliquent ;
#      `essai-enregistres.mts` : les rendez-vous enregistrés depuis NØDE Mail
#      (migration 081) — à chacun les siens, une seule ligne par carte, la
#      source qui entre dans un agenda déjà réglé, la purge ;
#   4. arrête la base et efface le dossier, que l'essai réussisse ou non.
#
# ── Pourquoi il existe ──────────────────────────────────────────────────────
#
# Les tests ordinaires (`npm test`) ne parlent pas à PostgreSQL : ils ne voient
# ni une faute de SQL, ni un droit manquant, ni une politique de cloisonnement
# trop large. Ces défauts-là ne se montreraient qu'en production, sur la
# première entreprise qui relie un salon.
#
# ⚠️  RIEN ne touche au serveur ni à une base existante : la base est créée
#     ici, pour l'occasion, et détruite à la fin. Aucun secret n'est requis.
#
# Il faut les programmes de PostgreSQL sur la machine (`brew install
# postgresql@16`). Sans eux, le script le dit et s'arrête.
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

RACINE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# La base jetable, ses rôles et ses migrations : `ops/lib/base-jetable.sh`.
# shellcheck source=lib/base-jetable.sh
. "$RACINE/ops/lib/base-jetable.sh"

echo "═══ Essai des connecteurs contre une base jetable ═══"
monter_base_jetable connecteurs

cd "$RACINE/launcher"

# Tous les essais partagent la base, les rôles et la clé d'essai.
#
# `ESSAIS=rangement ./ops/essai-connecteurs.sh` ne lance que ceux dont le nom
# contient ce mot : c'est ce qui rend supportable de rejouer un essai vingt fois
# de suite, un défaut volontaire à la fois.
essai() {
  if [ -n "${ESSAIS:-}" ]; then
    case "$1" in
      *"$ESSAIS"*) ;;
      *) echo "   (passé : ESSAIS=$ESSAIS)"; return 0 ;;
    esac
  fi
  DATABASE_URL="postgres://nodeos_app:$MDP@127.0.0.1:$PORT/nodeos" \
    DATABASE_URL_WORKER="postgres://nodeos_worker:$MDP@127.0.0.1:$PORT/nodeos" \
    DATABASE_URL_ADMIN="postgres://nodeos_admin:$MDP@127.0.0.1:$PORT/nodeos" \
    ESSAI_DATABASE_URL_SUPER="postgres://nodeos_bootstrap@127.0.0.1:$PORT/nodeos" \
    ESSAI_DATABASE_URL_OWNER="postgres://nodeos_owner:$MDP@127.0.0.1:$PORT/nodeos" \
    LAUNCHER_ENCRYPTION_KEY="cle-d-essai-locale-0123456789abc" \
    NODE_OS_PUBLIC_URL="https://node-os.fr" TENANT_DOMAIN="node-os.fr" \
    node --no-warnings --import ./tests/resolution.mjs "$1"
}

echo "3. Le vrai code des connecteurs et de l'agenda, contre cette base"
essai scripts/essai-connecteurs.mts
echo

# Microsoft et Frappe restent des doubles : aucun appel ne sort de la machine.
echo "4. Le vrai code de la liaison Microsoft 365 et du miroir d'agenda, contre cette base"
essai scripts/essai-microsoft365.mts
echo

echo "5. Le vrai code de la boîte d'envoi Microsoft 365, contre cette base"
essai scripts/essai-courrier-microsoft.mts
echo

# Google et Microsoft restent des doubles : aucun carnet réel n'est lu.
echo "6. Le vrai code de l'import des contacts, contre cette base"
essai scripts/essai-contacts.mts
echo

# Google Drive et Frappe restent des doubles : aucun fichier réel n'est déposé.
echo "7. Le vrai code du rangement des documents, contre cette base"
essai scripts/essai-rangement.mts
echo

# L'agenda reste un double : aucun rendez-vous réel n'est lu.
echo "8. Le vrai code de la lecture des rendez-vous, contre cette base"
essai scripts/essai-rendezvous.mts
echo

# Microsoft et Frappe restent des doubles : aucune boîte réelle n'est lue.
echo "9. Le vrai code de la réception des messages Microsoft 365, contre cette base"
essai scripts/essai-reception.mts
echo

# Dropbox et Frappe restent des doubles : aucun fichier réel n'est déposé.
echo "10. Le vrai code du rangement chez Dropbox, contre cette base"
essai scripts/essai-dropbox.mts
echo

# Meta et Frappe restent des doubles : aucun message ne part vers un téléphone.
echo "11. Le vrai code de WhatsApp (prévenir l'équipe), contre cette base"
essai scripts/essai-whatsapp.mts
echo

# Google Drive, OneDrive et le service de lecture des PDF restent des doubles :
# aucun fichier réel n'est lu, aucune page n'est payée.
echo "12. Le vrai code de la lecture des dossiers par l'assistant, contre cette base"
essai scripts/essai-dossiers.mts
echo

# Rien à voir avec un connecteur, mais la même base jetable : la preuve qu'une
# adresse appartient à qui s'inscrit, et ce qu'elle dit de sa provenance.
echo "13. Le vrai code de la preuve d'adresse à l'inscription, contre cette base"
essai scripts/essai-inscription.mts
echo

# La mesure du parcours d'inscription : tentatives, refus, provenances, et
# l'entonnoir relu pour des visites connues d'avance.
echo "14. Le vrai code de la mesure de l'inscription, contre cette base"
essai scripts/essai-mesure.mts
echo

# Les visites guidées des nouveaux venus : ce que chacun a déjà suivi, gardé
# pour la personne et jamais lisible d'une autre entreprise.
echo "15. Le vrai code des visites guidées, contre cette base"
essai scripts/essai-visites.mts
echo

# Les recharges de crédits vendues : ce qui a été payé, écrit une fois, lu par
# l'exploitation — et la reprise des achats d'avant, rejouée sous le rôle des
# migrations, que la RLS forcée rend aveugle sans entreprise courante.
echo "16. Le vrai code des recharges vendues, contre cette base"
essai scripts/essai-recharges.mts
echo

# La carte du CRM : le point de chaque adresse, gardé pour ne pas le redemander
# — sous forme d'empreinte, jamais l'adresse. Le service de géocodage est
# remplacé par des réponses écrites : aucun réseau, chaque question comptée.
echo "17. Le vrai code des positions de la carte, contre cette base"
essai scripts/essai-positions.mts
echo

# Les marchés publics du CRM : le réglage du tri (relu contre le référentiel du
# BOAMP avant d'être écrit) et les décisions de chaque équipe — un identifiant
# d'avis, jamais l'avis. Aucun réseau : la lecture du portail s'éprouve à part.
# L'assistant y passe aussi, avec le vrai dépôt ; le BOAMP et le modèle y sont
# remplacés : rien n'est payé.
echo "18. Le vrai code des marchés publics, contre cette base"
essai scripts/essai-marches.mts
echo

# Le métier de l'entreprise : ce que son ERP affiche. Le réglage du Dirigeant,
# relu contre le catalogue avant d'être écrit, et ce que la liste des écrans
# non proposés rend alors à un Dirigeant et à un salarié.
echo "19. Le vrai code du métier de l'entreprise, contre cette base"
essai scripts/essai-metier.mts
echo

# Stripe reste un double : aucun appel ne sort de la machine, et l'essai échoue
# si la route en tente un. Les événements sont signés comme Stripe les signe.
echo "20. La vraie route du webhook Stripe, contre cette base"
essai scripts/essai-paiements.mts
echo

# Les rôles d'une personne chez Frappe : ce que la migration 078 pose au
# catalogue, et ce que le vrai code met en file — Frappe et Stripe ne sont pas
# joints (la file n'est pas traitée, l'entreprise n'a pas d'abonnement).
echo "21. Le vrai code des rôles et du catalogue, contre cette base"
essai scripts/essai-roles.mts
echo

# Les rendez-vous enregistrés : la table de la migration 081, le vrai dépôt et
# la vraie lecture de l'agenda. Aucun agenda réel n'est joint.
echo "22. Le vrai code des rendez-vous enregistrés, contre cette base"
essai scripts/essai-enregistres.mts
echo

# L'accompagnement de la mise en route : la table de la migration 090, l'avancée
# de chacun (pause, reprise, étapes cochées ou passées), et ce qui se constate
# dans la base (l'équipe, le métier). Aucun site Frappe n'est joint.
echo "23. Le vrai code de l'accompagnement, contre cette base"
essai scripts/essai-accompagnement.mts
echo

# Les exercices des formations : la table de la migration 091, les comptes de
# ce qui a été fait (sur le vrai schéma), et la validation d'une formation.
echo "24. Le vrai code des exercices des formations, contre cette base"
essai scripts/essai-formations.mts
echo

# Les Documents d'entreprise : les tables de la migration 092, le dépôt, la
# lecture et l'index de recherche, le cloisonnement, et ce qui part avec un
# document ou une entreprise — originaux compris, dans un dossier jetable. Le
# service de lecture des PDF reste un double : aucune page n'est payée.
echo "25. Le vrai code des Documents d'entreprise, contre cette base"
essai scripts/essai-documents.mts
echo

# La recherche dans les Documents d'entreprise : cinq documents d'exemple et
# trente questions, le bon passage parmi les quatre premiers — sans le modèle,
# dont la reformulation reste un double : rien n'est payé.
echo "26. La recherche dans les Documents d'entreprise, contre cette base"
essai scripts/essai-recherche-documents.mts
