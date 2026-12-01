-- ═════════════════════════════════════════════════════════════════════════════
-- 008 — Forfait souhaité à l'inscription
--
-- ── Pourquoi mémoriser une intention ─────────────────────────────────────────
--
-- Le tunnel demande le forfait, mais un tenant démarre TOUJOURS en `freemium` :
-- aucun plan payant ne peut être accordé sans paiement confirmé par Stripe.
-- L'intention se perdait donc entre l'écran et la base.
--
-- La conserver sert à trois choses :
--   • dire honnêtement à l'utilisateur « votre espace démarre en Freemium, le
--     Starter s'activera au paiement », au lieu de laisser croire qu'il a
--     souscrit ;
--   • pré-sélectionner le bon tarif à l'ouverture du paiement ;
--   • mesurer l'écart entre forfait souhaité et forfait payé.
--
-- ⚠️  Cette colonne n'accorde AUCUN droit. Le forfait effectif reste `plan`,
--     écrit uniquement par le webhook Stripe.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE tenants
  ADD COLUMN requested_plan VARCHAR(32)
    CHECK (requested_plan IN ('freemium', 'starter', 'pro_business', 'enterprise'));

COMMENT ON COLUMN tenants.requested_plan IS
  'Forfait choisi au tunnel d''inscription. INTENTION seulement — n''accorde '
  'aucun droit. Le forfait effectif est `plan`, écrit par le webhook Stripe.';
