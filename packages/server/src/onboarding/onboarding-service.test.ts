/**
 * Agent onboarding builder tests (Phase 7).
 *
 * Pure unit tests (no DB). Assert the security-relevant guarantees: the guide
 * lists only the key's allow-listed scope, never a forbidden action, never a
 * secret, and reflects the site + models it was given.
 */

import { describe, it, expect } from 'vitest';
import {
  AGENT_FORBIDDEN_ACTIONS,
  AgentAllowedAction,
} from '@agentcms/shared';
import { buildAgentOnboarding } from './onboarding-service.js';

const BASE = {
  site: { name: 'Acme', slug: 'acme' },
  models: [{ name: 'Post', slug: 'post' }],
  baseUrl: 'https://cms.example.com/',
};

describe('buildAgentOnboarding', () => {
  it('lists only the granted allow-listed actions', () => {
    const { markdown } = buildAgentOnboarding({
      ...BASE,
      apiKey: {
        name: 'blog-bot',
        scope: [AgentAllowedAction.ReadContent, AgentAllowedAction.CreateDraft],
      },
    });
    expect(markdown).toContain('`read_content`');
    expect(markdown).toContain('`create_draft`');
    // An action not in scope is not listed as a capability.
    expect(markdown).not.toContain('`edit_draft` —');
  });

  it('never emits a forbidden action, even if scope is polluted', () => {
    const { markdown } = buildAgentOnboarding({
      ...BASE,
      apiKey: {
        name: 'bad',
        scope: [
          AgentAllowedAction.ReadContent,
          ...AGENT_FORBIDDEN_ACTIONS, // publish/delete/modify_* — must be dropped
        ],
      },
    });
    for (const forbidden of AGENT_FORBIDDEN_ACTIONS) {
      expect(markdown).not.toContain(`\`${forbidden}\``);
    }
    // It also states publishing is a human action.
    expect(markdown.toLowerCase()).toContain('never');
  });

  it('includes the site, models, key name, and all three surfaces', () => {
    const { markdown } = buildAgentOnboarding({
      ...BASE,
      apiKey: { name: 'blog-bot', scope: [AgentAllowedAction.ReadContent] },
    });
    expect(markdown).toContain('Acme');
    expect(markdown).toContain('`post`');
    expect(markdown).toContain('blog-bot');
    expect(markdown).toContain('/api/public/content');
    expect(markdown).toContain('/api/agent/content');
    expect(markdown).toContain('/api/mcp');
    // Trailing slash on baseUrl is normalized.
    expect(markdown).not.toContain('example.com//api');
  });

  it('never contains anything resembling a secret', () => {
    const { markdown } = buildAgentOnboarding({
      ...BASE,
      apiKey: { name: 'blog-bot', scope: [AgentAllowedAction.ReadContent] },
    });
    // The builder only ever receives a name + scope, so no key plaintext can
    // appear. Guard against an accidental literal prefix leak (ak_...).
    expect(markdown).not.toMatch(/ak_[A-Za-z0-9]/);
  });
});
