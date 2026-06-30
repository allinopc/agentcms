/**
 * Content access decision tests (Task 9.1).
 *
 * Pure-logic tests; the password level uses the real hashPassword/verifyPassword
 * so the hashing contract is exercised end-to-end.
 */

import { describe, it, expect } from 'vitest';
import { ContentAccessLevel, UserStatus } from '@agentcms/shared';
import { checkContentAccess, type Viewer } from './content-access-service.js';
import { hashPassword } from '../auth/password.js';

const anonymous: Viewer = { user: null };
const activeUser: Viewer = {
  user: { id: 'u1', tenantId: 't1', status: UserStatus.Active },
};
const disabledUser: Viewer = {
  user: { id: 'u2', tenantId: 't1', status: UserStatus.Disabled },
};

function subject(
  accessLevel: string,
  accessPasswordHash: string | null = null,
) {
  return { accessLevel, accessPasswordHash };
}

describe('public content', () => {
  it('allows anonymous viewers', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Public),
      anonymous,
    );
    expect(d.allowed).toBe(true);
  });
});

describe('login_required content', () => {
  it('denies anonymous viewers', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.LoginRequired),
      anonymous,
    );
    expect(d).toEqual({ allowed: false, reason: 'login_required' });
  });

  it('denies disabled users', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.LoginRequired),
      disabledUser,
    );
    expect(d).toEqual({ allowed: false, reason: 'user_disabled' });
  });

  it('allows an active logged-in user', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.LoginRequired),
      activeUser,
    );
    expect(d.allowed).toBe(true);
  });
});

describe('member content (Phase 3)', () => {
  const activeMember: Viewer = {
    user: { id: 'u1', tenantId: 't1', status: UserStatus.Active },
    membership: { isActiveMember: true, activePlanIds: ['plan-a'] },
  };
  const nonMember: Viewer = {
    user: { id: 'u1', tenantId: 't1', status: UserStatus.Active },
    membership: { isActiveMember: false, activePlanIds: [] },
  };

  it('denies anonymous (login required first)', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Member),
      anonymous,
    );
    expect(d).toEqual({ allowed: false, reason: 'login_required' });
  });

  it('denies a logged-in non-member', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Member),
      nonMember,
    );
    expect(d).toEqual({ allowed: false, reason: 'membership_required' });
  });

  it('denies a disabled user even if flagged active member', async () => {
    const d = await checkContentAccess(subject(ContentAccessLevel.Member), {
      user: { id: 'u2', tenantId: 't1', status: UserStatus.Disabled },
      membership: { isActiveMember: true, activePlanIds: [] },
    });
    expect(d).toEqual({ allowed: false, reason: 'user_disabled' });
  });

  it('allows an active member', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Member),
      activeMember,
    );
    expect(d.allowed).toBe(true);
  });
});

describe('specific_plan content (Phase 3)', () => {
  function planSubject(requiredPlanId: string | null) {
    return {
      accessLevel: ContentAccessLevel.SpecificPlan,
      accessPasswordHash: null,
      requiredPlanId,
    };
  }
  const holdsA: Viewer = {
    user: { id: 'u1', tenantId: 't1', status: UserStatus.Active },
    membership: { isActiveMember: true, activePlanIds: ['plan-a'] },
  };

  it('fails closed when the content has no required plan', async () => {
    const d = await checkContentAccess(planSubject(null), holdsA);
    expect(d).toEqual({ allowed: false, reason: 'plan_required' });
  });

  it('denies a member who does not hold the required plan', async () => {
    const d = await checkContentAccess(planSubject('plan-b'), holdsA);
    expect(d).toEqual({ allowed: false, reason: 'plan_required' });
  });

  it('allows a member holding the exact required plan', async () => {
    const d = await checkContentAccess(planSubject('plan-a'), holdsA);
    expect(d.allowed).toBe(true);
  });
});

describe('paid content (Phase 4)', () => {
  it('denies an anonymous viewer', async () => {
    const d = await checkContentAccess(
      {
        id: 'c1',
        accessLevel: ContentAccessLevel.Paid,
        accessPasswordHash: null,
      },
      anonymous,
    );
    expect(d).toEqual({ allowed: false, reason: 'login_required' });
  });

  it('denies a logged-in user who has not paid', async () => {
    const d = await checkContentAccess(
      {
        id: 'c1',
        accessLevel: ContentAccessLevel.Paid,
        accessPasswordHash: null,
      },
      { ...activeUser, paidContentIds: ['other'] },
    );
    expect(d).toEqual({ allowed: false, reason: 'payment_required' });
  });

  it('allows a user who holds a paid order for this content', async () => {
    const d = await checkContentAccess(
      {
        id: 'c1',
        accessLevel: ContentAccessLevel.Paid,
        accessPasswordHash: null,
      },
      { ...activeUser, paidContentIds: ['c1'] },
    );
    expect(d.allowed).toBe(true);
  });

  it('denies a disabled user even if paid', async () => {
    const d = await checkContentAccess(
      {
        id: 'c1',
        accessLevel: ContentAccessLevel.Paid,
        accessPasswordHash: null,
      },
      { ...disabledUser, paidContentIds: ['c1'] },
    );
    expect(d).toEqual({ allowed: false, reason: 'user_disabled' });
  });

  it('fails closed when paid content has no id to match', async () => {
    const d = await checkContentAccess(
      { accessLevel: ContentAccessLevel.Paid, accessPasswordHash: null },
      { ...activeUser, paidContentIds: ['c1'] },
    );
    expect(d).toEqual({ allowed: false, reason: 'payment_required' });
  });
});

describe('password-protected content', () => {
  it('denies when no password is supplied', async () => {
    const hash = await hashPassword('s3cret');
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Password, hash),
      anonymous,
    );
    expect(d).toEqual({ allowed: false, reason: 'password_required' });
  });

  it('denies an incorrect password', async () => {
    const hash = await hashPassword('s3cret');
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Password, hash),
      anonymous,
      { password: 'wrong' },
    );
    expect(d).toEqual({ allowed: false, reason: 'password_incorrect' });
  });

  it('allows the correct password', async () => {
    const hash = await hashPassword('s3cret');
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Password, hash),
      anonymous,
      { password: 's3cret' },
    );
    expect(d.allowed).toBe(true);
  });

  it('fails closed when password level has no stored hash', async () => {
    const d = await checkContentAccess(
      subject(ContentAccessLevel.Password, null),
      anonymous,
      { password: 'whatever' },
    );
    expect(d).toEqual({ allowed: false, reason: 'password_required' });
  });
});
