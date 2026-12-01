-- ═══════════════════════════════════════════════════════════════════════════
-- 086 — Le plan de l'atelier en 3D : la pièce, ses murs, ses zones, ses
--       machines et les liens entre elles.
--
-- « il faut pouvoir modifier la taille du sol, des murs, les machines donner
-- des noms, des fonctionnalités, faire des liens entre elles » (Matthias,
-- 17/10/2026).
--
-- ── Pourquoi ici, et pas chez ERPNext ───────────────────────────────────────
--
-- Le plan concerne TOUT l'atelier : il lui faut un document par entreprise.
-- ERPNext a bien un « Plant Floor », mais seul `System Manager` peut le lire
-- (mesuré dans plant_floor.json, ERPNext 15) — chez nous, le Dirigeant seul :
-- le chef d'atelier n'aurait rien vu. Les machines, elles, restent les postes
-- de travail d'ERPNext : le plan ne fait que les PLACER et les décrire.
--
-- ── Ce que c'est ────────────────────────────────────────────────────────────
--
-- Un JSON (`lib/erp/plan-atelier.ts` le relit et le borne) : dimensions de la
-- pièce, murs, cloisons, zones (stock, expédition, sous-traitance), et pour
-- chaque poste sa place, sa forme, le nom affiché, ses caractéristiques, et les
-- liens (flux de pièces, convoyeur, chariot) avec leur temps de transport.
-- Rien de personnel, rien de chiffré : la disposition d'un atelier.
--
-- `version` sert l'écriture concurrente : un plan enregistré par quelqu'un
-- d'autre entre-temps n'est pas écrasé (la route rend 409).
--
-- ── Durée ───────────────────────────────────────────────────────────────────
--
-- Celle de l'entreprise : sa suppression emporte la ligne.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS atelier_plans (
  tenant_id    uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  plan         jsonb NOT NULL,
  version      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  modifie_le   timestamptz NOT NULL DEFAULT now(),
  -- Un plan d'atelier tient en quelques kilo-octets ; au-delà, ce n'est plus un plan.
  CONSTRAINT atelier_plans_taille CHECK (pg_column_size(plan) <= 262144),
  CONSTRAINT atelier_plans_objet CHECK (jsonb_typeof(plan) = 'object')
);

ALTER TABLE atelier_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_plans FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON atelier_plans
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Le plan se pose et se corrige ; il ne se supprime pas (le vider, c'est en
-- poser un vide).
GRANT SELECT, INSERT, UPDATE ON atelier_plans TO nodeos_app;

-- L'exploitant n'a pas à lire la disposition des ateliers de ses clients.
REVOKE ALL ON atelier_plans FROM nodeos_admin;
