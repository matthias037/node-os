-- Annulation de 002. Ne vide que le catalogue de référence ; les rôles déjà
-- attribués aux utilisateurs (user_app_roles) ne sont pas touchés.
DELETE FROM app_role_catalog
WHERE (app_key, frappe_role) IN (
  ('crm',   'Sales User'),
  ('crm',   'Sales Manager'),
  ('erp',   'Stock User'),
  ('erp',   'Accounts User'),
  ('erp',   'Accounts Manager'),
  ('rh',    'HR User'),
  ('rh',    'HR Manager'),
  ('gantt', 'Projects User'),
  ('gantt', 'Projects Manager')
);
