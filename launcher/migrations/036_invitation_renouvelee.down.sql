-- Retour à la version qui ne nettoie pas le jeton remplacé.
--
-- ⚠️  Rejouer ce retour REMET le défaut : chaque renouvellement d'invitation
--     laissera de nouveau une ligne morte dans `invitation_lookup`. Les lignes
--     déjà supprimées par la migration aller ne sont pas restaurées — elles ne
--     résolvaient plus rien.
CREATE OR REPLACE FUNCTION sync_invitation_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM invitation_lookup WHERE token = OLD.token;
    RETURN OLD;
  END IF;

  IF NEW.accepted_at IS NOT NULL THEN
    DELETE FROM invitation_lookup WHERE token = NEW.token;
    RETURN NEW;
  END IF;

  INSERT INTO invitation_lookup (token, tenant_id)
  VALUES (NEW.token, NEW.tenant_id)
  ON CONFLICT (token) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;

  RETURN NEW;
END
$$;
