-- 089 (retour) — parrainage et affiliation.
--
-- ⚠️  Ce qui est perdu : les candidatures d'affiliés et le suivi des
--     parrainages. Les avoirs déjà posés restent chez Stripe (solde des
--     clients) : ils ne sont pas repris.
DROP TABLE IF EXISTS parrainage_lookup;
DROP TABLE IF EXISTS parrainages;
DROP TABLE IF EXISTS candidatures_affilie;
