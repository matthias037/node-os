-- ════════════════════════════════════════════════════════════════════════════
-- Messagerie : une boîte Microsoft 365, en envoi, par le compte relié
-- ════════════════════════════════════════════════════════════════════════════
--
-- Microsoft a retiré l'authentification par mot de passe de ses boîtes : ni
-- l'IMAP ni le SMTP de la messagerie n'y entrent plus. Une entreprise sous
-- Microsoft 365 ne pouvait donc envoyer ni devis, ni facture, ni relance depuis
-- NØDE OS (« la plupart des entreprises sont sur Office 365 », 06/10/2026).
--
-- Une boîte peut désormais partir par l'API de Microsoft, avec le jeton que la
-- personne a donné en reliant son compte (migration 061). Frappe n'envoie
-- alors rien : le launcher compose le message, le remet à Microsoft, et
-- l'enregistre chez Frappe comme n'importe quel message envoyé.
--
-- ── Ce que la base tient, et que le code ne doit pas avoir à se rappeler ───
--
--   • une boîte « microsoft » est celle d'UNE personne : c'est SON jeton qui
--     envoie. Une boîte partagée (contact@) demande chez Microsoft un droit
--     d'« envoyer en tant que », que nous ne demandons pas ;
--   • elle n'est PAS relevée : nous ne demandons que le droit d'envoyer. Une
--     boîte marquée « entrante » ferait attendre des réponses qui n'arriveront
--     jamais dans NØDE OS.
--
-- Aucun secret n'entre ici : le jeton vit dans `comptes_relies`, chiffré.

ALTER TABLE mail_boites
  ADD COLUMN IF NOT EXISTS transport varchar(16) NOT NULL DEFAULT 'frappe';

ALTER TABLE mail_boites
  ADD CONSTRAINT mail_boites_transport_check
  CHECK (transport IN ('frappe', 'microsoft'));

ALTER TABLE mail_boites
  ADD CONSTRAINT mail_boites_microsoft_coherent
  CHECK (
    transport <> 'microsoft'
    OR (portee = 'personnelle' AND proprietaire IS NOT NULL AND NOT entrant)
  );

COMMENT ON COLUMN mail_boites.transport IS
  'Par où part un message : « frappe » (SMTP du compte Frappe) ou « microsoft » (API Microsoft, jeton du propriétaire dans comptes_relies).';

-- ─────────────────────────────────────────────────────────────────────────
-- Pour quoi une liaison a été demandée
-- ─────────────────────────────────────────────────────────────────────────
--
-- Le même parcours relie un compte pour son agenda ou pour sa boîte. Au
-- retour, il faut savoir lequel : où ramener la personne, et quoi mettre en
-- service. L'usage est noté avec l'état — jamais lu dans l'adresse de retour,
-- qu'un tiers peut écrire.

ALTER TABLE comptes_relies_etats
  ADD COLUMN IF NOT EXISTS usage varchar(16) NOT NULL DEFAULT 'agenda';

ALTER TABLE comptes_relies_etats
  ADD CONSTRAINT comptes_relies_etats_usage_check
  CHECK (usage IN ('agenda', 'courrier'));

-- ─────────────────────────────────────────────────────────────────────────
-- Ce que l'administrateur a approuvé
-- ─────────────────────────────────────────────────────────────────────────
--
-- L'approbation notée par la migration 061 ne disait pas POUR QUOI. Avec une
-- seconde fonction, « approuvé le 3 » peut vouloir dire « pour l'agenda, avant
-- que l'envoi d'e-mails existe » : l'écran de la messagerie annoncerait à tort
-- que plus rien n'est à approuver. Les fonctions approuvées sont notées avec.
--
-- Toujours une INFORMATION pour l'écran, jamais une autorisation.

ALTER TABLE comptes_relies_approbations
  ADD COLUMN IF NOT EXISTS usages text[] NOT NULL DEFAULT '{agenda}';
