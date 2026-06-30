import { describe, it, expect } from 'vitest';
import {
  ContentStatus,
  ReviewStatus,
  ContentAccessLevel,
  AdminRole,
  UserStatus,
  ContentFieldType,
  TenantStatus,
  ActorType,
} from './enums.js';

describe('domain enums', () => {
  it('content status covers draft, review, published, archived', () => {
    expect(Object.values(ContentStatus)).toEqual([
      'draft',
      'review',
      'published',
      'archived',
    ]);
  });

  it('review status covers the full workflow', () => {
    expect(Object.values(ReviewStatus)).toContain('not_submitted');
    expect(Object.values(ReviewStatus)).toContain('pending');
    expect(Object.values(ReviewStatus)).toContain('approved');
    expect(Object.values(ReviewStatus)).toContain('rejected');
  });

  it('access levels cover all six design-document levels', () => {
    expect(Object.values(ContentAccessLevel).sort()).toEqual(
      [
        'public',
        'login_required',
        'member',
        'specific_plan',
        'paid',
        'password',
      ].sort(),
    );
  });

  it('admin roles cover the seven preset roles', () => {
    expect(Object.values(AdminRole)).toContain('super_admin');
    expect(Object.values(AdminRole)).toContain('site_admin');
    expect(Object.values(AdminRole)).toContain('editor');
    expect(Object.values(AdminRole)).toContain('author');
    expect(Object.values(AdminRole)).toContain('customer_service');
    expect(Object.values(AdminRole)).toContain('agent');
  });

  it('user status covers active, disabled, pending verification', () => {
    expect(Object.values(UserStatus).sort()).toEqual(
      ['active', 'disabled', 'pending_verification'].sort(),
    );
  });

  it('content field types cover the nine phase-1 types', () => {
    expect(Object.values(ContentFieldType)).toHaveLength(9);
    expect(Object.values(ContentFieldType)).toEqual([
      'text',
      'richText',
      'number',
      'boolean',
      'date',
      'media',
      'select',
      'relation',
      'json',
    ]);
  });

  it('tenant status and actor type are defined', () => {
    expect(Object.values(TenantStatus)).toEqual(['active', 'disabled']);
    expect(Object.values(ActorType)).toEqual([
      'admin',
      'frontend_user',
      'agent',
    ]);
  });
});
