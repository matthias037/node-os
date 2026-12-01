-- ═════════════════════════════════════════════════════════════════════════════
-- 004 — Index tenant_id sur les tables d'amorçage
--
-- Les trois index de résolution (user_directory, invitation_lookup,
-- stripe_customer_lookup) sont interrogés par leur clé primaire dans les chemins
-- chauds — e-mail, jeton, identifiant client Stripe. Mais leurs triggers de
-- nettoyage suppriment PAR tenant_id :
--
--   DELETE FROM stripe_customer_lookup WHERE tenant_id = OLD.id
--   DELETE FROM user_directory WHERE user_id = OLD.id
--
-- Sans index, ces suppressions font un balayage complet à chaque résiliation de
-- tenant. Ajouté aussi pour satisfaire la règle « un index sur chaque colonne
-- tenant_id », que scripts/phase1-check.mjs vérifie désormais.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE INDEX user_directory_tenant_idx          ON user_directory (tenant_id);
CREATE INDEX user_directory_user_idx            ON user_directory (user_id);
CREATE INDEX invitation_lookup_tenant_idx       ON invitation_lookup (tenant_id);
CREATE INDEX stripe_customer_lookup_tenant_idx  ON stripe_customer_lookup (tenant_id);
CREATE INDEX stripe_events_tenant_idx           ON stripe_events (tenant_id);
