/**
 * Backend (admin) permission actions — phase 1.
 *
 * The single source of truth for admin permission action keys. Roles map to a
 * configurable subset of these via the `role_permissions` table; permission
 * checks query that mapping dynamically (nothing hardcoded). Preset roles seed
 * default subsets but remain editable.
 *
 * Covers design-document section 7: site/model/content/media/user/membership/
 * order/payment/api-key/operation-log/agent management plus the content
 * workflow actions (create, edit, submit review, publish).
 */

/** All admin permission action keys. */
export const AdminPermission = {
  // Sites
  ManageSites: 'manage_sites',
  // Content models
  ManageContentModels: 'manage_content_models',
  // Content workflow
  CreateContent: 'create_content',
  EditContent: 'edit_content',
  SubmitReview: 'submit_review',
  PublishContent: 'publish_content',
  DeleteContent: 'delete_content',
  // Taxonomy
  ManageTaxonomy: 'manage_taxonomy',
  // Media
  ManageMedia: 'manage_media',
  // Frontend users
  ManageUsers: 'manage_users',
  // Membership
  ManageMembership: 'manage_membership',
  // Orders
  ManageOrders: 'manage_orders',
  // Payment records
  ManagePayments: 'manage_payments',
  // API keys
  ManageApiKeys: 'manage_api_keys',
  // Operation logs
  ViewOperationLogs: 'view_operation_logs',
  // Agent / MCP interface usage
  UseAgentInterface: 'use_agent_interface',
  // Admin-user + role management (RBAC)
  ManageAdminUsers: 'manage_admin_users',
} as const;
export type AdminPermission =
  (typeof AdminPermission)[keyof typeof AdminPermission];

/** Frozen list of all admin permission actions. */
export const ADMIN_PERMISSIONS: readonly AdminPermission[] = Object.freeze(
  Object.values(AdminPermission),
);

const ADMIN_PERMISSION_SET = new Set<string>(ADMIN_PERMISSIONS);

/** Returns true if the action is a known admin permission. */
export function isAdminPermission(action: string): action is AdminPermission {
  return ADMIN_PERMISSION_SET.has(action);
}

/**
 * Default permission sets for preset roles (phase 1).
 *
 * These are seed defaults only — admins may modify any role's permissions.
 * - super_admin: all permissions.
 * - site_admin: everything except platform-wide site management is still
 *   granted here for phase 1 simplicity (site scoping is enforced separately).
 * - editor: full content lifecycle including publish, plus taxonomy/media.
 * - author: create/edit/submit but NOT publish or delete.
 * - customer_service: user/order/payment/membership visibility + management.
 * - agent: maps to the Agent allow-list equivalents; never publish/delete.
 */
export const PRESET_ROLE_PERMISSIONS: Record<string, AdminPermission[]> = {
  super_admin: [...ADMIN_PERMISSIONS],
  site_admin: [
    AdminPermission.ManageContentModels,
    AdminPermission.CreateContent,
    AdminPermission.EditContent,
    AdminPermission.SubmitReview,
    AdminPermission.PublishContent,
    AdminPermission.DeleteContent,
    AdminPermission.ManageTaxonomy,
    AdminPermission.ManageMedia,
    AdminPermission.ManageUsers,
    AdminPermission.ManageMembership,
    AdminPermission.ManageOrders,
    AdminPermission.ManagePayments,
    AdminPermission.ManageApiKeys,
    AdminPermission.ViewOperationLogs,
    AdminPermission.UseAgentInterface,
    // NOTE: manage_admin_users is intentionally NOT granted to site_admin.
    // Admin-user + role management is platform-admin only — granting it to a
    // site-scoped role would let a site admin mint super_admins or edit role
    // permissions and escalate to platform level. Enforced both here and by
    // requirePlatformAdmin on the routes (defense in depth).
  ],
  editor: [
    AdminPermission.CreateContent,
    AdminPermission.EditContent,
    AdminPermission.SubmitReview,
    AdminPermission.PublishContent,
    AdminPermission.ManageTaxonomy,
    AdminPermission.ManageMedia,
  ],
  author: [
    AdminPermission.CreateContent,
    AdminPermission.EditContent,
    AdminPermission.SubmitReview,
    AdminPermission.ManageMedia,
  ],
  customer_service: [
    AdminPermission.ManageUsers,
    AdminPermission.ManageMembership,
    AdminPermission.ManageOrders,
    AdminPermission.ManagePayments,
  ],
  agent: [
    AdminPermission.CreateContent,
    AdminPermission.EditContent,
    AdminPermission.SubmitReview,
    AdminPermission.ManageMedia,
  ],
};
