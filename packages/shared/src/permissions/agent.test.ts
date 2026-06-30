import { describe, it, expect } from 'vitest';
import {
  AGENT_ALLOWED_ACTIONS,
  AGENT_FORBIDDEN_ACTIONS,
  isAgentAllowedAction,
  isAgentForbiddenAction,
  isValidAgentScope,
} from './agent.js';

describe('agent permission constants', () => {
  it('allowed list contains the eight permitted actions (incl. publish/delete)', () => {
    expect([...AGENT_ALLOWED_ACTIONS].sort()).toEqual(
      [
        'read_content',
        'create_draft',
        'edit_draft',
        'upload_media',
        'submit_review',
        'read_versions',
        'publish',
        'delete_content',
      ].sort(),
    );
  });

  it('forbidden list contains only the user/commerce mutations', () => {
    expect([...AGENT_FORBIDDEN_ACTIONS].sort()).toEqual(
      [
        'modify_user',
        'modify_membership',
        'modify_order',
        'modify_payment',
      ].sort(),
    );
  });

  it('no forbidden action leaks into the allowed list', () => {
    for (const forbidden of AGENT_FORBIDDEN_ACTIONS) {
      expect(isAgentAllowedAction(forbidden)).toBe(false);
    }
  });

  it('lists are frozen to prevent mutation', () => {
    expect(Object.isFrozen(AGENT_ALLOWED_ACTIONS)).toBe(true);
    expect(Object.isFrozen(AGENT_FORBIDDEN_ACTIONS)).toBe(true);
  });

  it('classifies allowed and forbidden actions', () => {
    expect(isAgentAllowedAction('read_content')).toBe(true);
    expect(isAgentAllowedAction('publish')).toBe(true);
    expect(isAgentAllowedAction('delete_content')).toBe(true);
    expect(isAgentForbiddenAction('publish')).toBe(false);
    expect(isAgentForbiddenAction('modify_user')).toBe(true);
    expect(isAgentForbiddenAction('read_content')).toBe(false);
  });

  it('validates scopes, rejecting forbidden and unknown actions', () => {
    expect(isValidAgentScope(['read_content', 'create_draft'])).toBe(true);
    expect(isValidAgentScope(['read_content', 'publish'])).toBe(true);
    expect(isValidAgentScope(['delete_content'])).toBe(true);
    expect(isValidAgentScope(['modify_user'])).toBe(false);
    expect(isValidAgentScope(['totally_unknown'])).toBe(false);
    expect(isValidAgentScope([])).toBe(true);
  });
});
