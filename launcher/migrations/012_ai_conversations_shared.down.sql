ALTER TABLE frappe_sync_queue DROP CONSTRAINT IF EXISTS frappe_sync_queue_operation_check;
ALTER TABLE frappe_sync_queue
  ADD CONSTRAINT frappe_sync_queue_operation_check
  CHECK (operation IN ('provision_site','provision_tenant','create_user','update_app_roles','deactivate_user'));
ALTER TABLE tenants DROP COLUMN IF EXISTS ai_conversations_shared;
