-- Retour arrière.
--
-- ⚠️  Les boîtes Microsoft sont SUPPRIMÉES : sans la colonne, elles
--     deviendraient des boîtes ordinaires adossées à un compte Frappe qui
--     n'envoie rien — chaque envoi échouerait sans dire pourquoi. Rien d'autre
--     n'est perdu que le réglage : les messages envoyés restent chez Frappe.
--
-- ⚠️  La suppression ne voit que ce que le cloisonnement par entreprise laisse
--     voir au rôle de migration. La contrainte posée juste après, elle, est
--     vérifiée sur TOUTES les lignes : s'il reste une boîte Microsoft, le
--     retour arrière ÉCHOUE ici au lieu de la laisser en plan.
DELETE FROM mail_boites WHERE transport = 'microsoft';
ALTER TABLE mail_boites
  ADD CONSTRAINT mail_boites_aucune_microsoft CHECK (transport <> 'microsoft');

ALTER TABLE mail_boites DROP CONSTRAINT IF EXISTS mail_boites_aucune_microsoft;
ALTER TABLE mail_boites DROP CONSTRAINT IF EXISTS mail_boites_microsoft_coherent;
ALTER TABLE mail_boites DROP CONSTRAINT IF EXISTS mail_boites_transport_check;
ALTER TABLE mail_boites DROP COLUMN IF EXISTS transport;

ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_usage_check;
ALTER TABLE comptes_relies_etats DROP COLUMN IF EXISTS usage;

ALTER TABLE comptes_relies_approbations DROP COLUMN IF EXISTS usages;
