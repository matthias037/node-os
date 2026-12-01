-- Retour arrière.
--
-- Plus aucun message ne part sur WhatsApp. Ce qui a DÉJÀ été reçu sur les
-- téléphones y reste : rien ne le retire.

-- Les invitations, les empreintes et le journal n'ont plus d'objet.
DROP TABLE IF EXISTS whatsapp_messages;
DROP TABLE IF EXISTS whatsapp_destinataires;
DROP TABLE IF EXISTS whatsapp_invitations;

ALTER TABLE connecteurs_canaux DROP CONSTRAINT IF EXISTS connecteurs_canaux_whatsapp_sans_cle;

-- ⚠️  AVANT de remettre l'énumération d'origine : un canal WhatsApp encore
--     enregistré la ferait échouer.
--
-- ⚠️  Cette suppression ne voit que ce que le cloisonnement par entreprise
--     laisse voir au rôle de migration — c'est-à-dire RIEN :
--     `connecteurs_canaux` est sous cloisonnement forcé, et une migration ne se
--     place dans aucune entreprise. La contrainte posée juste après, elle, est
--     vérifiée sur TOUTES les lignes : s'il reste un canal WhatsApp, le retour
--     arrière ÉCHOUE ici, en entier, au lieu de le laisser en plan (même dessin
--     que les retours arrière des 062, 067 et 068). Il faut alors les supprimer
--     d'abord, sous le rôle d'amorçage, puis relancer :
--
--       docker exec node-os-postgres psql -U nodeos_bootstrap -d nodeos -c \
--         "DELETE FROM connecteurs_canaux WHERE genre = 'whatsapp'"
--
--     Les personnes ne sont prévenues de rien : elles cessent seulement de
--     recevoir.
DELETE FROM connecteurs_canaux WHERE genre = 'whatsapp';
ALTER TABLE connecteurs_canaux DROP CONSTRAINT connecteurs_canaux_genre_check;
ALTER TABLE connecteurs_canaux
  ADD CONSTRAINT connecteurs_canaux_genre_check
  CHECK (genre IN ('slack', 'discord', 'google_chat', 'teams', 'webhook'));

ALTER TABLE connecteurs_canaux DROP CONSTRAINT IF EXISTS connecteurs_canaux_id_tenant_key;
