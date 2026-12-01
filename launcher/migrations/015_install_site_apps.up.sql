-- ═══════════════════════════════════════════════════════════════════════════
-- Montée de forfait : installer les logiciels que le client vient d'acheter
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Le défaut que cette migration ouvre la voie à corriger ──────────────────
--
-- Depuis que `appsForPlan()` n'installe plus ERPNext sur les sites Freemium
-- (triple du disque, triple du délai d'inscription, pour un logiciel auquel le
-- client n'a pas droit), le site d'un Freemium ne porte QUE le CRM.
--
-- Le webhook Stripe faisait ensuite tout le reste correctement : forfait,
-- plafond de sièges, crédits, rôles Frappe. Tout — sauf installer ERPNext sur
-- le site. Un client qui payait recevait donc le rôle « Accounts User » sur un
-- site où le module Comptabilité n'existe pas. Il payait pour du vide.
--
-- `appsToAddOnUpgrade()` était écrite pour ça, et n'était appelée par rien.
--
-- ── Pourquoi la file, et pas un appel direct dans le webhook ────────────────
--
-- `bench install-app erpnext` prend ~40 s mesurées. Stripe abandonne un webhook
-- au bout de ~10 s et le REJOUE. Un appel direct produirait donc, au choix :
-- un webhook en échec permanent, ou plusieurs installations concurrentes sur le
-- même bench — que le verrou du provisionneur rejetterait en 409.
--
-- La file rend la main immédiatement à Stripe et porte déjà ce qu'il faut :
-- recul exponentiel, plafond de tentatives, passage en `failed` visible.
ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;

ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN (
    'provision_site',
    'provision_tenant',
    'create_user',
    'update_app_roles',
    'deactivate_user',
    'apply_ai_settings',
    'install_site_apps'
  ));
