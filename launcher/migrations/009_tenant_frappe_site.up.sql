-- ═════════════════════════════════════════════════════════════════════════════
-- 009 — Un site Frappe par tenant
--
-- ── Le changement d'architecture ─────────────────────────────────────────────
--
-- Jusqu'ici tous les tenants partageaient un site Frappe unique, cloisonnés par
-- `User Permission` sur la société. Mesuré à l'audit : ça ne cloisonne QUE les
-- documents portant un champ `company`. Le CRM de Frappe (`CRM Lead`,
-- `CRM Deal`), ainsi que `Customer`, `Contact` et `Address`, n'en ont pas — un
-- Dirigeant voyait le pipeline commercial de tous les autres clients.
--
-- Ce n'est pas un défaut de configuration : les masters d'ERPNext sont
-- délibérément partagés, parce que son multi-société vise un GROUPE
-- d'entreprises, pas des tenants sans lien.
--
-- D'où le passage au multi-site natif de Frappe : un site = une base de données.
-- Vérifié en conditions réelles — deux sites, deux bases, zéro donnée croisée.
--
-- ── Ce que cette migration ajoute ────────────────────────────────────────────
--
--   • `frappe_site` : le site du tenant, dérivé du nom de l'entreprise
--     (« Fontaine Industries » → `fontaine-industries.localhost`) ;
--   • ses identifiants d'API, CHIFFRÉS.
--
-- ── Pourquoi des identifiants par tenant ─────────────────────────────────────
--
-- La table `User` est propre à chaque base. Le compte de service
-- `nodeos-service@nodeos.local` et sa clé n'existent donc que sur le site où ils
-- ont été créés. `FRAPPE_API_KEY` du `.env`, valeur globale unique, ne peut plus
-- servir : chaque site a la sienne.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE tenants
  -- Nom d'hôte du site Frappe. Contrainte alignée sur ce qu'accepte un DNS :
  -- minuscules, chiffres, tirets et points. C'est aussi le sous-domaine par
  -- lequel le client accède à son espace.
  ADD COLUMN frappe_site VARCHAR(253)
    CHECK (frappe_site IS NULL OR frappe_site ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),

  -- Identifiants du compte de service DE CE SITE.
  --
  -- ⚠️  `frappe_api_secret` est chiffré en AES-256-GCM par l'application
  --     (`lib/crypto/secret-box.ts`) avant écriture. La colonne ne contient
  --     jamais la valeur en clair : une lecture de la base — ou une sauvegarde
  --     égarée — ne donne pas l'accès aux ERP des clients.
  --     La clé de chiffrement vit dans `LAUNCHER_ENCRYPTION_KEY`, hors base.
  ADD COLUMN frappe_api_key VARCHAR(128),
  ADD COLUMN frappe_api_secret_encrypted TEXT,

  -- Étapes du provisionnement du site, pour que l'écran de suivi distingue
  -- « site en cours de création » de « accès en cours d'activation ».
  ADD COLUMN frappe_site_created_at TIMESTAMPTZ;

CREATE UNIQUE INDEX tenants_frappe_site_key
  ON tenants (frappe_site) WHERE frappe_site IS NOT NULL;

COMMENT ON COLUMN tenants.frappe_site IS
  'Site Frappe dédié du tenant (= son sous-domaine). Un site = une base de '
  'données : c''est le mécanisme d''isolation, la User Permission sur Company ne '
  'couvrant pas le CRM ni les masters partagés d''ERPNext.';

COMMENT ON COLUMN tenants.frappe_api_secret_encrypted IS
  'Secret d''API du compte de service DE CE SITE, chiffré AES-256-GCM. Jamais en '
  'clair en base. Clé dans LAUNCHER_ENCRYPTION_KEY.';

-- ── Résolution du site hors contexte de tenant ───────────────────────────────
--
-- Le launcher reçoit une requête sur `acme.localhost` et doit savoir de quel
-- tenant il s'agit AVANT d'avoir une session — donc avant de pouvoir poser un
-- contexte RLS. Même problème d'amorçage que `user_directory`, même remède :
-- un index minimal, sans RLS, ne portant que la correspondance nécessaire.
CREATE TABLE site_lookup (
  frappe_site TEXT PRIMARY KEY,
  tenant_id   UUID NOT NULL
);

COMMENT ON TABLE site_lookup IS
  'Index d''amorçage site → tenant. Sans RLS, comme user_directory : le launcher '
  'doit résoudre le tenant depuis l''en-tête Host avant toute session. '
  'Maintenu par trigger sur `tenants`.';

CREATE INDEX site_lookup_tenant_idx ON site_lookup (tenant_id);
GRANT SELECT ON site_lookup TO nodeos_app;

CREATE OR REPLACE FUNCTION sync_site_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM site_lookup WHERE tenant_id = OLD.id;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.frappe_site IS NOT NULL
     AND OLD.frappe_site IS DISTINCT FROM NEW.frappe_site THEN
    DELETE FROM site_lookup WHERE frappe_site = OLD.frappe_site;
  END IF;

  IF NEW.frappe_site IS NOT NULL THEN
    INSERT INTO site_lookup (frappe_site, tenant_id)
    VALUES (NEW.frappe_site, NEW.id)
    ON CONFLICT (frappe_site) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;
  END IF;

  RETURN NEW;
END
$$;

CREATE TRIGGER tenants_sync_site_lookup
  AFTER INSERT OR UPDATE OR DELETE ON tenants
  FOR EACH ROW EXECUTE FUNCTION sync_site_lookup();

INSERT INTO site_lookup (frappe_site, tenant_id)
SELECT frappe_site, id FROM tenants WHERE frappe_site IS NOT NULL
ON CONFLICT (frappe_site) DO NOTHING;

-- ── Nouvelle opération de file ───────────────────────────────────────────────
-- `provision_site` précède `provision_tenant` : il crée le site et son compte de
-- service. Séparée parce qu'elle dure ~35 s et s'adresse à un service distinct
-- (le créateur de sites), là où `provision_tenant` parle à l'API REST du site.
ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_site',
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user'
  ));
