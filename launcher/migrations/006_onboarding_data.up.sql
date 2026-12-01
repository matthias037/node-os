-- ═════════════════════════════════════════════════════════════════════════════
-- 006 — Données d'onboarding réellement exploitées
--
-- ── Le problème ──────────────────────────────────────────────────────────────
--
-- Le tunnel d'inscription collecte le secteur d'activité, l'effectif, les
-- adresses des collaborateurs à inviter et les logiciels souhaités… et rien de
-- tout cela n'était conservé. Seuls le nom de l'entreprise et le compte du
-- Dirigeant survivaient. L'utilisateur remplissait six écrans pour un résultat
-- qui n'en tenait aucun compte, et `/app` restait inutilisable faute de société
-- ERPNext.
--
-- Cette migration donne un support à ces données, pour que la fin de
-- l'onboarding provisionne réellement les logiciels.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE tenants
  -- Secteur déclaré à l'inscription. Repris comme `domain` de la Company ERPNext.
  ADD COLUMN industry VARCHAR(128),

  -- Effectif ANNONCÉ, distinct du nombre de sièges réellement occupés. Sert au
  -- dimensionnement commercial, jamais au contrôle d'accès — celui-ci reste
  -- fondé sur `max_seats` et le décompte réel des utilisateurs actifs.
  ADD COLUMN declared_team_size INTEGER CHECK (declared_team_size > 0),

  -- ── Rattachement à la société ERPNext ──────────────────────────────────────
  -- `frappe_company` est le `name` du document Company. C'est la clé de
  -- cloisonnement côté MariaDB : les User Permission des utilisateurs du tenant
  -- pointent dessus.
  ADD COLUMN frappe_company VARCHAR(255),
  ADD COLUMN company_abbr VARCHAR(16),
  ADD COLUMN country VARCHAR(64) NOT NULL DEFAULT 'France',
  ADD COLUMN currency VARCHAR(8) NOT NULL DEFAULT 'EUR',

  -- ── Suivi de l'onboarding ──────────────────────────────────────────────────
  -- Jeton opaque permettant à l'écran final de suivre l'avancement du
  -- provisionnement. L'utilisateur ne peut pas encore se connecter à ce
  -- moment-là (Frappe délivre la session, et son compte n'y existe pas
  -- toujours) : il faut donc un porteur d'autorisation autre que la session.
  ADD COLUMN onboarding_token TEXT,
  ADD COLUMN onboarding_token_expires_at TIMESTAMPTZ,
  ADD COLUMN onboarding_completed_at TIMESTAMPTZ;

-- Le jeton est consulté hors contexte de tenant (l'appelant n'a pas de session),
-- exactement comme `invitation_lookup`. Unicité garantie côté base.
CREATE UNIQUE INDEX tenants_onboarding_token_key
  ON tenants (onboarding_token) WHERE onboarding_token IS NOT NULL;

CREATE INDEX tenants_frappe_company_idx
  ON tenants (frappe_company) WHERE frappe_company IS NOT NULL;

-- ── Logiciels retenus à l'inscription ────────────────────────────────────────
--
-- Table plutôt qu'une colonne JSON : ces lignes sont interrogées par
-- application (« ce tenant a-t-il activé le CRM ? ») et servent à piloter le
-- provisionnement. Un tableau JSON obligerait à le désérialiser à chaque contrôle.
--
-- ⚠️  Ce n'est PAS un mécanisme d'autorisation. L'accès réel à une application
--     reste décidé par le forfait (`config/plans.ts`), vérifié à chaque appel.
--     Cette table dit ce que le client a DEMANDÉ, pas ce à quoi il a droit.
CREATE TABLE tenant_modules (
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  app_key     VARCHAR(64) NOT NULL,
  selected_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  PRIMARY KEY (tenant_id, app_key)
);

CREATE INDEX tenant_modules_tenant_idx ON tenant_modules (tenant_id);

ALTER TABLE tenant_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_modules FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON tenant_modules
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_modules TO nodeos_app;
GRANT SELECT ON tenant_modules TO nodeos_backup;

-- ── Nouvelles opérations de synchronisation ──────────────────────────────────
--
-- `provision_tenant` est une opération COMPOSITE : société ERPNext, puis
-- utilisateur, puis permissions de cloisonnement, dans cet ordre.
--
-- Un enchaînement en une seule ligne de file plutôt que trois lignes liées par
-- des dépendances : les trois étapes doivent réussir ensemble pour que l'espace
-- soit utilisable, et chaque écriture Frappe est idempotente, donc le rejeu
-- complet est sans danger. Un graphe de dépendances entre lignes aurait ajouté
-- un ordonnanceur à maintenir pour le même résultat.
ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user'
  ));
