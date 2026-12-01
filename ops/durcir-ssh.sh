#!/bin/bash
#
# ═══════════════════════════════════════════════════════════════════════════
# Ferme la connexion SSH par mot de passe au serveur — sans s'enfermer dehors
# ═══════════════════════════════════════════════════════════════════════════
#
#   ./ops/durcir-ssh.sh                ferme la porte, puis vérifie
#   VERIFIER=1 ./ops/durcir-ssh.sh     montre l'état, ne modifie rien
#
# ── Pourquoi ────────────────────────────────────────────────────────────────
#
# Relevé le 15/09/2026 : le serveur acceptait root par mot de passe
# (`PasswordAuthentication yes`, `PermitRootLogin yes`), avec 1 013 tentatives
# de robots en quatre semaines — et ce mot de passe avait circulé en clair dans
# une conversation. Les connexions légitimes se font toutes par clé : 112 sur
# les sept derniers jours, zéro par mot de passe.
#
# ── Le piège de ce serveur ──────────────────────────────────────────────────
#
# Son `sshd_config` ne contient AUCUNE ligne `Include` : les fichiers de
# `sshd_config.d/` ne sont pas lus. Y déposer un réglage — le geste habituel —
# n'aurait rien changé, et sans la moindre erreur. Ce script écrit donc dans
# `sshd_config` lui-même, EN TÊTE (sshd retient la première valeur rencontrée),
# commente les anciennes lignes au lieu de les effacer, et fait de même dans
# `sshd_config.d/` pour le jour où un `Include` y reviendrait.
#
# ── Pourquoi on ne peut pas s'enfermer dehors ───────────────────────────────
#
#   1. la connexion par CLÉ est éprouvée d'abord ; sans elle, rien ne bouge ;
#   2. la configuration est validée par `sshd -t` ; refusée, l'ancienne revient ;
#   3. le rechargement ne coupe pas les sessions ouvertes ;
#   4. une connexion NEUVE par clé est éprouvée après coup, et le serveur ne
#      doit plus annoncer que `publickey`.
#
# En dernier recours, la console du navigateur de hPanel reste ouverte : elle
# ne passe pas par SSH.
#
# ⚠️  Ensuite, changer le mot de passe root dans hPanel. Il ne sert plus à SSH,
#     mais il ouvre toujours cette console.

set -euo pipefail

VPS="${VPS:-root@IP_DU_SERVEUR}"
CLE_VPS="${CLE_VPS:-$HOME/.ssh/cle_serveur}"
SSH_OPTS=(-i "$CLE_VPS" -o BatchMode=yes -o IPQoS=none -o ConnectTimeout=15)
VERIFIER="${VERIFIER:-0}"

# Ce que le serveur PROPOSE à un client venu sans clé : vu de dehors, la seule
# preuve que le mot de passe n'est plus accepté.
methodes_annoncees() {
  ssh -v -o PubkeyAuthentication=no -o BatchMode=yes -o IPQoS=none -o ConnectTimeout=15 \
      "$VPS" true 2>&1 \
    | grep -m1 "Authentications that can continue" \
    | sed 's/.*continue: //' || true
}

echo
echo "  ── Connexion SSH au serveur ${VPS} ──"
echo
echo "     le serveur accepte aujourd'hui : $(methodes_annoncees)"
echo

printf "  1. Connexion par clé… "
if ! ssh "${SSH_OPTS[@]}" -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no \
     "$VPS" true 2>/dev/null; then
  echo "ÉCHEC"
  echo
  echo "  ✘ La clé $CLE_VPS n'ouvre pas le serveur. Couper le mot de passe"
  echo "    maintenant vous enfermerait dehors : rien n'a été modifié."
  exit 1
fi
echo "OK"

if [ "$VERIFIER" = "1" ]; then
  echo
  echo "     réglages en vigueur :"
  ssh -n "${SSH_OPTS[@]}" "$VPS" \
    'sshd -T 2>/dev/null | grep -E "^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) " | sed "s/^/       /"'
  echo
  echo "  (VERIFIER=1 : rien n'a été modifié)"
  exit 0
fi

echo "  2. Modification sur le serveur…"
# Programme distant lu sur l'entrée standard : aucune de ses commandes ne lit
# stdin, il ne peut donc pas s'avaler lui-même.
ssh "${SSH_OPTS[@]}" "$VPS" 'bash -s' <<'DISTANT'
set -euo pipefail
CONF=/etc/ssh/sshd_config
EFFECTIF() { sshd -T 2>/dev/null | grep -E "^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) "; }

if grep -q "^# ── NØDE OS : connexion par clé seulement" "$CONF" \
   && EFFECTIF | grep -q "^passwordauthentication no"; then
  echo "     déjà fait lors d'un passage précédent :"
  EFFECTIF | sed "s/^/       /"
  exit 0
fi

MARQUE="avant-durcissement-$(date +%Y%m%d-%H%M%S)"
cp -p "$CONF" "$CONF.$MARQUE"
DROPINS=$(ls /etc/ssh/sshd_config.d/*.conf 2>/dev/null || true)
for f in $DROPINS; do cp -p "$f" "$f.$MARQUE"; done

remettre() {
  cp -p "$CONF.$MARQUE" "$CONF"
  for f in $DROPINS; do cp -p "$f.$MARQUE" "$f"; done
}

# Les anciennes valeurs sont COMMENTÉES, jamais effacées : on doit pouvoir
# relire ce qui était en place.
MOTIF="^[[:space:]]*(PasswordAuthentication|KbdInteractiveAuthentication|ChallengeResponseAuthentication|PermitRootLogin)[[:space:]]"
sed -i -E "s/$MOTIF/# (ops durcir-ssh) &/I" "$CONF" $DROPINS

ENTETE="# ── NØDE OS : connexion par clé seulement (ops/durcir-ssh.sh) ──
# En tête du fichier : sshd retient la PREMIÈRE valeur rencontrée.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
"
{ printf "%s\n" "$ENTETE"; cat "$CONF"; } > "$CONF.nouveau"
chmod --reference="$CONF" "$CONF.nouveau"
mv "$CONF.nouveau" "$CONF"

if ! ERREUR=$(sshd -t 2>&1); then
  remettre
  echo "     ✘ configuration refusée par sshd -t — l ancienne est remise :"
  printf "%s\n" "$ERREUR" | sed "s/^/       /"
  exit 1
fi

VALEURS=$(EFFECTIF)
if ! printf "%s\n" "$VALEURS" | grep -q "^passwordauthentication no" \
   || ! printf "%s\n" "$VALEURS" | grep -qE "^permitrootlogin (without-password|prohibit-password)"; then
  remettre
  echo "     ✘ les valeurs en vigueur ne sont pas celles attendues — l ancienne configuration est remise :"
  printf "%s\n" "$VALEURS" | sed "s/^/       /"
  exit 1
fi
printf "%s\n" "$VALEURS" | sed "s/^/       /"

systemctl reload ssh.service 2>/dev/null || systemctl restart ssh.service
echo "     ✓ rechargé — les sessions ouvertes ne sont pas coupées"
echo "     (ancienne configuration gardée : $CONF.$MARQUE)"
DISTANT

sleep 2
printf "  3. Nouvelle connexion par clé… "
if ! ssh "${SSH_OPTS[@]}" "$VPS" true 2>/dev/null; then
  echo "ÉCHEC"
  echo
  echo "  ✘ La clé n'ouvre plus le serveur. Ouvrez la console du navigateur dans"
  echo "    hPanel, puis remettez l'ancienne configuration :"
  echo "       cp /etc/ssh/sshd_config.avant-durcissement-* /etc/ssh/sshd_config"
  echo "       systemctl restart ssh"
  exit 1
fi
echo "OK"

APRES=$(methodes_annoncees)
echo "     le serveur accepte désormais : $APRES"
echo
if [ "$APRES" = "publickey" ]; then
  echo "  ✔ Porte fermée : seules les clés ouvrent le serveur."
else
  echo "  ✘ Le serveur annonce encore « $APRES » — à examiner avant d'aller plus loin."
  exit 1
fi
echo
echo "  Reste à faire, dans hPanel : changer le mot de passe root. Il ne sert plus"
echo "  à SSH, mais il ouvre toujours la console du navigateur."
echo
