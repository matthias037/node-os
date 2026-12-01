-- ═════════════════════════════════════════════════════════════════════════════
-- 002 — Catalogue des rôles Frappe disponibles par logiciel
--
-- Reprend APP_ROLE_CATALOG de lib/auth/provisioning-service.ts, qui devient une
-- projection de cette table plutôt qu'une source de vérité parallèle.
--
-- Ajout par rapport au tableau d'origine : `erp / Accounts Manager`. Il était
-- attribué par défaut aux Dirigeants par `getDefaultAppRoles()` alors qu'il
-- n'existait pas au catalogue — donc introuvable lors de la vérification
-- `min_plan`, qui le laissait passer sans contrôle.
-- ═════════════════════════════════════════════════════════════════════════════

INSERT INTO app_role_catalog (app_key, frappe_role, label_fr, min_plan) VALUES
  ('crm',   'Sales User',       'Commercial',                   'freemium'),
  ('crm',   'Sales Manager',    'Responsable Commercial',       'starter'),
  ('erp',   'Stock User',       'Gestionnaire Stock & Achats',  'starter'),
  ('erp',   'Accounts User',    'Comptable / Facturation',      'starter'),
  ('erp',   'Accounts Manager', 'Responsable Comptabilité',     'starter'),
  ('rh',    'HR User',          'Gestionnaire RH',              'starter'),
  ('rh',    'HR Manager',       'Responsable RH',               'starter'),
  ('gantt', 'Projects User',    'Membre de Projet',             'starter'),
  ('gantt', 'Projects Manager', 'Chef de Projet',               'starter')
ON CONFLICT (app_key, frappe_role) DO UPDATE
  SET label_fr = EXCLUDED.label_fr,
      min_plan = EXCLUDED.min_plan;
