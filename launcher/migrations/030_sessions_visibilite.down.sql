DROP INDEX IF EXISTS ia_sessions_stats_idx;
ALTER TABLE ia_sessions DROP CONSTRAINT IF EXISTS ia_sessions_sujet_fk;
ALTER TABLE ia_sessions DROP COLUMN IF EXISTS sujet_user_id;
ALTER TABLE ia_sessions DROP COLUMN IF EXISTS visibilite;
ALTER TABLE tenants
  DROP COLUMN IF EXISTS sessions_visibilite_reunion,
  DROP COLUMN IF EXISTS sessions_visibilite_entretien,
  DROP COLUMN IF EXISTS sessions_visibilite_audit,
  DROP COLUMN IF EXISTS sessions_visibilite_imposee;
DROP TYPE IF EXISTS ia_session_visibilite;
