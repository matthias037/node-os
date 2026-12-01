DROP TRIGGER IF EXISTS trg_sync_credits_annuels_lookup ON tenants;
DROP FUNCTION IF EXISTS sync_credits_annuels_lookup();
DROP TABLE IF EXISTS credits_annuels_lookup;

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_billing_interval_check;

ALTER TABLE tenants
  DROP COLUMN IF EXISTS credits_renewed_at,
  DROP COLUMN IF EXISTS billing_interval;
