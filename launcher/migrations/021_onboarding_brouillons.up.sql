-- ═══════════════════════════════════════════════════════════════════════════
-- Brouillons d'import — fiches proposées AVANT la création de l'espace
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le besoin ───────────────────────────────────────────────────────────────
--
-- L'assistant de paramétrage est proposé dès la PREMIÈRE étape de l'inscription,
-- avant tout compte : c'est là que le visiteur juge si le produit lui parle. Il
-- dépose son fichier clients, voit ce que NØDE OS en ferait, et décide ensuite.
--
-- Mais à ce moment-là il n'y a ni tenant, ni site Frappe, ni rien où écrire. Les
-- fiches doivent donc attendre quelque part.
--
-- ── Ni RLS, ni tenant : c'est le point ──────────────────────────────────────
--
-- Un brouillon existe précisément parce qu'aucun tenant n'existe encore. Il est
-- rattaché à un JETON anonyme porté par un cookie, et n'acquiert un `tenant_id`
-- qu'au moment où l'inscription aboutit.
--
-- ⚠️  Il contient des données personnelles de TIERS : les clients du visiteur.
--     D'où une expiration courte et une purge systématique. Un brouillon
--     abandonné ne doit pas survivre à la visite.

CREATE TABLE onboarding_brouillons (
  -- Jeton anonyme : 32 octets aléatoires, posé en cookie. C'est la seule chose
  -- qui relie le visiteur à son brouillon.
  jeton       text PRIMARY KEY,

  -- Fiches retenues à l'écran de relecture, telles quelles.
  fiches      jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Renseigné SEULEMENT quand l'inscription aboutit. Tant qu'il est nul, le
  -- brouillon n'appartient à personne et sera purgé.
  tenant_id   uuid REFERENCES tenants(id) ON DELETE CASCADE,

  -- Horodatage de l'import, pour qu'un rejeu de la file ne double pas les
  -- fiches. Voir l'opération `import_fiches` du worker.
  importe_le  timestamptz,

  -- Compteur d'échanges, pour borner l'usage anonyme (cf. la route).
  echanges    integer NOT NULL DEFAULT 0,

  -- 24 h : le temps de réfléchir, pas davantage.
  expire_le   timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX onboarding_brouillons_expire_idx ON onboarding_brouillons (expire_le);
CREATE INDEX onboarding_brouillons_tenant_idx ON onboarding_brouillons (tenant_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON onboarding_brouillons TO nodeos_app;
GRANT SELECT, UPDATE, DELETE ON onboarding_brouillons TO nodeos_worker;
