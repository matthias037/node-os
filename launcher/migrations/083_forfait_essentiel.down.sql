-- Retour avant 083. ⚠️  Échoue tant qu'une entreprise est en `essentiel` ou
-- `en_attente` : la contrainte d'origine les refuse. Les ramener d'abord à un
-- forfait d'avant (par la route du forfait accordé), jamais en les supprimant.

ALTER TABLE tenants DROP COLUMN gratuit_garanti;

ALTER TABLE tenants DROP CONSTRAINT tenants_requested_plan_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_requested_plan_check
  CHECK (requested_plan IN ('freemium', 'starter', 'pro_business', 'enterprise'));

ALTER TABLE tenants ALTER COLUMN plan SET DEFAULT 'freemium';
ALTER TABLE tenants DROP CONSTRAINT tenants_plan_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_check
  CHECK (plan IN ('freemium', 'starter', 'pro_business', 'enterprise'));
