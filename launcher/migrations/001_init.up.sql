-- ═════════════════════════════════════════════════════════════════════════════
-- 001 — Socle multi-tenant NØDE OS
--
-- Exécutée par le propriétaire des tables (nodeos_owner). Crée les rôles
-- applicatifs, le schéma, la RLS et les index.
--
-- ── Écart assumé par rapport au document de schéma ───────────────────────────
-- `users` ne porte PAS de `password_hash`. Frappe est le fournisseur d'identité
-- du produit : la session vient de `POST /api/method/login` et le cookie `sid`
-- est partagé par origine unique (cf. Caddyfile). Stocker un second condensat
-- de mot de passe ici créerait un deuxième magasin d'identifiants que rien
-- n'interroge — du poids mort et une surface d'attaque supplémentaire.
-- ═════════════════════════════════════════════════════════════════════════════

-- ── Rôles applicatifs ────────────────────────────────────────────────────────
-- Les mots de passe sont injectés par le runner de migration (scripts/migrate.mjs)
-- depuis APP_DB_PASSWORD / WORKER_DB_PASSWORD, après validation du jeu de
-- caractères. CREATE ROLE n'accepte pas de paramètre lié.
-- Les attributs restrictifs sont posés à la CRÉATION. Ils ne peuvent pas l'être
-- par un ALTER ROLE ultérieur : révoquer BYPASSRLS ou SUPERUSER exige d'être
-- superutilisateur, ce que nodeos_owner n'est délibérément pas. Les indiquer
-- ici est en revanche autorisé à un rôle CREATEROLE.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'nodeos_app') THEN
    CREATE ROLE nodeos_app
      LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE
      PASSWORD '__APP_DB_PASSWORD__';
  ELSE
    -- Seul le mot de passe est ajustable ici ; les attributs sont vérifiés
    -- juste après.
    ALTER ROLE nodeos_app PASSWORD '__APP_DB_PASSWORD__';
  END IF;

  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'nodeos_worker') THEN
    CREATE ROLE nodeos_worker
      LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE
      PASSWORD '__WORKER_DB_PASSWORD__';
  ELSE
    ALTER ROLE nodeos_worker PASSWORD '__WORKER_DB_PASSWORD__';
  END IF;
END
$$;

-- Assertion plutôt que correction : si un rôle applicatif a reçu SUPERUSER ou
-- BYPASSRLS d'une manière ou d'une autre, l'isolation multi-tenant est morte et
-- la migration doit échouer bruyamment. La corriger ici serait impossible de
-- toute façon (il faudrait être superutilisateur).
DO $$
DECLARE
  bad TEXT;
BEGIN
  SELECT string_agg(rolname, ', ') INTO bad
  FROM pg_roles
  WHERE rolname IN ('nodeos_app', 'nodeos_worker', 'nodeos_owner')
    AND (rolsuper OR rolbypassrls);

  IF bad IS NOT NULL THEN
    RAISE EXCEPTION
      'Rôle(s) capable(s) de contourner la RLS : %. L''isolation multi-tenant serait inopérante. Recréer ces rôles sans SUPERUSER ni BYPASSRLS.', bad;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO nodeos_app, nodeos_worker;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- ── Contexte de tenant ───────────────────────────────────────────────────────
-- Toutes les policies passent par cette fonction. `current_setting(…, true)`
-- renvoie NULL quand le réglage est absent : la comparaison devient NULL, donc
-- fausse, donc AUCUNE ligne n'est visible. C'est le comportement voulu — une
-- requête qui oublie de poser le tenant ne doit rien voir, pas tout voir.
-- Le NULLIF évite l'erreur de cast sur chaîne vide.
CREATE OR REPLACE FUNCTION app_current_tenant() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid $$;

GRANT EXECUTE ON FUNCTION app_current_tenant() TO nodeos_app, nodeos_worker;

-- ═══ TABLES ══════════════════════════════════════════════════════════════════

-- ── tenants ──────────────────────────────────────────────────────────────────
CREATE TABLE tenants (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  VARCHAR(255) NOT NULL,

  -- Défaut `freemium`, et non `starter` : un tenant dont le paiement n'a pas
  -- été confirmé par Stripe ne doit jamais démarrer sur un plan payant.
  plan                  VARCHAR(32) NOT NULL DEFAULT 'freemium'
                          CHECK (plan IN ('freemium', 'starter', 'pro_business', 'enterprise')),

  -- Le CHECK est le garde-fou de dernier recours contre un solde négatif, même
  -- si un chemin applicatif oubliait sa condition de débit.
  credits_pool_balance  INTEGER NOT NULL DEFAULT 200 CHECK (credits_pool_balance >= 0),
  credits_included      INTEGER NOT NULL DEFAULT 200 CHECK (credits_included >= 0),

  max_seats             INTEGER NOT NULL DEFAULT 2 CHECK (max_seats > 0),

  stripe_customer_id     TEXT UNIQUE,
  stripe_subscription_id TEXT,
  current_period_end     TIMESTAMPTZ,

  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── users ────────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email            VARCHAR(255) NOT NULL,
  full_name        VARCHAR(255) NOT NULL,
  role             VARCHAR(32) NOT NULL CHECK (role IN ('manager', 'employee')),

  frappe_synced    BOOLEAN NOT NULL DEFAULT FALSE,
  frappe_synced_at TIMESTAMPTZ,

  -- Désactivation sans suppression : rétrogradation de forfait, résiliation,
  -- départ d'un collaborateur. Un siège n'est compté que si actif.
  deactivated_at   TIMESTAMPTZ,

  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Unicité de l'e-mail insensible à la casse, à l'échelle de l'instance :
-- l'e-mail est la clé de jointure avec l'utilisateur Frappe, il ne peut pas
-- appartenir à deux tenants.
CREATE UNIQUE INDEX users_email_lower_key ON users (LOWER(email));

-- Cible de la clé étrangère composite de user_app_roles : garantit qu'un rôle
-- par app ne peut pas être rattaché à un tenant différent de celui du user.
CREATE UNIQUE INDEX users_id_tenant_key ON users (id, tenant_id);

-- ── app_role_catalog ─────────────────────────────────────────────────────────
-- Table de référence globale : aucun tenant_id, donc aucune RLS. En lecture
-- seule pour l'application.
CREATE TABLE app_role_catalog (
  app_key     VARCHAR(64) NOT NULL,
  frappe_role VARCHAR(64) NOT NULL,
  label_fr    VARCHAR(255) NOT NULL,
  min_plan    VARCHAR(32) NOT NULL DEFAULT 'starter'
                CHECK (min_plan IN ('freemium', 'starter', 'pro_business', 'enterprise')),
  PRIMARY KEY (app_key, frappe_role)
);

-- ── user_app_roles ───────────────────────────────────────────────────────────
-- `tenant_id` est ajouté par rapport au document de schéma : sans lui, la table
-- ne peut pas porter de policy RLS et l'isolation serait trouée.
CREATE TABLE user_app_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  app_key     VARCHAR(64) NOT NULL,
  frappe_role VARCHAR(64) NOT NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (user_id, app_key),
  FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id) ON DELETE CASCADE
);

-- ── invitations ──────────────────────────────────────────────────────────────
CREATE TABLE invitations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email       VARCHAR(255) NOT NULL,
  role        VARCHAR(32) NOT NULL DEFAULT 'employee'
                CHECK (role IN ('manager', 'employee')),
  token       TEXT NOT NULL UNIQUE,
  invited_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── frappe_sync_queue ────────────────────────────────────────────────────────
-- La charge utile est stockée en entier : le worker n'a donc pas besoin de lire
-- `users` d'un autre tenant pour réessayer, ce qui permet de garder la RLS
-- stricte partout ailleurs.
CREATE TABLE frappe_sync_queue (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id         UUID,
  operation       VARCHAR(64) NOT NULL
                    CHECK (operation IN ('create_user', 'update_app_roles', 'deactivate_user')),
  payload         JSONB NOT NULL,

  status          VARCHAR(32) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts    INTEGER NOT NULL DEFAULT 8 CHECK (max_attempts > 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error      TEXT,

  -- Posé quand `attempts >= max_attempts`. C'est ce qui distingue un échec
  -- définitif d'un retry en cours, et ce sur quoi l'alerte se déclenche.
  alerted_at      TIMESTAMPTZ,

  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── credit_transactions ──────────────────────────────────────────────────────
-- Journal append-only. `delta` négatif = débit, positif = crédit/remboursement.
CREATE TABLE credit_transactions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  delta         INTEGER NOT NULL CHECK (delta <> 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason        VARCHAR(64) NOT NULL,
  feature       VARCHAR(64),
  model         VARCHAR(128),

  -- Clé d'idempotence : permet de rejouer un débit sans doubler la ponction,
  -- et de retrouver la ligne à rembourser si l'appel LLM échoue.
  ref           TEXT,

  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX credit_transactions_ref_key
  ON credit_transactions (tenant_id, ref) WHERE ref IS NOT NULL;

-- ── stripe_events ────────────────────────────────────────────────────────────
-- Idempotence des webhooks. Table globale : au moment du webhook il n'y a pas
-- encore de contexte tenant, donc pas de RLS applicable.
CREATE TABLE stripe_events (
  event_id     TEXT PRIMARY KEY,
  type         VARCHAR(128) NOT NULL,
  tenant_id    UUID,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── rate_limits ──────────────────────────────────────────────────────────────
-- Fenêtre glissante persistée. Adossée à PostgreSQL plutôt qu'à la mémoire du
-- processus : un compteur en RAM repart à zéro à chaque déploiement et ne
-- résiste pas à plusieurs instances.
CREATE TABLE rate_limits (
  bucket       TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER NOT NULL DEFAULT 1 CHECK (hits >= 0),
  PRIMARY KEY (bucket, window_start)
);

-- ═══ INDEX ═══════════════════════════════════════════════════════════════════
-- Un index par colonne `tenant_id` (toute requête est filtrée dessus par la
-- RLS) et par clé fréquemment filtrée.
CREATE INDEX users_tenant_idx                  ON users (tenant_id);
CREATE INDEX users_tenant_active_idx           ON users (tenant_id) WHERE deactivated_at IS NULL;
CREATE INDEX users_frappe_unsynced_idx         ON users (tenant_id) WHERE frappe_synced = FALSE;
CREATE INDEX user_app_roles_tenant_idx         ON user_app_roles (tenant_id);
CREATE INDEX user_app_roles_user_idx           ON user_app_roles (user_id);
CREATE INDEX invitations_tenant_idx            ON invitations (tenant_id);
CREATE INDEX invitations_token_idx             ON invitations (token);
CREATE INDEX invitations_pending_idx           ON invitations (tenant_id) WHERE accepted_at IS NULL;
CREATE INDEX frappe_sync_queue_tenant_idx      ON frappe_sync_queue (tenant_id);
CREATE INDEX frappe_sync_queue_status_idx      ON frappe_sync_queue (status, next_attempt_at);
CREATE INDEX credit_transactions_tenant_idx    ON credit_transactions (tenant_id, created_at DESC);
CREATE INDEX tenants_stripe_subscription_idx   ON tenants (stripe_subscription_id);
CREATE INDEX rate_limits_window_idx            ON rate_limits (window_start);

-- ═══ ROW-LEVEL SECURITY ══════════════════════════════════════════════════════
-- ENABLE + FORCE sur chaque table portant un tenant_id.
--
-- FORCE est délibéré : sans lui, le PROPRIÉTAIRE des tables échapperait aux
-- policies. C'est le trou classique d'une RLS « activée mais inopérante ».
--
-- ⚠️  FORCE ne suffit PAS à lui seul : un SUPERUTILISATEUR contourne la RLS quoi
--     qu'il arrive, et l'image `postgres` crée POSTGRES_USER en superuser.
--     C'est la migration 003 qui retire cet attribut à nodeos_owner et rend
--     l'isolation réellement opposable au propriétaire.
--     Vérification : scripts/rls-check.mjs.

ALTER TABLE tenants             ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants             FORCE  ROW LEVEL SECURITY;
ALTER TABLE users               ENABLE ROW LEVEL SECURITY;
ALTER TABLE users               FORCE  ROW LEVEL SECURITY;
ALTER TABLE user_app_roles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_app_roles      FORCE  ROW LEVEL SECURITY;
ALTER TABLE invitations         ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations         FORCE  ROW LEVEL SECURITY;
ALTER TABLE frappe_sync_queue   ENABLE ROW LEVEL SECURITY;
ALTER TABLE frappe_sync_queue   FORCE  ROW LEVEL SECURITY;
ALTER TABLE credit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_transactions FORCE  ROW LEVEL SECURITY;

-- tenants : la ligne du tenant courant, désignée par sa clé primaire.
CREATE POLICY tenant_isolation ON tenants
  USING (id = app_current_tenant())
  WITH CHECK (id = app_current_tenant());

-- Les autres : par tenant_id. Le WITH CHECK interdit d'écrire une ligne
-- attribuée à un autre tenant (sinon on pourrait injecter chez le voisin).
CREATE POLICY tenant_isolation ON users
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

CREATE POLICY tenant_isolation ON user_app_roles
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

CREATE POLICY tenant_isolation ON invitations
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

CREATE POLICY tenant_isolation ON frappe_sync_queue
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

CREATE POLICY tenant_isolation ON credit_transactions
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Exception explicite et unique : le worker de retry doit balayer la file de
-- tous les tenants. La dérogation est limitée à CETTE table et à CE rôle ; pour
-- mettre à jour `users`, le worker doit poser le tenant de la ligne traitée.
CREATE POLICY worker_cross_tenant ON frappe_sync_queue
  TO nodeos_worker
  USING (true)
  WITH CHECK (true);

-- ═══ PRIVILÈGES ══════════════════════════════════════════════════════════════
GRANT SELECT, INSERT, UPDATE, DELETE ON
  tenants, users, user_app_roles, invitations, frappe_sync_queue
  TO nodeos_app;

-- Journal append-only : pas de UPDATE ni DELETE, même pour l'application. Un
-- remboursement s'écrit comme une nouvelle ligne, il n'efface pas le débit.
GRANT SELECT, INSERT ON credit_transactions TO nodeos_app;

GRANT SELECT ON app_role_catalog TO nodeos_app, nodeos_worker;
GRANT SELECT, INSERT ON stripe_events TO nodeos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO nodeos_app;

GRANT SELECT, UPDATE ON frappe_sync_queue TO nodeos_worker;
GRANT SELECT, UPDATE ON users TO nodeos_worker;
GRANT SELECT ON tenants TO nodeos_worker;
