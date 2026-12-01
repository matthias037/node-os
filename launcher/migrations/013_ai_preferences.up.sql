-- ═════════════════════════════════════════════════════════════════════════════
-- 013 — Configuration IA, par entreprise et par personne
--
-- ── Ce que cette table remplace ──────────────────────────────────────────────
--
-- Le profil d'entreprise injecté dans le prompt des agents venait de VARIABLES
-- D'ENVIRONNEMENT de la plateforme d'agents (`COMPANY_NAME="Node"`,
-- `COMPANY_INDUSTRY="Développement logiciel sur-mesure et IA"`). Une seule
-- valeur pour TOUS les clients : l'agent d'une boulangerie s'entendait dire
-- qu'il travaillait pour une société de développement logiciel, et adaptait ses
-- réponses en conséquence.
--
-- L'écran « Configuration IA » du launcher existait, avec cinq réglages et la
-- mention « Bientôt modifiable ». Rien n'était stocké nulle part.
--
-- ── Deux portées, et pourquoi ───────────────────────────────────────────────
--
--   • `user_id IS NULL`  → réglage d'ENTREPRISE, posé par le Dirigeant ;
--   • `user_id` renseigné → surcharge PERSONNELLE de ce collaborateur.
--
-- La résolution se fait CHAMP PAR CHAMP : quelqu'un qui ne règle que le
-- tutoiement hérite du reste de son entreprise. Une surcharge « tout ou rien »
-- obligerait chacun à ressaisir le contexte métier de sa société.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE ai_preferences (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,

  -- NULL = la ligne vaut pour toute l'entreprise.
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE,

  -- ── Réglages surchargeables par la personne ───────────────────────────────
  -- `NULL` ne veut pas dire « vide » mais « non réglé, donc hérité ». C'est
  -- pour cela qu'aucune colonne ne porte de DEFAULT : une valeur par défaut en
  -- base rendrait l'héritage impossible à distinguer d'un choix explicite.
  tone        VARCHAR(32),
  language    VARCHAR(32),
  model       VARCHAR(32),

  -- ── Réglages RÉSERVÉS à l'entreprise ──────────────────────────────────────
  --
  -- Ils ne sont jamais lus sur une ligne personnelle (l'API les y refuse).
  --
  -- `guardrails` est un CONTRÔLE : un collaborateur qui pourrait le réécrire
  -- lèverait lui-même les interdits posés par sa direction — le réglage ne
  -- protégerait plus rien.
  --
  -- `business_context` est une connaissance d'entreprise, pas une préférence.
  business_context TEXT,
  guardrails       TEXT,

  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- ⚠️  `NULLS NOT DISTINCT` est INDISPENSABLE (PostgreSQL 15+).
  --
  -- Par défaut, PostgreSQL considère deux NULL comme différents : une contrainte
  -- UNIQUE ordinaire aurait donc laissé créer autant de lignes « entreprise »
  -- qu'on veut, et la résolution aurait dépendu de l'ordre de lecture.
  CONSTRAINT ai_preferences_scope_key UNIQUE NULLS NOT DISTINCT (tenant_id, user_id),

  -- Un utilisateur ne peut porter que ses propres réglages, et dans son tenant.
  FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id) ON DELETE CASCADE
);

COMMENT ON TABLE ai_preferences IS
  'Configuration IA. Une ligne par entreprise (user_id NULL) et une par '
  'collaborateur qui surcharge. Résolution champ par champ : personne, puis '
  'entreprise, puis défaut applicatif.';

ALTER TABLE ai_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_preferences FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON ai_preferences
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON ai_preferences TO nodeos_app;
-- Le worker n'écrit pas ces réglages ; il peut avoir à les lire pour un futur
-- rejeu vers Frappe.
GRANT SELECT ON ai_preferences TO nodeos_worker;
GRANT SELECT ON ai_preferences TO nodeos_admin;
GRANT SELECT ON ai_preferences TO nodeos_backup;

-- La lecture se fait toujours « les deux lignes du tenant d'un coup », d'où un
-- index sur le seul tenant.
CREATE INDEX ai_preferences_tenant_idx ON ai_preferences (tenant_id);
