-- ═════════════════════════════════════════════════════════════════════════════
-- 005 — État de traitement des événements Stripe
--
-- ── Le défaut corrigé ────────────────────────────────────────────────────────
--
-- L'idempotence reposait sur la seule présence de la ligne : insérée, l'événement
-- était considéré comme traité. Deux conséquences observées en test :
--
--   1. un échec EN COURS de traitement laissait la ligne en place, donc le rejeu
--      de Stripe était rejeté comme doublon — l'événement n'était jamais rattrapé ;
--   2. la tentative de libération (`DELETE`) ne pouvait pas fonctionner : le rôle
--      applicatif n'a pas le droit DELETE sur cette table.
--
-- Vécu en conditions réelles : un `checkout.session.completed` avait correctement
-- appliqué le forfait, puis échoué sur une écriture accessoire. Le webhook
-- renvoyait 500 (donc « à rejouer » pour Stripe) alors que le rejeu était
-- condamné à être ignoré.
--
-- ── Le mécanisme retenu ──────────────────────────────────────────────────────
--
-- Seul `status = 'done'` vaut « déjà traité ». Une ligne restée en `processing`
-- est reprise au rejeu suivant. L'idempotence porte donc sur le SUCCÈS, pas sur
-- la réception.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE stripe_events
  ADD COLUMN status     VARCHAR(32) NOT NULL DEFAULT 'done'
                          CHECK (status IN ('processing', 'done')),
  ADD COLUMN attempts   INTEGER NOT NULL DEFAULT 1 CHECK (attempts >= 0),
  ADD COLUMN last_error TEXT;

-- Les lignes déjà présentes proviennent de l'ancien mécanisme, où l'existence
-- valait succès : le défaut `'done'` ci-dessus préserve donc leur sémantique.

CREATE INDEX stripe_events_status_idx ON stripe_events (status)
  WHERE status = 'processing';

-- Nécessaire pour marquer le succès et incrémenter le compteur de tentatives.
-- DELETE reste volontairement exclu : un événement reçu ne doit pas pouvoir
-- disparaître du registre.
GRANT UPDATE ON stripe_events TO nodeos_app;
