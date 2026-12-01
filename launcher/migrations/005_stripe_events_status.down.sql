-- Annulation de 005.
--
-- ⚠️  Fait régresser l'idempotence : sans la colonne `status`, un événement
--     échoué en cours de traitement redeviendra indistinguable d'un événement
--     réussi, et son rejeu par Stripe sera ignoré.
REVOKE UPDATE ON stripe_events FROM nodeos_app;

DROP INDEX IF EXISTS stripe_events_status_idx;

ALTER TABLE stripe_events
  DROP COLUMN IF EXISTS last_error,
  DROP COLUMN IF EXISTS attempts,
  DROP COLUMN IF EXISTS status;
