-- Retour arrière.
--
-- Plus aucune boîte Microsoft 365 n'est relevée. Les messages DÉJÀ copiés
-- restent chez Frappe, sur les boîtes où ils sont arrivés : rien ne les retire.
DROP TABLE IF EXISTS mail_releves_microsoft;

-- ⚠️  AVANT de remettre la contrainte : une boîte Microsoft 365 encore marquée
--     « entrante » la ferait échouer. Elles redeviennent des boîtes d'envoi.
--
-- ⚠️  Cette mise à jour ne voit que ce que le cloisonnement par entreprise
--     laisse voir au rôle de migration — c'est-à-dire RIEN : `mail_boites` est
--     sous cloisonnement forcé, et une migration ne se place dans aucune
--     entreprise. La contrainte posée juste après, elle, est vérifiée sur
--     TOUTES les lignes : s'il reste une boîte Microsoft 365 relevée, le retour
--     arrière ÉCHOUE ici, en entier, au lieu de la laisser en plan (même dessin
--     que le retour arrière de la 062). Il faut alors les éteindre d'abord,
--     sous le rôle d'amorçage, puis relancer :
--
--       docker exec node-os-postgres psql -U nodeos_bootstrap -d nodeos -c \
--         "UPDATE mail_boites SET entrant = false WHERE transport = 'microsoft' AND entrant"
UPDATE mail_boites SET entrant = false WHERE transport = 'microsoft' AND entrant;
ALTER TABLE mail_boites DROP CONSTRAINT IF EXISTS mail_boites_microsoft_coherent;
ALTER TABLE mail_boites
  ADD CONSTRAINT mail_boites_microsoft_coherent
  CHECK (
    transport <> 'microsoft'
    OR (portee = 'personnelle' AND proprietaire IS NOT NULL AND NOT entrant)
  );

-- Les liaisons « reception » en cours ne valent plus rien sans la table.
DELETE FROM comptes_relies_etats WHERE usage = 'reception';
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier', 'contacts', 'fichiers', 'rendezvous'));
