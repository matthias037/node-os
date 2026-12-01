#!/usr/bin/env bash
# ═════════════════════════════════════════════════════════════════════════════
# NØDE OS — destruction des données dont le délai de conservation est échu.
#
#   ./ops/purger-donnees-perimees.sh            purge réelle
#   A_BLANC=1 ./ops/purger-donnees-perimees.sh  montre ce qui partirait, sans rien toucher
#
# ── Pourquoi ce script existe ───────────────────────────────────────────────
#
# Les conditions générales et la politique de confidentialité annoncent deux
# délais qu'AUCUN mécanisme ne tenait (relevé du 17/09/2026) :
#
#   1. « L'archive technique d'un espace fermé est détruite au plus tard
#      90 jours après. »  Quand un Dirigeant ferme son espace, le provisionneur
#      lance `bench drop-site`, qui n'efface pas : il déplace le dossier du site
#      et un export de sa base dans `archived/sites/` du bench. C'est voulu — une
#      fermeture par erreur se rattrape — mais rien ne vidait jamais ce dossier.
#      Une promesse de suppression sans purge est une promesse fausse.
#
#   2. « Lettre d'information : jusqu'à la désinscription, puis 3 ans comme
#      preuve. »  Une désinscription pose `desinscrit_le` et garde la ligne, avec
#      l'adresse IP du consentement : c'est la preuve. Elle n'a plus de raison
#      d'être au-delà du délai annoncé.

#   3. « Conversations avec les assistants : 30 jours après le dernier message »
#      (décidé le 18/09/2026). Elles portent ce que les gens confient à l'IA —
#      des chiffres, des noms, des difficultés — et n'ont aucune raison de
#      s'accumuler indéfiniment. Le délai court depuis la DERNIÈRE activité, pas
#      depuis la création : une conversation qu'on reprend chaque semaine ne
#      s'efface pas sous prétexte qu'elle est ancienne.
#
#      ⚠️  Les conversations ÉPINGLÉES sont épargnées. Épingler est un geste
#          délibéré — « je veux la garder » — et une purge qui passe outre
#          détruirait précisément ce que la personne a demandé de conserver.
#          Pour les purger aussi : `EPINGLEES=1`.
#
#   4. « Mesure d'audience et parcours d'inscription : 13 mois » (11/10/2026).
#      La politique de confidentialité annonçait « 30 jours » pour le parcours
#      d'inscription et « 13 mois » pour les écrans ouverts, et RIEN n'effaçait
#      ni l'un ni l'autre : quarante jours après la mise en ligne, toutes les
#      lignes étaient encore là. La durée annoncée est désormais 13 mois pour
#      toute la mesure (décision de l'éditeur : avec une visite par jour, un
#      mois ne se compare à rien), et ce script la tient. Ce sont des
#      compteurs et des lignes anonymes : aucun n'identifie personne.
#
#   5. « Positions calculées pour la carte du CRM : 13 mois après leur dernière
#      demande » (12/10/2026). `positions_adresses` garde le point de chaque
#      adresse déjà située — une empreinte et deux coordonnées, sans nom ni
#      adresse lisible. Une ligne que plus aucun écran ne demande est celle
#      d'une piste supprimée ou d'une adresse corrigée : elle n'a plus d'objet.
#
#   6. « Marchés publics suivis ou écartés : 13 mois après leur date limite »
#      (12/10/2026). `marches_suivis` garde l'identifiant d'un avis du BOAMP et
#      ce que l'équipe en a fait — pas l'avis, ni qui a décidé. Treize mois
#      après la clôture du marché, la ligne ne sert plus : l'affaire, elle,
#      reste dans le CRM. Une ligne sans date limite se compte depuis son dépôt.
#
#   7. « Marchés publics déjà vus : 13 mois après votre dernière visite »
#      (12/10/2026). `marches_vus` garde, par personne, les numéros des avis
#      qui lui ont été montrés et la date de sa dernière visite : c'est ce qui
#      permet de lui dire ce qui est nouveau. Qui n'est plus venu depuis treize
#      mois n'attend plus de pastille : à son retour, tout sera « nouveau »,
#      ce qui est vrai. Même durée que les marchés suivis (`MARCHES_MOIS`).
#
#   8. « Ce que l'assistant a écrit d'un marché public : 4 mois après sa date
#      limite » (13/10/2026). `marches_fiches` garde, par avis, trois phrases
#      écrites d'avance et les faits lus de l'avis — aucune personne, aucune
#      entreprise cliente. `marches_pertinences` garde, par entreprise, l'avis
#      « votre métier ? » sur ce marché. Quatre mois après la clôture, son
#      résultat est paru et plus personne n'y revient : la fiche part, et les
#      avis qui n'ont plus de fiche partent avec elle. Une fiche sans date
#      limite se compte depuis son écriture.
#
#   9. « Boîtes de messagerie déjà vues : 13 mois après votre dernier passage »
#      (15/10/2026). `mail_vus` garde, par personne et par boîte, l'heure de son
#      dernier passage : c'est ce qui permet de lui dire ce qui est NOUVEAU
#      (Frappe n'a pas d'état de lecture exploitable, voir
#      `lib/mail/messages.ts`). Aucun identifiant de message, aucun objet. Qui
#      n'est plus venu depuis treize mois n'attend plus de pastille : le repère
#      se repose à son retour, et le compteur part de zéro. La ligne part de
#      toute façon avec la personne ou avec la boîte (cascade).
#
#  10. « Rendez-vous enregistrés : 90 jours après leur date » (15/10/2026).
#      `rendez_vous` garde ce qu'une personne a choisi d'enregistrer depuis la
#      carte « Ajouter à l'agenda » de NØDE Mail (titre, jour, heure, lieu, lien
#      de visio, une phrase d'origine). Passé de trois mois, un rendez-vous
#      n'apprend plus rien à personne ; l'agenda « NØDE OS » relié chez Google
#      ou Microsoft le perd à la passe suivante du miroir, comme une échéance
#      sortie de sa fenêtre. Il part de toute façon avec la personne (cascade).
#
#  11. « Planning d'équipe : 13 mois après le jour du créneau » (18/10/2026).
#      `planning_creneaux` garde les créneaux que le Dirigeant pose à ses
#      salariés (qui, quel jour, quelles heures, où, pour quel document). Treize
#      mois laissent comparer une saison à la précédente ; au-delà, le créneau
#      n'organise plus rien. Il part de toute façon avec l'entreprise (cascade).
#
#  12. « Messages ouverts ou remis en non lu : 13 mois après le geste »
#      (20/10/2026). `mail_lectures` garde, par personne, l'identifiant d'un
#      message qu'elle a ouvert ou remis en non lu — ce qui fait le gras de la
#      liste. Aucun objet, aucun expéditeur. Un message de plus d'un an n'est
#      plus jamais « nouveau » (`lib/mail/lecture-calcul.ts`) : sa ligne ne sert
#      plus à rien quand elle part. Elle part de toute façon avec la personne.
#
# ── Le critère de date des archives ─────────────────────────────────────────
#
# ⚠️  `-ctime`, PAS `-mtime`. Un déplacement conserve la date de modification du
#     dossier : un site archivé aujourd'hui porterait la date de sa dernière
#     écriture, et partirait trop tôt. Le changement d'inode, lui, date du
#     déplacement. Mesuré sur les deux archives présentes le 17/09/2026 :
#     `node.node-os.fr` mtime 31/08 14:15, ctime 01/09 06:50 (l'archivage).
#
# Lancé chaque jour par cron, après la sauvegarde :
#   12 5 * * * cd /opt/nodeos && ./ops/purger-donnees-perimees.sh >> /var/log/nodeos-purge.log 2>&1
# ═════════════════════════════════════════════════════════════════════════════

set -euo pipefail

FRAPPE_CONTAINER="${FRAPPE_CONTAINER:-crm-frappe-1}"
PG_CONTAINER="${PG_CONTAINER:-node-os-postgres}"
PG_SUPERUSER="${PG_SUPERUSER:-nodeos_bootstrap}"
PG_DATABASE="${PG_DATABASE:-nodeos}"
ARCHIVES_JOURS="${ARCHIVES_JOURS:-90}"
NEWSLETTER_ANNEES="${NEWSLETTER_ANNEES:-3}"
DEMANDES_DEMO_ANNEES="${DEMANDES_DEMO_ANNEES:-3}"
CANDIDATURES_ANNEES="${CANDIDATURES_ANNEES:-3}"
NODE_CAD_ANNEES="${NODE_CAD_ANNEES:-3}"
CONVERSATIONS_JOURS="${CONVERSATIONS_JOURS:-30}"
WHATSAPP_JOURS="${WHATSAPP_JOURS:-90}"
MESURE_MOIS="${MESURE_MOIS:-13}"
POSITIONS_MOIS="${POSITIONS_MOIS:-13}"
MARCHES_MOIS="${MARCHES_MOIS:-13}"
MAIL_VUS_MOIS="${MAIL_VUS_MOIS:-13}"
FICHES_MOIS="${FICHES_MOIS:-4}"
RENDEZ_VOUS_JOURS="${RENDEZ_VOUS_JOURS:-90}"
PLANNING_MOIS="${PLANNING_MOIS:-13}"
EPINGLEES="${EPINGLEES:-0}"
AGENT_CONTAINER="${AGENT_CONTAINER:-node-os-agent-crm}"
A_BLANC="${A_BLANC:-0}"
DOSSIER=/home/frappe/frappe-bench/archived/sites

echo "── $(date -Is) purge des données périmées$([ "$A_BLANC" = 1 ] && echo ' (À BLANC)') ──"

# ── 1. Archives des espaces fermés ───────────────────────────────────────────
if [ "$A_BLANC" = 1 ]; then
  geste="-print"
else
  geste="-print -exec rm -rf {} +"
fi
# shellcheck disable=SC2086
perimees=$(docker exec "$FRAPPE_CONTAINER" sh -c \
  "[ -d $DOSSIER ] && find $DOSSIER -mindepth 1 -maxdepth 1 -type d -ctime +$ARCHIVES_JOURS $geste || true" </dev/null)
restantes=$(docker exec "$FRAPPE_CONTAINER" sh -c \
  "[ -d $DOSSIER ] && find $DOSSIER -mindepth 1 -maxdepth 1 -type d | wc -l || echo 0" </dev/null)
if [ -n "$perimees" ]; then
  echo "$perimees" | sed "s#^$DOSSIER/#  archive de plus de $ARCHIVES_JOURS jours : #"
else
  echo "  archives : aucune de plus de $ARCHIVES_JOURS jours"
fi
echo "  archives conservées : $restantes"

# ── 2. Lettre d'information : désinscrits depuis plus de trois ans ───────────
if [ "$A_BLANC" = 1 ]; then
  requete="SELECT count(*) FROM newsletter_abonnes WHERE desinscrit_le < now() - interval '$NEWSLETTER_ANNEES years'"
else
  requete="WITH partis AS (DELETE FROM newsletter_abonnes WHERE desinscrit_le < now() - interval '$NEWSLETTER_ANNEES years' RETURNING 1) SELECT count(*) FROM partis"
fi
n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc "$requete" </dev/null)
echo "  lettre d'information : ${n:-0} désinscription(s) de plus de $NEWSLETTER_ANNEES ans"

# ── 2 bis. Demandes de démo du site public (migration 085) : trois ans ───────
#
# La durée écrite dans la politique de confidentialité. La table peut manquer
# sur un serveur où la migration n'est pas encore passée : on le dit, sans
# arrêter le reste de la purge.
if [ "$A_BLANC" = 1 ]; then
  requete="SELECT count(*) FROM demandes_demo WHERE recue_le < now() - interval '$DEMANDES_DEMO_ANNEES years'"
else
  requete="WITH parties AS (DELETE FROM demandes_demo WHERE recue_le < now() - interval '$DEMANDES_DEMO_ANNEES years' RETURNING 1) SELECT count(*) FROM parties"
fi
if n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc "$requete" </dev/null 2>/dev/null); then
  echo "  demandes de démo : ${n:-0} de plus de $DEMANDES_DEMO_ANNEES ans"
else
  echo "  demandes de démo : table absente (migration 085 non passée)"
fi

# ── 2 ter. Affiliation (migration 089) ───────────────────────────────────────
#
# Candidatures d'affiliés : trois ans après l'envoi, durée écrite dans la
# politique de confidentialité. (Le parrainage entre clients, retiré le
# 19/10/2026 sans qu'aucune invitation soit partie, n'a plus rien à purger :
# ses tables restent vides.)
if [ "$A_BLANC" = 1 ]; then
  requete="SELECT count(*) FROM candidatures_affilie WHERE recue_le < now() - interval '$CANDIDATURES_ANNEES years'"
else
  requete="WITH c AS (DELETE FROM candidatures_affilie WHERE recue_le < now() - interval '$CANDIDATURES_ANNEES years' RETURNING 1) SELECT count(*) FROM c"
fi
if n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc "$requete" </dev/null 2>/dev/null); then
  echo "  candidatures d'affiliés : ${n:-0} (plus de $CANDIDATURES_ANNEES ans)"
else
  echo "  affiliation : table absente (migration 089 non passée)"
fi

# ── 2 quater. Comptes NØDE CAD (migration 097) ──────────────────────────────
#
# Trois ans après la dernière preuve, le dernier téléchargement ou la fin du
# dernier abonnement (ou essai) NØDE IA (migration 098), durée écrite dans la
# politique de confidentialité : un abonné ne disparaît jamais en cours de route.
# Même tolérance que plus haut si la migration n'est pas encore passée.
if [ "$A_BLANC" = 1 ]; then
  requete="SELECT count(*) FROM node_cad_comptes WHERE GREATEST(verifie_le, COALESCE(dernier_le, verifie_le), COALESCE(abonnement_fin, verifie_le), COALESCE(essai_fin, verifie_le)) < now() - interval '$NODE_CAD_ANNEES years'"
else
  requete="WITH c AS (DELETE FROM node_cad_comptes WHERE GREATEST(verifie_le, COALESCE(dernier_le, verifie_le), COALESCE(abonnement_fin, verifie_le), COALESCE(essai_fin, verifie_le)) < now() - interval '$NODE_CAD_ANNEES years' RETURNING 1) SELECT count(*) FROM c"
fi
if n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc "$requete" </dev/null 2>/dev/null); then
  echo "  comptes NØDE CAD : ${n:-0} (inactifs depuis plus de $NODE_CAD_ANNEES ans)"
else
  echo "  comptes NØDE CAD : table absente (migration 097 non passée)"
fi

# ── 3. Conversations avec les assistants ─────────────────────────────────────
#
# Deux tables, même règle : `ia_conversations` (l'assistant de `/conversation`)
# et `atelier_conversations` (l'Atelier d'Autopilot). Les messages partent avec
# elles — la clé étrangère est en CASCADE, il n'y a donc rien à supprimer à part.
#
# Le critère est `maj_le`, l'horodatage du dernier message.
if [ "$EPINGLEES" = 1 ]; then
  sauf_epinglees=""
else
  sauf_epinglees="AND NOT epingle"
fi

for couple in "ia_conversations:$sauf_epinglees" "atelier_conversations:"; do
  table="${couple%%:*}"
  garde="${couple#*:}"
  ou="WHERE maj_le < now() - interval '$CONVERSATIONS_JOURS days' $garde"
  if [ "$A_BLANC" = 1 ]; then
    requete="SELECT count(*) FROM $table $ou"
  else
    requete="WITH partis AS (DELETE FROM $table $ou RETURNING 1) SELECT count(*) FROM partis"
  fi
  n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc "$requete" </dev/null)
  reste=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc \
    "SELECT count(*) FROM $table" </dev/null)
  echo "  $table : ${n:-0} de plus de $CONVERSATIONS_JOURS jours, ${reste:-0} conservée(s)"
done

if [ "$EPINGLEES" != 1 ]; then
  n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc \
    "SELECT count(*) FROM ia_conversations WHERE epingle AND maj_le < now() - interval '$CONVERSATIONS_JOURS days'" </dev/null)
  [ "${n:-0}" -gt 0 ] 2>/dev/null && echo "  (dont ${n} épinglée(s) épargnée(s) — EPINGLEES=1 pour les purger aussi)"
fi

# ── 3 bis. WhatsApp : la trace des messages, et les invitations échues ───────
#
# `whatsapp_messages` ne porte ni texte ni numéro : l'identifiant d'un message,
# sa date, son état de remise. Il sert au plafond du MOIS et à relier un état de
# remise à son message — rien de cela ne demande plus de trois mois.
#
# Une invitation n'a plus rien à dire un jour après son échéance, qu'elle ait
# servi ou non. Le launcher les retire déjà quand un Dirigeant en crée une
# autre ; ceci rattrape les entreprises qui n'en créent plus.
#
# ⚠️  Les deux tables n'existent que depuis la migration 069 : avant elle, on
#     passe sans erreur.
#
# ── 3 ter. La mesure d'audience et le parcours d'inscription ─────────────────
#
# Sept tables, une seule durée : celle que la politique de confidentialité
# annonce. `parcours_inscription` date ses lignes à la seconde (`created_at`),
# les six compteurs au jour (`temps_utilisation` depuis la migration 101,
# `audience_visiteurs` depuis la 102).
for couple in "whatsapp_messages:envoye_le < now() - interval '$WHATSAPP_JOURS days':de plus de $WHATSAPP_JOURS jours" \
              "whatsapp_invitations:expire_le < now() - interval '1 day':échue(s) depuis plus d'un jour" \
              "parcours_inscription:created_at < now() - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "inscription_refus:jour < current_date - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "audience_sources:jour < current_date - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "audience_publique:jour < current_date - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "vues_ecrans:jour < current_date - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "temps_utilisation:jour < current_date - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "audience_visiteurs:jour < current_date - interval '$MESURE_MOIS months':de plus de $MESURE_MOIS mois" \
              "positions_adresses:demandee_le < now() - interval '$POSITIONS_MOIS months':plus demandée(s) depuis $POSITIONS_MOIS mois" \
              "marches_suivis:COALESCE(limite, le) < now() - interval '$MARCHES_MOIS months':dont le marché est clos depuis plus de $MARCHES_MOIS mois" \
              "marches_vus:vu_le < now() - interval '$MARCHES_MOIS months':dont la personne n'est plus venue depuis $MARCHES_MOIS mois" \
              "mail_vus:vu_le < now() - interval '$MAIL_VUS_MOIS months':dont la personne n'a pas ouvert la boîte depuis $MAIL_VUS_MOIS mois" \
              "mail_lectures:le < now() - interval '$MAIL_VUS_MOIS months':dont le geste date de plus de $MAIL_VUS_MOIS mois" \
              "marches_fiches:COALESCE(echeance, CAST(ecrite_le AS date)) < current_date - interval '$FICHES_MOIS months':dont le marché est clos depuis plus de $FICHES_MOIS mois" \
              "rendez_vous:COALESCE(dernier_jour, jour) < current_date - interval '$RENDEZ_VOUS_JOURS days':passé(s) depuis plus de $RENDEZ_VOUS_JOURS jours" \
              "planning_creneaux:jour < current_date - interval '$PLANNING_MOIS months':passé(s) depuis plus de $PLANNING_MOIS mois" \
              "marches_pertinences:NOT EXISTS (SELECT 1 FROM marches_fiches f WHERE f.annonce = marches_pertinences.annonce):dont la fiche est partie"; do
  table="${couple%%:*}"
  reste="${couple#*:}"
  condition="${reste%%:*}"
  libelle="${reste#*:}"
  existe=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc \
    "SELECT to_regclass('public.$table') IS NOT NULL" </dev/null)
  if [ "$existe" != "t" ]; then
    echo "  $table : table absente (sa migration n'est pas passée), rien à purger"
    continue
  fi
  if [ "$A_BLANC" = 1 ]; then
    requete="SELECT count(*) FROM $table WHERE $condition"
  else
    requete="WITH partis AS (DELETE FROM $table WHERE $condition RETURNING 1) SELECT count(*) FROM partis"
  fi
  n=$(docker exec "$PG_CONTAINER" psql -U "$PG_SUPERUSER" -d "$PG_DATABASE" -tAc "$requete" </dev/null)
  echo "  $table : ${n:-0} $libelle"
done

# ── 4. Journaux de la plateforme d'agents (CRM) ──────────────────────────────
#
# `agent_logs` garde la CONSIGNE et la RÉPONSE de chaque appel d'agent : c'est
# une conversation, au même titre que les précédentes, et elle suit la même
# règle. `learning_runs` n'est qu'un compteur d'exécutions, mais il grossissait
# sans fin — 56 182 lignes le 18/09/2026 pour un produit à quatre clients.
#
# SQLite : le `VACUUM` rend l'espace au disque, sans quoi le fichier ne
# rétrécit jamais.
if docker ps --format '{{.Names}}' | grep -qx "$AGENT_CONTAINER"; then
  # ⚠️  PAS de `</dev/null` ici : la redirection l'emporterait sur le bloc
  #     ci-dessous, Python ne lirait rien, et la purge ne ferait rien — sans
  #     la moindre erreur. Relevé à l'essai à blanc du 18/09/2026.
  docker exec -i -e JOURS="$CONVERSATIONS_JOURS" -e A_BLANC="$A_BLANC" "$AGENT_CONTAINER" python3 - <<'PYEOF' || echo "  agents : purge impossible (base absente ?)"
import os, sqlite3

jours = int(os.environ["JOURS"])
a_blanc = os.environ.get("A_BLANC") == "1"
c = sqlite3.connect("/app/data/agent_platform.db")
borne = f"datetime('now', '-{jours} days')"

for table, colonne in (("agent_logs", "created_at"), ("learning_runs", "started_at")):
    try:
        n = c.execute(f"SELECT count(*) FROM [{table}] WHERE {colonne} < {borne}").fetchone()[0]
        if n and not a_blanc:
            c.execute(f"DELETE FROM [{table}] WHERE {colonne} < {borne}")
        reste = c.execute(f"SELECT count(*) FROM [{table}]").fetchone()[0]
        print(f"  {table} : {n} de plus de {jours} jours, {reste} conservée(s)")
    except sqlite3.Error as e:
        print(f"  {table} : {e}")

# Une session sans journal ne documente plus rien.
try:
    n = c.execute(
        "SELECT count(*) FROM agent_sessions WHERE id NOT IN (SELECT session_id FROM agent_logs WHERE session_id IS NOT NULL)"
    ).fetchone()[0]
    if n and not a_blanc:
        c.execute(
            "DELETE FROM agent_sessions WHERE id NOT IN (SELECT session_id FROM agent_logs WHERE session_id IS NOT NULL)"
        )
    print(f"  agent_sessions : {n} sans journal")
except sqlite3.Error as e:
    print(f"  agent_sessions : {e}")

if not a_blanc:
    c.commit()
    c.execute("VACUUM")
c.close()
PYEOF
else
  echo "  agents : conteneur $AGENT_CONTAINER absent, rien à purger"
fi
