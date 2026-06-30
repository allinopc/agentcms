-- Backfill: grant the new manage_admin_users permission to the global preset
-- roles that should hold it (super_admin, site_admin). Idempotent via the
-- role_permissions composite primary key. Tenant-scoped custom roles are left
-- untouched; admins assign the permission to those via the UI.
INSERT INTO "role_permissions" ("role_id", "permission_action")
SELECT "id", 'manage_admin_users'
FROM "roles"
WHERE "tenant_id" IS NULL AND "key" IN ('super_admin', 'site_admin')
ON CONFLICT DO NOTHING;
