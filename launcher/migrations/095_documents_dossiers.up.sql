-- ═════════════════════════════════════════════════════════════════════════════
-- 095 — Les dossiers des Documents d'entreprise, et qui les voit (21/10/2026).
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande de Matthias : ranger les documents en dossiers et sous-dossiers, et
-- que le Dirigeant décide qui y accède. Jusqu'ici, tout document servait à
-- tous les membres et à leurs assistants.
--
-- ── Ce que les tables portent ────────────────────────────────────────────────
--
--   • `documents_dossiers` : un dossier, son parent (NULL = à la racine). Un
--     dossier `restreint` n'est vu que des personnes listées dans
--     `documents_dossiers_acces` — et du Dirigeant, toujours.
--   • `documents_entreprise.dossier_id` : le dossier d'un document (NULL = à
--     la racine, vu de tous comme avant).
--
-- La règle, appliquée par l'application (`lib/documents-entreprise/dossiers`)
-- à la liste, au téléchargement ET à la recherche des assistants : un dossier
-- est visible si CHACUN de ses dossiers restreints, lui compris et en
-- remontant, compte la personne. Restreindre un dossier restreint tout ce
-- qu'il contient.
--
-- ⚠️  Un dossier ne se supprime que vide : les clés sont en RESTRICT, la base
--     refuse d'elle-même de faire disparaître des documents avec lui.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS documents_dossiers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  parent_id     uuid,
  nom           varchar(80) NOT NULL CHECK (length(trim(nom)) > 0),
  restreint     boolean NOT NULL DEFAULT false,
  cree_par      uuid,
  cree_le       timestamptz NOT NULL DEFAULT now(),
  maj_le        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  CHECK (parent_id IS NULL OR parent_id <> id),
  -- Un sous-dossier ne peut avoir pour parent le dossier d'une AUTRE entreprise.
  CONSTRAINT documents_dossiers_parent_fk
    FOREIGN KEY (parent_id, tenant_id) REFERENCES documents_dossiers(id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT documents_dossiers_auteur_fk
    FOREIGN KEY (cree_par, tenant_id) REFERENCES users(id, tenant_id) ON DELETE SET NULL (cree_par)
);

-- Deux dossiers du même nom au même endroit seraient indiscernables.
CREATE UNIQUE INDEX IF NOT EXISTS documents_dossiers_nom_idx
  ON documents_dossiers (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(nom));

CREATE TABLE IF NOT EXISTS documents_dossiers_acces (
  dossier_id    uuid NOT NULL,
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL,
  PRIMARY KEY (dossier_id, user_id),
  CONSTRAINT documents_dossiers_acces_dossier_fk
    FOREIGN KEY (dossier_id, tenant_id) REFERENCES documents_dossiers(id, tenant_id) ON DELETE CASCADE,
  -- La personne part : son accès part avec elle.
  CONSTRAINT documents_dossiers_acces_user_fk
    FOREIGN KEY (user_id, tenant_id) REFERENCES users(id, tenant_id) ON DELETE CASCADE
);

ALTER TABLE documents_entreprise ADD COLUMN IF NOT EXISTS dossier_id uuid;
ALTER TABLE documents_entreprise
  ADD CONSTRAINT documents_entreprise_dossier_fk
  FOREIGN KEY (dossier_id, tenant_id) REFERENCES documents_dossiers(id, tenant_id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS documents_entreprise_dossier_idx ON documents_entreprise (tenant_id, dossier_id);

ALTER TABLE documents_dossiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents_dossiers FORCE ROW LEVEL SECURITY;
ALTER TABLE documents_dossiers_acces ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents_dossiers_acces FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON documents_dossiers
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE POLICY tenant_isolation ON documents_dossiers_acces
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON documents_dossiers TO nodeos_app;
GRANT SELECT, INSERT, DELETE ON documents_dossiers_acces TO nodeos_app;

-- Le rôle d'exploitation : de quoi compter, jamais un nom de dossier ni qui y
-- a accès.
REVOKE ALL ON documents_dossiers FROM nodeos_admin;
GRANT SELECT (tenant_id, restreint, cree_le) ON documents_dossiers TO nodeos_admin;
REVOKE ALL ON documents_dossiers_acces FROM nodeos_admin;
GRANT SELECT (dossier_id) ON documents_entreprise TO nodeos_admin;
