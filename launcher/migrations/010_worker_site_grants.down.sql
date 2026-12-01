REVOKE UPDATE (
  frappe_site,
  frappe_api_key,
  frappe_api_secret_encrypted,
  frappe_site_created_at
) ON tenants FROM nodeos_worker;
