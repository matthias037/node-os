-- ══════════════════════════════════════════════════════════════════════════
-- 101 — Le temps passé dans NØDE OS, et combien de personnes s'en servent.
-- ══════════════════════════════════════════════════════════════════════════
--
-- Demande de l'éditeur (29/10/2026) : « le nombre d'heures que les gens ont
-- passé dessus, le nombre d'utilisateurs en direct ». Son choix : des TOTAUX,
-- sans nom.
--
-- Une ligne par (entreprise, jour), deux compteurs :
--
--   minutes    — minutes actives cumulées, toutes personnes confondues. Une
--                minute n'est créditée que si l'onglet est visible ET qu'on y a
--                touché dans la minute (`lib/admin/presence.ts`) : un onglet
--                oublié ouvert la nuit ne compte pas.
--   personnes  — personnes distinctes actives ce jour-là, AU MOINS : le
--                dédoublonnage vit en mémoire et repart de zéro à un
--                redémarrage, d'où le GREATEST à l'écriture plutôt qu'une somme.
--
-- ⚠️  Ce que la table ne contient JAMAIS, comme `vues_ecrans` (migration 026) :
--     ni identifiant de personne, ni heure. Le jour seul, et des totaux. Les
--     salariés de nos clients ne sont pas nos sujets d'étude ; un journal de
--     connexions à l'heure près dirait qui travaille quand.

CREATE TABLE temps_utilisation (
  tenant_id  uuid    NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  jour       date    NOT NULL DEFAULT current_date,
  minutes    integer NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  personnes  integer NOT NULL DEFAULT 0 CHECK (personnes >= 0),
  PRIMARY KEY (tenant_id, jour)
);

-- La clé étrangère est ON DELETE CASCADE : sans index sur la colonne, la
-- suppression d'une entreprise balaierait la table entière (cf. migration 022).
CREATE INDEX temps_utilisation_tenant_idx ON temps_utilisation (tenant_id);
CREATE INDEX temps_utilisation_jour_idx ON temps_utilisation (jour);

ALTER TABLE temps_utilisation ENABLE ROW LEVEL SECURITY;
ALTER TABLE temps_utilisation FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON temps_utilisation
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE ON temps_utilisation TO nodeos_app;

-- L'exploitant lit les totaux de tout le parc (`lib/admin/series.ts`).
GRANT SELECT ON temps_utilisation TO nodeos_admin;

-- La sauvegarde doit tout lire.
GRANT SELECT ON temps_utilisation TO nodeos_backup;
