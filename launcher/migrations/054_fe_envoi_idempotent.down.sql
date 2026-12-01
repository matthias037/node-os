-- Retour arrière.
--
-- ⚠️  `id_plateforme` redevient obligatoire : les lignes d'un envoi en cours
--     (identifiant encore inconnu) ne peuvent pas rester. On les SUPPRIME, ce
--     qui est le bon choix ici — une ligne sans identifiant ne documente rien
--     chez la plateforme, et sa disparition rend simplement l'envoi possible à
--     nouveau. Une facture réellement déposée, elle, a son identifiant et reste.

DROP INDEX IF EXISTS fe_factures_a_reconcilier;

DELETE FROM fe_factures WHERE id_plateforme IS NULL;

ALTER TABLE fe_factures ALTER COLUMN id_plateforme SET NOT NULL;

ALTER TABLE fe_connexions DROP COLUMN IF EXISTS synchro_debutee_le;
ALTER TABLE fe_etats_oauth DROP COLUMN IF EXISTS empreinte_navigateur;

