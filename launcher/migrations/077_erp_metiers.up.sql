-- ═══════════════════════════════════════════════════════════════════════════
-- 077 — Le métier de l'entreprise : ce que son ERP affiche.
--
-- ── Ce que c'est ────────────────────────────────────────────────────────────
--
-- L'ERP montrait les mêmes dix-huit écrans à tout le monde : un cabinet de
-- conseil y voyait « Ordres de fabrication », un atelier le même tableau de
-- bord qu'un courtier. Le Dirigeant choisit désormais son métier (atelier,
-- bâtiment, négoce, conseil, assurance, ou tout l'ERP), puis coche et décoche
-- chaque écran. Le catalogue des métiers vit dans le code
-- (`launcher/src/config/metiers.ts`) ; ici, seulement le CHOIX.
--
--   • `metier`  — le nom du métier dans le catalogue ;
--   • `ajoutes` — les écrans affichés EN PLUS de ceux que ce métier prévoit ;
--   • `retires` — les écrans du métier que le Dirigeant a décochés.
--
-- On garde les écarts au métier, pas la liste entière : un écran ajouté demain
-- à l'ERP arrive chez les entreprises dont le métier l'affiche, sans que
-- chacune revienne cocher une case.
--
-- ── Pas de ligne ────────────────────────────────────────────────────────────
--
-- Une entreprise qui n'a rien choisi n'a PAS de ligne, et voit tout l'ERP,
-- comme avant. Aucune reprise des entreprises existantes : rien ne change pour
-- elles tant que leur Dirigeant n'a pas choisi.
--
-- ── Ce que cette table n'est pas ────────────────────────────────────────────
--
-- Ni un droit, ni une protection : elle règle ce que l'interface PROPOSE (menu,
-- tableau de bord, assistant). Les documents restent où ils sont, lisibles par
-- qui en a le rôle chez Frappe.
--
-- Ni QUI a choisi : c'est le réglage de l'entreprise, que seul un Dirigeant
-- peut poser (`requireManager`), et personne n'a à en répondre nommément.
--
-- ── Durée ───────────────────────────────────────────────────────────────────
--
-- Celle de l'entreprise : sa suppression emporte la ligne. Rien à purger.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS erp_metiers (
  tenant_id   uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  -- Le nom du métier dans le catalogue du code. Sa FORME seule est contrôlée
  -- ici : la liste des métiers évolue sans migration, et un nom que le code ne
  -- connaît plus est lu comme « tout l'ERP ».
  metier      varchar(24) NOT NULL CHECK (metier ~ '^[a-z][a-z-]{1,23}$'),
  -- Clés d'écrans, telles que les menus les lisent : « erp/devis ».
  ajoutes     text[] NOT NULL DEFAULT '{}',
  retires     text[] NOT NULL DEFAULT '{}',
  modifie_le  timestamptz NOT NULL DEFAULT now(),
  -- L'ERP compte une vingtaine d'écrans : au-delà, ce n'est plus un réglage.
  CONSTRAINT erp_metiers_tailles
    CHECK (cardinality(ajoutes) <= 100 AND cardinality(retires) <= 100),
  -- Rien d'autre que des clés d'écrans n'a à entrer dans ces listes.
  CONSTRAINT erp_metiers_cles
    CHECK (array_to_string(ajoutes || retires, ',') ~ '^([a-z]+/[a-z0-9-]+(,|$))*$')
);

ALTER TABLE erp_metiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_metiers FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON erp_metiers
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Le réglage se pose et se corrige. Il ne se retire pas : revenir à tout l'ERP,
-- c'est choisir le métier « tout » — l'entreprise a choisi, on ne le lui
-- redemande pas.
GRANT SELECT, INSERT, UPDATE ON erp_metiers TO nodeos_app;

-- Le rôle d'exploitation reçoit d'office la lecture de toute table neuve. Il
-- peut compter quels métiers sont choisis — c'est ce qui dit lesquels méritent
-- d'être approfondis — mais pas le détail des écrans de chacun.
REVOKE ALL ON erp_metiers FROM nodeos_admin;
GRANT SELECT (tenant_id, metier, modifie_le) ON erp_metiers TO nodeos_admin;
