import { describe, it, expect } from 'vitest';
import {
  AdminPermission,
  ADMIN_PERMISSIONS,
  isAdminPermission,
  PRESET_ROLE_PERMISSIONS,
} from './admin.js';

describe('admin permissions', () => {
  it('covers the design-document section 7 permission items', () => {
    // Spot-check the key management areas are all represented.
    const expected = [
      'manage_sites',
      'manage_content_models',
      'create_content',
      'edit_content',
      'submit_review',
      'publish_content',
      'manage_media',
      'manage_users',
      'manage_membership',
      'manage_orders',
      'manage_payments',
      'manage_api_keys',
      'view_operation_logs',
      'use_agent_interface',
    ];
    for (const action of expected) {
      expect(ADMIN_PERMISSIONS).toContain(action);
    }
  });

  it('recognizes known permissions and rejects unknown ones', () => {
    expect(isAdminPermission(AdminPermission.PublishContent)).toBe(true);
    expect(isAdminPermission('not_a_real_permission')).toBe(false);
  });

  it('super_admin holds every permission', () => {
    expect(PRESET_ROLE_PERMISSIONS.super_admin).toEqual([...ADMIN_PERMISSIONS]);
  });

  it('author cannot publish or delete content by default', () => {
    const author = PRESET_ROLE_PERMISSIONS.author;
    expect(author).toContain(AdminPermission.CreateContent);
    expect(author).not.toContain(AdminPermission.PublishContent);
    expect(author).not.toContain(AdminPermission.DeleteContent);
  });

  it('agent role cannot publish or delete content by default', () => {
    const agent = PRESET_ROLE_PERMISSIONS.agent;
    expect(agent).not.toContain(AdminPermission.PublishContent);
    expect(agent).not.toContain(AdminPermission.DeleteContent);
  });
});
