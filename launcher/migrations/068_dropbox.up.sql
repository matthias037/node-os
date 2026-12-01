-- ═════════════════════════════════════════════════════════════════════════════
-- 068 — Dropbox, troisième stockage du rangement des documents.
--
-- ── Ce que c'est ─────────────────────────────────────────────────────────────
--
-- Le rangement (migration 065) dépose le PDF de chaque devis et de chaque
-- facture validés dans le Google Drive ou le OneDrive du Dirigeant. « Dropbox »
-- figurait sous « Pas encore ». Il s'y range désormais aussi : le Dirigeant
-- relie son Dropbox, et NØDE OS dépose dans le dossier que Dropbox lui réserve
-- (`lib/dropbox`).
--
-- ── Ce qui change en base : presque rien ─────────────────────────────────────
--
-- Le compte relié a son fournisseur en ÉNUMÉRATION (migration 061 : « un
-- fournisseur de plus demande du code, donc une migration ne coûte rien de
-- plus — et elle empêche d'enregistrer un compte que rien ne sait servir »).
-- Elle reçoit « dropbox ». Le rangement, lui, désigne son compte par son
-- identifiant : il n'a rien à apprendre.
--
-- ── Un compte Dropbox ne sert QU'AU rangement ────────────────────────────────
--
-- Ni agenda, ni rendez-vous, ni contacts, ni courrier : ces usages n'existent
-- que chez Microsoft et Google. Le code le tient par ses types
-- (`lib/comptes-relies/fournisseurs.ts`) ; la base le tient ici, sur l'état
-- d'une liaison — c'est lui qui dit, au retour, pour quoi le compte est relié.
-- ═════════════════════════════════════════════════════════════════════════════

-- ⚠️  Sans « IF EXISTS », et c'est voulu : si la contrainte ne portait pas ce
--     nom, la retirer « si elle existe » ne retirerait rien, la nouvelle
--     s'ajouterait à côté, et l'ancienne continuerait de refuser Dropbox — sans
--     qu'aucune erreur le dise. Ici, un nom inattendu arrête la migration.
ALTER TABLE comptes_relies DROP CONSTRAINT comptes_relies_fournisseur_check;
ALTER TABLE comptes_relies
  ADD CONSTRAINT comptes_relies_fournisseur_check
  CHECK (fournisseur IN ('microsoft', 'google', 'dropbox'));

-- Une liaison ouverte chez Dropbox ne peut l'être que pour le rangement.
ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_dropbox_fichiers
  CHECK (fournisseur <> 'dropbox' OR usage = 'fichiers');
