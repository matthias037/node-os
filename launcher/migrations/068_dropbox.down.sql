-- Retour arrière.
--
-- Plus aucun compte Dropbox ne peut être relié. Les fichiers DÉJÀ déposés sont
-- dans le Dropbox des personnes, et y restent : rien ne les retire.

-- Les liaisons en cours chez Dropbox ne valent plus rien.
DELETE FROM comptes_relies_etats WHERE fournisseur = 'dropbox';
ALTER TABLE comptes_relies_etats DROP CONSTRAINT IF EXISTS comptes_relies_etats_dropbox_fichiers;

-- ⚠️  AVANT de remettre l'énumération d'origine : un compte Dropbox encore
--     relié la ferait échouer. Le rangement qu'il portait part avec lui
--     (cascade, migration 065).
--
-- ⚠️  Cette suppression ne voit que ce que le cloisonnement par entreprise
--     laisse voir au rôle de migration — c'est-à-dire RIEN : `comptes_relies`
--     est sous cloisonnement forcé, et une migration ne se place dans aucune
--     entreprise. La contrainte posée juste après, elle, est vérifiée sur
--     TOUTES les lignes : s'il reste un compte Dropbox, le retour arrière
--     ÉCHOUE ici, en entier, au lieu de le laisser en plan (même dessin que
--     les retours arrière des 062 et 067). Il faut alors les supprimer d'abord,
--     sous le rôle d'amorçage, puis relancer :
--
--       docker exec node-os-postgres psql -U nodeos_bootstrap -d nodeos -c \
--         "DELETE FROM comptes_relies WHERE fournisseur = 'dropbox'"
--
--     Cette suppression détruit NOS jetons ; elle ne révoque rien chez Dropbox.
--     Chaque personne peut retirer NØDE OS de ses applications reliées
--     (dropbox.com/account/connected_apps).
DELETE FROM comptes_relies WHERE fournisseur = 'dropbox';
ALTER TABLE comptes_relies DROP CONSTRAINT comptes_relies_fournisseur_check;
ALTER TABLE comptes_relies
  ADD CONSTRAINT comptes_relies_fournisseur_check
  CHECK (fournisseur IN ('microsoft', 'google'));
