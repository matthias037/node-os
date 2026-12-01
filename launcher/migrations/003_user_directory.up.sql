-- ═════════════════════════════════════════════════════════════════════════════
-- 003 — Index de résolution e-mail → tenant
--
-- ── Le problème d'amorçage de la session ─────────────────────────────────────
--
-- La session vient de Frappe et ne fournit qu'une adresse e-mail. Pour charger
-- l'utilisateur il faut interroger `users`… mais `users` est protégé par RLS, et
-- la policy exige de connaître le tenant. Or c'est précisément ce qu'on cherche.
--
-- Une lecture sans contexte renverrait 0 ligne (comportement voulu de la RLS),
-- donc aucune session ne pourrait jamais s'ouvrir.
--
-- ── Pourquoi une table dédiée, et pas un contournement ───────────────────────
--
-- Les échappatoires habituelles ne fonctionnent pas ici :
--   • une fonction SECURITY DEFINER s'exécuterait avec les droits de
--     nodeos_owner, lui aussi soumis à FORCE ROW LEVEL SECURITY ;
--   • donner BYPASSRLS à un rôle applicatif rouvrirait le contournement pour
--     TOUTES les tables, ce que la migration 001 interdit explicitement.
--
-- D'où cet index minimal, sans RLS, qui ne contient que la correspondance
-- nécessaire à l'amorçage : e-mail → (user_id, tenant_id). Aucune donnée
-- métier, aucun crédit, aucun rôle applicatif. La réponse à « que peut-on lire
-- hors contexte de tenant ? » devient donc : exactement cette table, et rien
-- d'autre.
--
-- Une fois le tenant connu, tout le reste passe par la RLS normalement.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE user_directory (
  email     VARCHAR(255) PRIMARY KEY,
  user_id   UUID NOT NULL,
  tenant_id UUID NOT NULL
);

COMMENT ON TABLE user_directory IS
  'Index d''amorçage de session (e-mail → tenant). Volontairement SANS RLS : '
  'c''est la seule table lisible hors contexte de tenant. Maintenue par trigger '
  'sur `users` — ne jamais écrire dedans directement.';

-- Lecture seule pour l'application : la table est alimentée par le trigger, en
-- SECURITY DEFINER. Retirer INSERT/UPDATE évite qu'un chemin applicatif ne
-- désynchronise l'index.
GRANT SELECT ON user_directory TO nodeos_app;

-- ── Synchronisation depuis `users` ───────────────────────────────────────────
-- SECURITY DEFINER : le trigger s'exécute avec les droits du propriétaire, qui
-- seul peut écrire dans l'index.
CREATE OR REPLACE FUNCTION sync_user_directory() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM user_directory WHERE user_id = OLD.id;
    RETURN OLD;
  END IF;

  INSERT INTO user_directory (email, user_id, tenant_id)
  VALUES (LOWER(NEW.email), NEW.id, NEW.tenant_id)
  ON CONFLICT (email) DO UPDATE
    SET user_id = EXCLUDED.user_id,
        tenant_id = EXCLUDED.tenant_id;

  -- Changement d'adresse : retirer l'ancienne entrée, sinon l'index accumule
  -- des correspondances mortes qui resteraient résolvables.
  IF TG_OP = 'UPDATE' AND LOWER(OLD.email) <> LOWER(NEW.email) THEN
    DELETE FROM user_directory WHERE email = LOWER(OLD.email);
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER users_sync_directory
  AFTER INSERT OR UPDATE OR DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION sync_user_directory();

-- Rattrapage des lignes déjà présentes (base non vide au moment de la migration).
INSERT INTO user_directory (email, user_id, tenant_id)
SELECT LOWER(email), id, tenant_id FROM users
ON CONFLICT (email) DO NOTHING;

-- ═════════════════════════════════════════════════════════════════════════════
-- Index de résolution des invitations — même problème, même remède.
--
-- Un invité n'a pas encore de compte, donc pas de tenant : il ne peut rien lire
-- dans `invitations`, protégée par RLS. Or il détient un jeton, et c'est
-- précisément la preuve d'appartenance attendue.
--
-- Cet index ne contient que jeton → tenant. Le jeton fait 256 bits (32 octets
-- en base64url) : le deviner est hors de portée, et le connaître suffit à
-- légitimer la résolution. Aucune autre donnée d'invitation n'est exposée —
-- l'adresse, le rôle et la date d'expiration restent derrière la RLS.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE invitation_lookup (
  token     TEXT PRIMARY KEY,
  tenant_id UUID NOT NULL
);

COMMENT ON TABLE invitation_lookup IS
  'Index d''amorçage du parcours d''invitation (jeton → tenant). Sans RLS, comme '
  'user_directory. Maintenu par trigger sur `invitations`.';

GRANT SELECT ON invitation_lookup TO nodeos_app;

CREATE OR REPLACE FUNCTION sync_invitation_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM invitation_lookup WHERE token = OLD.token;
    RETURN OLD;
  END IF;

  -- Une invitation consommée n'a plus à être résolvable : on retire son entrée
  -- dès l'acceptation, ce qui réduit la fenêtre d'utilisation du jeton.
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

CREATE TRIGGER invitations_sync_lookup
  AFTER INSERT OR UPDATE OR DELETE ON invitations
  FOR EACH ROW EXECUTE FUNCTION sync_invitation_lookup();

INSERT INTO invitation_lookup (token, tenant_id)
SELECT token, tenant_id FROM invitations WHERE accepted_at IS NULL
ON CONFLICT (token) DO NOTHING;

-- ═════════════════════════════════════════════════════════════════════════════
-- Index de résolution Stripe — troisième et dernier cas d'amorçage.
--
-- Un webhook Stripe arrive sans session utilisateur : il ne connaît qu'un
-- identifiant client Stripe (`cus_…`). Impossible de poser un contexte tenant
-- avant de savoir de quel tenant il s'agit.
--
-- Ne contient que `cus_… → tenant_id`. Aucun montant, aucun forfait : le forfait
-- appliqué est toujours relu depuis le PRIX de l'abonnement chez Stripe, jamais
-- depuis une donnée locale ou des métadonnées de navigateur.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE stripe_customer_lookup (
  stripe_customer_id TEXT PRIMARY KEY,
  tenant_id          UUID NOT NULL
);

COMMENT ON TABLE stripe_customer_lookup IS
  'Index d''amorçage des webhooks Stripe (customer → tenant). Sans RLS, comme '
  'user_directory. Maintenu par trigger sur `tenants`.';

GRANT SELECT ON stripe_customer_lookup TO nodeos_app;

CREATE OR REPLACE FUNCTION sync_stripe_customer_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM stripe_customer_lookup WHERE tenant_id = OLD.id;
    RETURN OLD;
  END IF;

  -- Changement de client Stripe : retirer l'ancienne correspondance.
  IF TG_OP = 'UPDATE'
     AND OLD.stripe_customer_id IS NOT NULL
     AND OLD.stripe_customer_id IS DISTINCT FROM NEW.stripe_customer_id THEN
    DELETE FROM stripe_customer_lookup WHERE stripe_customer_id = OLD.stripe_customer_id;
  END IF;

  IF NEW.stripe_customer_id IS NOT NULL THEN
    INSERT INTO stripe_customer_lookup (stripe_customer_id, tenant_id)
    VALUES (NEW.stripe_customer_id, NEW.id)
    ON CONFLICT (stripe_customer_id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER tenants_sync_stripe_lookup
  AFTER INSERT OR UPDATE OR DELETE ON tenants
  FOR EACH ROW EXECUTE FUNCTION sync_stripe_customer_lookup();

INSERT INTO stripe_customer_lookup (stripe_customer_id, tenant_id)
SELECT stripe_customer_id, id FROM tenants WHERE stripe_customer_id IS NOT NULL
ON CONFLICT (stripe_customer_id) DO NOTHING;
