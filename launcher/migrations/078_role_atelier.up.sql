-- ═════════════════════════════════════════════════════════════════════════════
-- 078 — Le rôle d'atelier au catalogue des rôles de l'ERP
--
-- Jusqu'ici l'ERP proposait trois rôles à un membre de l'équipe : stock &
-- achats, comptabilité, responsable. Aucun n'ouvre la production : `Stock User`
-- ne lit ni les nomenclatures, ni les fiches de travail, et ne voit les ordres
-- de fabrication qu'en lecture (relevé sur un vrai ERPNext le 13/10/2026).
-- Seul le Dirigeant pouvait donc lancer une fabrication ou pointer un temps —
-- alors que ces écrans sont faits pour ceux qui sont aux machines.
--
-- `Manufacturing User` ouvre les ordres, les fiches de travail, les
-- nomenclatures, les postes, les gammes et les mouvements de stock. Le launcher
-- lui adjoint `Stock User` (`lib/tenancy/roles-frappe.ts`) : une personne n'a
-- qu'un rôle par logiciel, et dans un petit atelier ceux qui fabriquent sont
-- ceux qui tiennent le stock.
--
-- Une ligne de RÉFÉRENCE, sans `tenant_id` : aucune donnée d'entreprise n'est
-- touchée, et personne ne reçoit ce rôle tant que son Dirigeant ne le choisit
-- pas dans l'écran Équipe.
-- ═════════════════════════════════════════════════════════════════════════════

INSERT INTO app_role_catalog (app_key, frappe_role, label_fr, min_plan) VALUES
  ('erp', 'Manufacturing User', 'Atelier & stock', 'starter')
ON CONFLICT (app_key, frappe_role) DO UPDATE
  SET label_fr = EXCLUDED.label_fr,
      min_plan = EXCLUDED.min_plan;
