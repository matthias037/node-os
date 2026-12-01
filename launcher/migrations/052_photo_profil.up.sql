-- 052 — La photo de profil.
--
-- ── Pourquoi dans PostgreSQL, et pas dans Frappe ni sur disque ──────────────
--
-- Une photo de profil est petite (redimensionnée dans le navigateur à 256 px,
-- quelques dizaines de kilo-octets) et personnelle. La stocker ICI :
--
--   • la cloisonne par la RLS de `users`, comme le reste de l'identité ;
--   • l'emporte dans la sauvegarde chiffrée avec la base, sans volume à part ;
--   • évite un fichier public chez Frappe (`/files/…`), lisible par quiconque
--     en connaît l'adresse, et un second endroit à nettoyer au départ.
--
-- `avatar_modifie_le` sert de version : l'adresse de l'image la porte, le
-- navigateur garde donc l'ancienne en cache jusqu'au prochain changement.

ALTER TABLE users
  ADD COLUMN avatar            bytea,
  ADD COLUMN avatar_type       varchar(32),
  ADD COLUMN avatar_modifie_le timestamptz;
