#!/bin/sh
# ═════════════════════════════════════════════════════════════════════════════
# NØDE OS — ordonnanceur des tâches de fond et surveillance de santé.
#
# ── Ce qu'il corrige ────────────────────────────────────────────────────────
#
# Deux manques relevés à l'audit, et non refermés par les phases précédentes :
#
#   1. le worker de synchronisation Frappe (`POST /api/internal/frappe-sync`)
#      fonctionnait mais RIEN ne l'appelait périodiquement : les comptes en
#      attente restaient en attente indéfiniment ;
#   2. aucune alerte. Pendant l'audit, 100 % des synchros échouaient et le
#      conteneur était signalé `healthy` — personne n'aurait été prévenu.
#
# ── Pourquoi un conteneur et non un cron de l'hôte ──────────────────────────
#
# Un cron d'hôte ne se déploie pas avec la stack, ne se voit pas dans
# `docker ps`, et s'oublie à la réinstallation du serveur. Ici, l'arrêt de
# l'ordonnanceur est visible, ses logs sont dans `docker logs`, et
# `restart: unless-stopped` le relance.
#
# ── Alertes ─────────────────────────────────────────────────────────────────
#
# Toute alerte part sur stderr avec le préfixe `[ALERTE]`, capté par un
# collecteur de logs. Si `ALERT_WEBHOOK_URL` est défini, elle est aussi poussée
# vers ce webhook (Slack, Discord, Mattermost…).
#
# Les alertes sont DÉDOUBLONNÉES : un même incident n'alerte qu'une fois, puis
# se tait jusqu'à résolution. Sans cela, une panne de trois heures produirait
# 36 messages identiques et l'alerte cesserait d'être lue.
# ═════════════════════════════════════════════════════════════════════════════
set -u

LAUNCHER_URL="${LAUNCHER_URL:-http://launcher:3000}"
SYNC_INTERVAL="${SYNC_INTERVAL_SECONDS:-60}"
HEALTH_INTERVAL="${HEALTH_INTERVAL_SECONDS:-300}"
# Les séquences Growth Engine : dix minutes suffisent, leurs messages partent
# aux heures ouvrées et non à la minute.
GROWTH_INTERVAL="${GROWTH_INTERVAL_SECONDS:-600}"
# Facturation électronique : la plateforme agréée n'a PAS de webhook, tout se
# relève par appel. Cinq minutes : un statut ou une facture reçue n'attend pas
# plus, et l'on reste très loin des limites d'appels de la plateforme.
FE_INTERVAL="${FE_INTERVAL_SECONDS:-300}"
# Tri de la messagerie : Frappe relève les boîtes toutes les dix minutes ; une
# passe toutes les cinq classe donc un message au plus cinq minutes après son
# arrivée. D'ici là il est en « Principale » — jamais invisible.
MAIL_TRI_INTERVAL="${MAIL_TRI_INTERVAL_SECONDS:-300}"
# Connecteurs : ce qui vient de se passer chez un client (affaire gagnée,
# paiement reçu…) part vers son salon ou son outil d'automatisation. Deux
# minutes : assez court pour qu'une nouvelle en soit encore une, et une requête
# par événement suivi, pour les seules entreprises qui ont un canal en service.
CONNECTEURS_INTERVAL="${CONNECTEURS_INTERVAL_SECONDS:-120}"
# Les agendas des personnes qui ont relié leur compte (Outlook par Microsoft 365,
# Google Agenda). Cinq minutes : c'est ce que l'écran des connecteurs leur annonce.
AGENDAS_INTERVAL="${AGENDAS_INTERVAL_SECONDS:-300}"
# Le rangement des documents (devis et factures déposés dans le Google Drive ou
# le OneDrive du Dirigeant). Cinq minutes : c'est ce que l'écran annonce.
RANGEMENTS_INTERVAL="${RANGEMENTS_INTERVAL_SECONDS:-300}"
# La relève des boîtes Microsoft 365 (les messages reçus, copiés dans la
# messagerie de NØDE OS pour les titulaires qui l'ont demandé). Cinq minutes :
# c'est ce que l'écran des réglages de la messagerie leur annonce.
RELEVES_MICROSOFT_INTERVAL="${RELEVES_MICROSOFT_INTERVAL_SECONDS:-300}"
# La veille des marchés publics suivis : quand l'acheteur rectifie un avis, l'affaire
# qui le suit et ses relances sont recalées sur la nouvelle date limite. Deux
# heures : le BOAMP paraît par jour, pas par minute — et une date limite
# repoussée n'attend pas le lendemain pour autant.
MARCHES_INTERVAL="${MARCHES_INTERVAL_SECONDS:-7200}"
# L'assistant des marchés publics : il écrit d'avance la fiche des avis qui n'en
# ont pas (un titre en clair, une phrase) et dit de chacun s'il est le métier de
# l'entreprise. Quinze minutes : un avis paru le matin est expliqué avant que
# quelqu'un n'ouvre sa liste. Chaque fiche est un appel payant au modèle ; le
# launcher borne la dépense par passe et par jour, pas ce minuteur.
MARCHES_ASSISTANT_INTERVAL="${MARCHES_ASSISTANT_INTERVAL_SECONDS:-900}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"

if [ -z "${INTERNAL_TASK_TOKEN:-}" ]; then
  echo "[scheduler] INTERNAL_TASK_TOKEN manquant : impossible de déclencher le worker." >&2
  exit 1
fi

# `curl` n'est pas dans l'image alpine de base.
if ! command -v curl >/dev/null 2>&1; then
  echo "[scheduler] installation de curl…"
  apk add --no-cache curl >/dev/null 2>&1 || {
    echo "[scheduler] échec de l'installation de curl." >&2
    exit 1
  }
fi

log() { echo "[scheduler $(date -u +%H:%M:%S)] $*"; }

# État des alertes déjà émises, pour le dédoublonnage. Un fichier par sujet.
ALERT_STATE_DIR=/tmp/alert-state
mkdir -p "$ALERT_STATE_DIR"

# alert <sujet> <message>
#   N'émet que si le sujet n'est pas déjà en alerte.
alert() {
  subject="$1"
  message="$2"
  state_file="$ALERT_STATE_DIR/$subject"

  if [ -f "$state_file" ]; then
    return 0
  fi
  : > "$state_file"

  echo "[ALERTE] $subject — $message" >&2

  if [ -n "$ALERT_WEBHOOK_URL" ]; then
    # `text` est le champ attendu par Slack, Discord et Mattermost.
    payload=$(printf '{"text":"🔴 NØDE OS — %s : %s"}' "$subject" "$message")
    curl -fsS -m 10 -X POST -H "Content-Type: application/json" \
      -d "$payload" "$ALERT_WEBHOOK_URL" >/dev/null 2>&1 \
      || echo "[scheduler] envoi de l'alerte au webhook échoué." >&2
  fi
}

# resolve <sujet>
#   Réarme l'alerte et signale le retour à la normale, mais seulement si une
#   alerte était effectivement active.
resolve() {
  subject="$1"
  state_file="$ALERT_STATE_DIR/$subject"
  [ -f "$state_file" ] || return 0
  rm -f "$state_file"

  echo "[scheduler] RÉSOLU : $subject" >&2
  if [ -n "$ALERT_WEBHOOK_URL" ]; then
    payload=$(printf '{"text":"🟢 NØDE OS — %s : retour à la normale"}' "$subject")
    curl -fsS -m 10 -X POST -H "Content-Type: application/json" \
      -d "$payload" "$ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
  fi
}

run_sync() {
  body=$(curl -fsS -m 120 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/frappe-sync" 2>/dev/null)

  if [ -z "$body" ]; then
    alert "worker-injoignable" "le déclencheur /api/internal/frappe-sync n'a pas répondu"
    return 1
  fi
  resolve "worker-injoignable"

  # Extraction sans jq (absent de l'image) : les champs sont des entiers.
  exhausted=$(echo "$body" | sed -n 's/.*"exhausted":\([0-9]*\).*/\1/p')
  auth_failures=$(echo "$body" | sed -n 's/.*"authFailures":\([0-9]*\).*/\1/p')
  succeeded=$(echo "$body" | sed -n 's/.*"succeeded":\([0-9]*\).*/\1/p')

  if [ -n "${exhausted:-}" ] && [ "$exhausted" -gt 0 ] 2>/dev/null; then
    # Abandon définitif : des comptes ne seront JAMAIS créés dans l'ERP sans
    # intervention. C'est l'incident le plus grave que ce worker peut produire.
    alert "sync-abandons" \
      "$exhausted opération(s) de synchronisation Frappe abandonnée(s) définitivement — intervention manuelle requise"
  fi

  if [ -n "${auth_failures:-}" ] && [ "$auth_failures" -gt 0 ] 2>/dev/null; then
    # La file est préservée dans ce cas : corriger la clé suffit à repartir.
    alert "sync-cle-refusee" \
      "clé d'API Frappe refusée ($auth_failures opération(s) en attente, file préservée) — vérifier FRAPPE_API_KEY/SECRET"
  else
    resolve "sync-cle-refusee"
  fi

  if [ -n "${succeeded:-}" ] && [ "$succeeded" -gt 0 ] 2>/dev/null; then
    log "$succeeded opération(s) de synchronisation Frappe traitée(s)."
  fi
}

# ── Occurrences d'automatisation ────────────────────────────────────────────
#
# Pose une ligne de file pour chaque automatisation dont l'heure est venue.
#
# ⚠️  CADENCE : la MÊME que la synchronisation, soit une minute. C'est la
#     résolution réelle de la planification — une automatisation réglée sur
#     08:00 part entre 08:00 et 08:01. La lier à l'instantané (six heures)
#     rendrait « tous les matins à 8 h » faux de plusieurs heures.
#
# ⚠️  Cette passe n'EXÉCUTE rien : elle enfile. Le travail est fait par le worker
#     au tour suivant, avec les droits du créateur de la tâche. Le délai d'attente
#     court ci-dessous est donc suffisant, et il le restera quelle que soit la
#     durée des actions.
run_autopilot() {
  code=$(curl -sS -o /tmp/autopilot.out -w '%{http_code}' -m 60 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/autopilot" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "autopilot-occurrences"
      posees=$(sed -n 's/.*"posees":\([0-9]*\).*/\1/p' /tmp/autopilot.out)
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/autopilot.out)
      [ -n "${posees:-}" ] && [ "$posees" -gt 0 ] 2>/dev/null \
        && log "autopilot : $posees occurrence(s) posée(s)."
      # Un 200 qui rapporte des erreurs n'est PAS un succès : la passe a répondu,
      # mais des automatisations n'ont pas été planifiées — et le client ne le
      # verra qu'en constatant l'absence de son rapport.
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "autopilot-occurrences" \
          "$erreurs automatisation(s) n'ont pas pu être planifiées — leur prochaine exécution n'aura pas lieu"
      fi
      ;;
    *)
      alert "autopilot-occurrences" \
        "la pose des occurrences a échoué (HTTP $code) — aucune automatisation ne se déclenchera tant que cela dure"
      ;;
  esac
  rm -f /tmp/autopilot.out
}

# ── Rattrapage des sièges facturés ──────────────────────────────────────────
#
# Recale chaque abonnement Stripe sur le nombre de collaborateurs réellement
# actifs.
#
# ⚠️  CE N'EST PAS UNE PRUDENCE, C'EST LA CONTREPARTIE D'UN CHOIX. L'alignement
#     immédiat — à l'acceptation d'une invitation, au retrait, à la
#     réintégration — NE LÈVE JAMAIS : un retrait ne doit pas échouer parce que
#     Stripe ne répond pas, sans quoi quelqu'un garderait son accès à cause d'un
#     incident de paiement.
#
#     Mais un échec silencieux laisse l'abonnement décalé indéfiniment : le
#     client paie un siège qu'il a libéré, ou en occupe un non facturé, et
#     personne ne s'en aperçoit. Ce passage borne l'écart à six heures.
#
# L'opération est IDEMPOTENTE : Stripe reçoit une quantité, pas un delta. La
# rejouer sur un abonnement déjà juste ne facture rien de plus.
run_sieges() {
  code=$(curl -sS -o /tmp/sieges.out -w '%{http_code}' -m 120 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/sieges" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "sieges-abonnements"
      echecs=$(sed -n 's/.*"echecs":\([0-9]*\).*/\1/p' /tmp/sieges.out)
      examines=$(sed -n 's/.*"examines":\([0-9]*\).*/\1/p' /tmp/sieges.out)
      [ -n "${examines:-}" ] && log "sièges : $examines abonnement(s) examiné(s), ${echecs:-0} en échec."
      # Un 200 qui rapporte des échecs n'est PAS un succès : la route a répondu,
      # mais des abonnements restent décalés. Le taire ferait passer un écart de
      # facturation durable pour un fonctionnement normal.
      if [ -n "${echecs:-}" ] && [ "$echecs" -gt 0 ] 2>/dev/null; then
        alert "sieges-abonnements" \
          "$echecs abonnement(s) n'ont pas pu être recalés sur les sièges occupés — la facture de ces clients ne suit plus leur équipe"
      fi
      ;;
    *)
      alert "sieges-abonnements" \
        "le rattrapage des sièges facturés a échoué (HTTP $code) — les abonnements décalés le restent"
      ;;
  esac
  rm -f /tmp/sieges.out
}

# ── Instantané des abonnements ──────────────────────────────────────────────
#
# Photographie l'état de chaque abonnement. C'est l'HISTORIQUE dont dépendent le
# Net New MRR, le churn, le NRR et le GRR — `tenants` n'ayant, lui, aucune
# mémoire : un changement de forfait ou un départ y écrase l'état précédent.
#
# ⚠️  UN JOUR MANQUÉ EST PERDU DÉFINITIVEMENT. D'où un passage toutes les six
#     heures et non une fois par jour : l'écriture est idempotente (une seule
#     ligne par client et par jour, réécrite), donc les trois tentatives
#     supplémentaires ne coûtent rien et couvrent un redémarrage, une coupure ou
#     une panne passagère.
# ── Crédits mensuels des abonnements ANNUELS ────────────────────────────────
#
# Les crédits arrivent avec les factures : douze par an pour un abonnement
# mensuel, UNE SEULE pour un abonnement annuel. Sans ce passage, un client qui
# paie l'année d'avance recevrait un douzième de ses crédits — et le
# constaterait seulement en voyant ses assistants s'arrêter, sans qu'aucune
# erreur ait été levée nulle part.
#
# L'opération est IDEMPOTENTE par mois calendaire (`credits_mensuels:AAAA-MM`) :
# la rejouer ne crédite rien de plus, et un mois manqué se rattrape au passage
# suivant.
run_credits_annuels() {
  code=$(curl -sS -o /tmp/credits-annuels.out -w '%{http_code}' -m 120 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/credits-annuels" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "credits-annuels"
      echecs=$(sed -n 's/.*"echecs":\([0-9]*\).*/\1/p' /tmp/credits-annuels.out)
      servis=$(sed -n 's/.*"servis":\([0-9]*\).*/\1/p' /tmp/credits-annuels.out)
      [ -n "${servis:-}" ] && [ "$servis" -gt 0 ] 2>/dev/null \
        && log "crédits annuels : $servis abonnement(s) servi(s) ce mois-ci."
      # Un 200 qui rapporte des échecs n'est PAS un succès : des clients ont payé
      # et n'ont pas reçu leurs crédits du mois.
      if [ -n "${echecs:-}" ] && [ "$echecs" -gt 0 ] 2>/dev/null; then
        alert "credits-annuels" \
          "$echecs abonnement(s) annuel(s) n'ont pas reçu leurs crédits mensuels — ces clients ont payé l'année et vont manquer de crédits"
      fi
      ;;
    *)
      alert "credits-annuels" \
        "le renouvellement mensuel des crédits annuels a échoué (HTTP $code) — les abonnés annuels ne seront pas servis ce mois-ci"
      ;;
  esac
  rm -f /tmp/credits-annuels.out
}

run_instantane() {
  code=$(curl -sS -o /tmp/instantane.out -w '%{http_code}' -m 60 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/instantanes" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "instantane-abonnements"
      clients=$(sed -n 's/.*"clients":\([0-9]*\).*/\1/p' /tmp/instantane.out)
      [ -n "${clients:-}" ] && log "instantané des abonnements : $clients client(s)."
      ;;
    *)
      # Une alerte, pas un simple journal : chaque échec prolongé creuse un trou
      # que rien ne pourra combler ensuite.
      alert "instantane-abonnements" \
        "l'instantané quotidien des abonnements a échoué (HTTP $code) — l'historique se troue, et un jour perdu ne se reconstruit pas"
      ;;
  esac
  rm -f /tmp/instantane.out
}

run_marketseek() {
  # Déclenche la passe des études de marché. La route répond AUSSITÔT (la
  # passe continue derrière elle, une seule à la fois) : ce curl ne bloque
  # jamais la boucle, et donc jamais la pose des occurrences d'Autopilot.
  code=$(curl -sS -o /dev/null -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/marketseek" 2>/dev/null || echo 000)

  case "$code" in
    200) resolve "marketseek-etudes" ;;
    *)
      alert "marketseek-etudes" \
        "la passe des études de marché ne se déclenche plus (HTTP $code) — les études dont l'onglet est fermé n'avancent plus"
      ;;
  esac
}

run_growth() {
  # Déclenche la passe des séquences Growth Engine. Comme MarketSeek : la
  # route répond aussitôt, la passe continue derrière elle, une seule à la fois.
  code=$(curl -sS -o /dev/null -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/growth" 2>/dev/null || echo 000)

  case "$code" in
    200) resolve "growth-sequences" ;;
    *)
      alert "growth-sequences" \
        "la passe des séquences Growth Engine ne se déclenche plus (HTTP $code) — aucune relance ne part tant que cela dure"
      ;;
  esac
}

run_facturation_electronique() {
  # Relève des statuts des factures émises, des factures reçues, et pose des
  # brouillons d'achat. Comme MarketSeek : la route répond aussitôt, la passe
  # continue derrière elle, une seule à la fois. Une plateforme non configurée
  # répond 200 elle aussi (`configuree:false`) : ce n'est pas une panne.
  code=$(curl -sS -o /tmp/fe.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/facturation-electronique" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "facturation-electronique"
      # ── Un 200 ne dit PAS que les clients reçoivent leurs factures ────────
      #
      # Recevoir est une obligation légale du client, et une entreprise dont la
      # connexion casse sort silencieusement de la passe : elle cesse de
      # recevoir sans que rien ne l'annonce. La route rend donc quatre
      # compteurs, et c'est sur eux qu'on alerte — pas sur le code HTTP.
      rompues=$(sed -n 's/.*"rompues":\([0-9]*\).*/\1/p' /tmp/fe.out)
      endormies=$(sed -n 's/.*"endormies":\([0-9]*\).*/\1/p' /tmp/fe.out)
      recept=$(sed -n 's/.*"receptionsEnEchec":\([0-9]*\).*/\1/p' /tmp/fe.out)
      envois=$(sed -n 's/.*"envoisIncertains":\([0-9]*\).*/\1/p' /tmp/fe.out)

      if [ -n "${rompues:-}" ] && [ "$rompues" -gt 0 ] 2>/dev/null; then
        alert "facturation-connexion-rompue" \
          "$rompues entreprise(s) ont perdu leur connexion à la plateforme agréée — elles ne reçoivent plus AUCUNE facture de leurs fournisseurs, ce qui est une obligation légale ; elles doivent se reconnecter depuis leurs paramètres"
      else
        resolve "facturation-connexion-rompue"
      fi

      if [ -n "${endormies:-}" ] && [ "$endormies" -gt 0 ] 2>/dev/null; then
        alert "facturation-releve-endormie" \
          "$endormies entreprise(s) reliées n'ont pas eu de relève aboutie depuis plus d'une heure — leurs factures reçues n'arrivent plus"
      else
        resolve "facturation-releve-endormie"
      fi

      if [ -n "${recept:-}" ] && [ "$recept" -gt 0 ] 2>/dev/null; then
        alert "facturation-reception-bloquee" \
          "$recept facture(s) reçue(s) attendent depuis plus d'un jour sans avoir pu devenir un brouillon d'achat — il faut lever la cause, le client ne le fera pas seul"
      else
        resolve "facturation-reception-bloquee"
      fi

      if [ -n "${envois:-}" ] && [ "$envois" -gt 0 ] 2>/dev/null; then
        alert "facturation-envoi-incertain" \
          "$envois facture(s) envoyées depuis plus d'une heure sans que la plateforme ait confirmé — à trancher à la main avant tout renvoi, sous peine de doublon chez le client"
      else
        resolve "facturation-envoi-incertain"
      fi
      ;;
    *)
      alert "facturation-electronique" \
        "la relève de la plateforme de facturation électronique ne se déclenche plus (HTTP $code) — les factures reçues n'arrivent plus dans les espaces, et les statuts des factures émises ne bougent plus"
      ;;
  esac
  rm -f /tmp/fe.out
}

run_mail_tri() {
  # Classe les messages reçus (Principale, Notifications, Promotions, Réseaux).
  # La route répond aussitôt et travaille derrière elle, une passe à la fois.
  #
  # Pas d'alerte sur un message mal classé — il n'y a rien à mesurer là. On
  # alerte sur la seule chose qui se voit d'ici : la passe ne part plus, donc
  # plus RIEN n'est trié et toutes les boîtes redeviennent une liste à plat.
  code=$(curl -sS -o /tmp/mail-tri.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/mail-tri" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "mail-tri"
      # ── Un 200 ne dit PAS que les messages sont classés ───────────────────
      #
      # La route répond avant de travailler. Le seul défaut grave qu'on ait eu
      # (Frappe qui refuse chaque étiquette, trois semaines durant) produisait
      # un 200 à chaque passe et un journal que personne ne lit. La route rend
      # donc le bilan de la passe PRÉCÉDENTE : c'est sur lui qu'on alerte.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/mail-tri.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "mail-tri-en-echec" \
          "$erreurs entreprise(s) dont la dernière passe de tri a échoué — leurs nouveaux messages restent tous en « Principale » ; voir le journal du launcher ([mail-tri])"
      else
        resolve "mail-tri-en-echec"
      fi
      ;;
    *)   alert "mail-tri" "la passe de tri de la messagerie ne part plus (HTTP $code) — les nouveaux messages restent tous en « Principale »" ;;
  esac
  rm -f /tmp/mail-tri.out
}

run_agendas() {
  # Tient à jour l'agenda des personnes qui ont relié leur compte — Outlook par
  # Microsoft 365, Google Agenda. La route répond aussitôt et travaille derrière
  # elle, une passe à la fois ; quand personne n'a rien relié, elle ne fait rien.
  code=$(curl -sS -o /tmp/agendas.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/agendas" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "agendas"
      # La route répond AVANT de travailler : un 200 ne dit rien de ce que la
      # passe a réussi. Elle rend le bilan de la passe précédente.
      #
      # ⚠️  « erreurs » compte ce qui casse CHEZ NOUS : Frappe injoignable, notre
      #     application refusée par le fournisseur, ou un service non activé dans
      #     sa console. Le cas à connaître d'avance : le SECRET de l'application
      #     Entra expire (24 mois au plus). Ce jour-là, plus aucun jeton Microsoft
      #     ne se renouvelle, pour aucun client, et la connexion par compte
      #     Microsoft cesse aussi — ops/CONNEXION-MICROSOFT.md, 1.4.
      #
      #     Une liaison qu'un client doit refaire, ou un calendrier qu'il a
      #     supprimé, ne sont PAS des pannes de chez nous : il le lit sur son
      #     écran des connecteurs, et cela ne déclenche rien ici.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/agendas.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "agendas-en-echec" \
          "$erreurs agenda(s) relié(s) non tenu(s) à jour à la dernière passe, par notre faute — voir le journal du launcher ([agenda-miroir]) : « application refusée » = le secret de l'application a expiré (ops/CONNEXION-MICROSOFT.md, 1.4) ; « accessNotConfigured » = l'API Google Agenda n'est pas activée (ops/AGENDAS-RELIES.md)"
      else
        resolve "agendas-en-echec"
      fi
      ;;
    *)   alert "agendas" "la passe des agendas reliés ne part plus (HTTP $code) — les échéances des clients ne se mettent plus à jour dans leur Outlook ou leur Google Agenda" ;;
  esac
  rm -f /tmp/agendas.out
}

run_rangements() {
  # Dépose chez les Dirigeants qui l'ont demandé le PDF des devis et des
  # factures validés depuis la dernière passe (Google Drive, OneDrive). La route
  # répond aussitôt et travaille derrière elle, une passe à la fois ; quand
  # aucune entreprise n'a de rangement, elle ne fait rien.
  code=$(curl -sS -o /tmp/rangements.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/rangements" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "rangements"
      # La route répond AVANT de travailler : un 200 ne dit rien de ce que la
      # passe a réussi. Elle rend le bilan de la passe précédente.
      #
      # ⚠️  « erreurs » compte ce qui casse CHEZ NOUS : notre application refusée
      #     par le fournisseur, un service non activé dans sa console (« Google
      #     Drive API »), une lecture que Frappe refuse au compte de service, ou
      #     une passe qui ne revient pas.
      #
      #     Un stockage plein, un dossier supprimé ou une liaison à refaire ne
      #     sont PAS des pannes de chez nous : le Dirigeant le lit sur son écran
      #     des connecteurs, et cela ne déclenche rien ici.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/rangements.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "rangements-en-echec" \
          "$erreurs rangement(s) de documents en erreur à la dernière passe, par notre faute — voir le journal du launcher ([rangement]) : « accessNotConfigured » = l'API Google Drive n'est pas activée ; « lecture refusée par Frappe » = le compte de service ne lit pas les devis (ops/RANGEMENT-DOCUMENTS.md)"
      else
        resolve "rangements-en-echec"
      fi
      ;;
    *)   alert "rangements" "la passe du rangement des documents ne part plus (HTTP $code) — les devis et les factures des clients ne sont plus déposés dans leur Google Drive ou leur OneDrive" ;;
  esac
  rm -f /tmp/rangements.out
}

run_releves_microsoft() {
  # Copie dans la messagerie de NØDE OS les messages reçus dans les boîtes
  # Microsoft 365 dont le titulaire l'a demandé. La route répond aussitôt et
  # travaille derrière elle, une passe à la fois ; quand aucune boîte n'est en
  # service, elle ne fait rien.
  code=$(curl -sS -o /tmp/releves-microsoft.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/releves-microsoft" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "releves-microsoft"
      # La route répond AVANT de travailler : un 200 ne dit rien de ce que la
      # passe a réussi. Elle rend le bilan de la passe précédente.
      #
      # ⚠️  « erreurs » compte ce qui casse CHEZ NOUS : notre application refusée
      #     par Microsoft, une requête qu'il juge mal formée, une écriture que
      #     Frappe refuse au compte de service, ou une passe qui ne revient pas.
      #
      #     Une autorisation retirée ou un compte délié ne sont PAS des pannes de
      #     chez nous : la relève s'arrête, le titulaire le lit dans les réglages
      #     de sa messagerie, et cela ne déclenche rien ici.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/releves-microsoft.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "releves-microsoft-en-echec" \
          "$erreurs boîte(s) Microsoft 365 non relevée(s) à la dernière passe, par notre faute — voir le journal du launcher ([releve-microsoft]) : « requête refusée par Microsoft » = notre code ou notre inscription ; « Frappe refuse l'écriture » = le compte de service du site (ops/RECEPTION-MICROSOFT-365.md)"
      else
        resolve "releves-microsoft-en-echec"
      fi
      ;;
    *)   alert "releves-microsoft" "la relève des boîtes Microsoft 365 ne part plus (HTTP $code) — les messages reçus par les clients ne sont plus copiés dans leur messagerie NØDE OS" ;;
  esac
  rm -f /tmp/releves-microsoft.out
}

run_connecteurs() {
  # Relève ce qui s'est produit chez les clients qui ont un canal (Slack,
  # Discord, Google Chat, automatisation) et l'y envoie. La route répond
  # aussitôt et travaille derrière elle, une passe à la fois.
  code=$(curl -sS -o /tmp/connecteurs.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/connecteurs" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "connecteurs"
      # Comme pour le tri de la messagerie : la route répond AVANT de
      # travailler, un 200 ne dit donc rien de ce que la passe a réussi. Elle
      # rend le bilan de la passe précédente, et c'est sur lui qu'on alerte.
      #
      # ⚠️  « erreurs » compte les relèves que FRAPPE a fait échouer — pas les
      #     refus d'un salon ou d'un outil de client, qui ne sont pas des pannes
      #     de chez nous et que le client lit sur son écran des connecteurs.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/connecteurs.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "connecteurs-en-echec" \
          "$erreurs relève(s) de connecteurs en erreur à la dernière passe — des événements de clients ne partent pas vers leurs salons ; voir le journal du launcher ([connecteurs])"
      else
        resolve "connecteurs-en-echec"
      fi
      ;;
    *)   alert "connecteurs" "la relève des connecteurs ne part plus (HTTP $code) — plus aucune notification ne part vers les salons et les automatisations des clients" ;;
  esac
  rm -f /tmp/connecteurs.out
}

run_marches() {
  # Regarde, pour les entreprises qui suivent un marché public, ce que le BOAMP a
  # publié à sa suite (rectificatif, annulation, résultat). La route répond
  # aussitôt et travaille derrière elle, une passe à la fois.
  code=$(curl -sS -o /tmp/marches.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/marches" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "marches-veille"
      # La route répond AVANT de travailler : un 200 ne dit rien de ce que la
      # passe a réussi. Elle rend le bilan de la passe précédente, et c'est sur
      # lui qu'on alerte.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/marches.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 0 ] 2>/dev/null; then
        alert "marches-veille-en-echec" \
          "$erreurs marché(s) suivi(s) n'ont pas pu être veillés à la dernière passe — une date limite repoussée par l'acheteur n'est pas reportée dans l'affaire ; voir le journal du launcher ([marches-veille])"
      else
        resolve "marches-veille-en-echec"
      fi
      ;;
    *)   alert "marches-veille" "la veille des marchés publics ne part plus (HTTP $code) — les affaires ne suivent plus les avis rectificatifs" ;;
  esac
  rm -f /tmp/marches.out
}

run_marches_assistant() {
  # Écrit, pour les entreprises qui regardent leurs marchés publics, les fiches
  # qui manquent et les avis « votre métier ? ». La route répond aussitôt et
  # travaille derrière elle, une passe à la fois.
  code=$(curl -sS -o /tmp/marches-assistant.out -w '%{http_code}' -m 30 -X POST \
    -H "X-Internal-Token: $INTERNAL_TASK_TOKEN" \
    "$LAUNCHER_URL/api/internal/marches/assistant" 2>/dev/null || echo 000)

  case "$code" in
    200)
      resolve "marches-assistant"
      # Le bilan de la passe précédente : c'est sur lui qu'on alerte.
      erreurs=$(sed -n 's/.*"erreurs":\([0-9]*\).*/\1/p' /tmp/marches-assistant.out)
      if [ -n "${erreurs:-}" ] && [ "$erreurs" -gt 5 ] 2>/dev/null; then
        alert "marches-assistant-en-echec" \
          "$erreurs fiche(s) ou avis de marchés publics n'ont pas pu être écrits à la dernière passe (BOAMP muet, modèle saturé) — les marchés restent lisibles, sans leur explication ; voir le journal du launcher, « [marches-assistant] »"
      else
        resolve "marches-assistant-en-echec"
      fi
      # Le plafond du jour atteint n'est pas une panne — mais il se tait : sans cette alerte, un réglage devenu trop
      # bas pour le parc passerait pour un assistant qui n'écrit plus.
      if grep -q '"plafondAtteint":true' /tmp/marches-assistant.out; then
        alert "marches-assistant-plafond" \
          "le plafond du jour des fiches de marchés publics est atteint : les nouveaux marchés ne seront expliqués que demain — si le parc a grandi, relever MARCHES_FICHES_PAR_JOUR dans .env (300 par défaut ; 0 arrête l'assistant)"
      else
        resolve "marches-assistant-plafond"
      fi
      ;;
    # Une version du launcher d'avant l'assistant : la route n'existe pas encore, ce n'est pas une panne.
    404) : ;;
    *)   alert "marches-assistant" "l'assistant des marchés publics ne part plus (HTTP $code) — les nouveaux marchés ne sont plus expliqués d'avance" ;;
  esac
  rm -f /tmp/marches-assistant.out
}

check_health() {
  body=$(curl -sS -m 20 "$LAUNCHER_URL/api/health" 2>/dev/null)

  if [ -z "$body" ]; then
    alert "service-injoignable" "/api/health ne répond pas"
    return 1
  fi
  resolve "service-injoignable"

  status=$(echo "$body" | sed -n 's/.*"status":"\([a-z]*\)".*/\1/p')

  # Battement de cœur : l'état est journalisé à CHAQUE contrôle, même quand tout
  # va bien. Sans cela, l'absence de logs est ambiguë — « rien à signaler » et
  # « l'ordonnanceur est mort » se ressemblent exactement. À raison d'un contrôle
  # toutes les 5 minutes, cela reste négligeable face à la rotation des logs.
  log "santé : ${status:-illisible}"

  case "$status" in
    ok)
      resolve "service-degrade"
      resolve "service-hors-service"
      ;;
    degraded)
      # Dégradé : le service rend toujours, mais une dépendance non vitale est en
      # défaut. On alerte sans dramatiser.
      resolve "service-hors-service"
      alert "service-degrade" "état dégradé — voir /api/health pour le détail"
      ;;
    unhealthy)
      alert "service-hors-service" "une dépendance vitale est en défaut (base ou Frappe)"
      ;;
    *)
      alert "service-degrade" "réponse de /api/health inattendue"
      ;;
  esac
}

INSTANTANE_INTERVAL="${INSTANTANE_INTERVAL:-21600}"   # 6 h

log "démarrage — synchro toutes les ${SYNC_INTERVAL}s, santé toutes les ${HEALTH_INTERVAL}s, instantané et sièges toutes les ${INSTANTANE_INTERVAL}s"

# Laisse le launcher finir de démarrer avant le premier appel, sinon la première
# itération alerte à tort.
sleep 20

elapsed_health=$HEALTH_INTERVAL
# Armé dès le départ : la première boucle traite les séquences sans attendre.
elapsed_growth=$GROWTH_INTERVAL
# Armé dès le départ, lui aussi : une facture reçue pendant un redémarrage
# n'attend pas cinq minutes de plus.
elapsed_fe=$FE_INTERVAL
elapsed_mail_tri=$MAIL_TRI_INTERVAL
elapsed_connecteurs=$CONNECTEURS_INTERVAL
elapsed_agendas=$AGENDAS_INTERVAL
elapsed_rangements=$RANGEMENTS_INTERVAL
elapsed_releves_microsoft=$RELEVES_MICROSOFT_INTERVAL
# Armé dès le départ : un redémarrage ne coûte pas deux heures de veille.
elapsed_marches=$MARCHES_INTERVAL
elapsed_marches_assistant=$MARCHES_ASSISTANT_INTERVAL
# Armé dès le départ : le premier tour prend la photo du jour sans attendre six
# heures — un redémarrage en fin de journée ne doit pas coûter la journée.
elapsed_instantane=$INSTANTANE_INTERVAL
while true; do
  run_sync || true
  # À chaque tour, comme la synchronisation : c'est ce qui donne à la
  # planification sa résolution à la minute.
  run_autopilot || true
  # Même cadence : une étape d'étude par minute, c'est ce qui tient « prête
  # dans l'heure » quand le client a fermé l'onglet.
  run_marketseek || true

  elapsed_growth=$((elapsed_growth + SYNC_INTERVAL))
  if [ "$elapsed_growth" -ge "$GROWTH_INTERVAL" ]; then
    run_growth || true
    elapsed_growth=0
  fi

  elapsed_fe=$((elapsed_fe + SYNC_INTERVAL))
  if [ "$elapsed_fe" -ge "$FE_INTERVAL" ]; then
    run_facturation_electronique || true
    elapsed_fe=0
  fi

  elapsed_mail_tri=$((elapsed_mail_tri + SYNC_INTERVAL))
  if [ "$elapsed_mail_tri" -ge "$MAIL_TRI_INTERVAL" ]; then
    run_mail_tri || true
    elapsed_mail_tri=0
  fi

  elapsed_connecteurs=$((elapsed_connecteurs + SYNC_INTERVAL))
  if [ "$elapsed_connecteurs" -ge "$CONNECTEURS_INTERVAL" ]; then
    run_connecteurs || true
    elapsed_connecteurs=0
  fi

  elapsed_agendas=$((elapsed_agendas + SYNC_INTERVAL))
  if [ "$elapsed_agendas" -ge "$AGENDAS_INTERVAL" ]; then
    run_agendas || true
    elapsed_agendas=0
  fi

  elapsed_rangements=$((elapsed_rangements + SYNC_INTERVAL))
  if [ "$elapsed_rangements" -ge "$RANGEMENTS_INTERVAL" ]; then
    run_rangements || true
    elapsed_rangements=0
  fi

  elapsed_releves_microsoft=$((elapsed_releves_microsoft + SYNC_INTERVAL))
  if [ "$elapsed_releves_microsoft" -ge "$RELEVES_MICROSOFT_INTERVAL" ]; then
    run_releves_microsoft || true
    elapsed_releves_microsoft=0
  fi

  elapsed_marches=$((elapsed_marches + SYNC_INTERVAL))
  if [ "$elapsed_marches" -ge "$MARCHES_INTERVAL" ]; then
    run_marches || true
    elapsed_marches=0
  fi

  elapsed_marches_assistant=$((elapsed_marches_assistant + SYNC_INTERVAL))
  if [ "$elapsed_marches_assistant" -ge "$MARCHES_ASSISTANT_INTERVAL" ]; then
    run_marches_assistant || true
    elapsed_marches_assistant=0
  fi

  elapsed_health=$((elapsed_health + SYNC_INTERVAL))
  if [ "$elapsed_health" -ge "$HEALTH_INTERVAL" ]; then
    check_health || true
    elapsed_health=0
  fi

  elapsed_instantane=$((elapsed_instantane + SYNC_INTERVAL))
  if [ "$elapsed_instantane" -ge "$INSTANTANE_INTERVAL" ]; then
    run_instantane || true
    # Même cadence, même tour de boucle : les deux lisent la population des
    # abonnements, et les séparer doublerait le travail sans rien apporter.
    run_sieges || true
    # Troisième passage sur la même population, pour la même raison. Les crédits
    # mensuels des abonnements ANNUELS n'ont besoin que d'une résolution
    # quotidienne — quatre passages par jour laissent de la marge pour un
    # redémarrage ou une coupure sans qu'un mois soit jamais sauté.
    run_credits_annuels || true
    elapsed_instantane=0
  fi

  sleep "$SYNC_INTERVAL"
done
