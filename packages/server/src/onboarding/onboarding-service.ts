/**
 * Agent onboarding guide builder (Phase 7).
 *
 * Pure function: given a site, its content models, and an API key's granted
 * scope, produces a human-readable onboarding guide for integrating an external
 * Agent / MCP client. It documents the Public, Agent, and MCP surfaces and the
 * key's allowed actions.
 *
 * Security constraints (enforced by construction, not by trust):
 *  - never emits a secret (the plaintext key is shown once at creation by the
 *    key route; this builder only ever receives a key *name* + scope);
 *  - never recommends publish/delete or any forbidden action — it lists only
 *    the key's allow-listed scope;
 *  - tenant-scoped: it only ever sees one site's models (the caller passes a
 *    tenant-scoped list), so no cross-tenant data can leak.
 */

import {
  AGENT_ALLOWED_ACTIONS,
  isAgentAllowedAction,
} from '@agentcms/shared';

export interface OnboardingModel {
  name: string;
  slug: string;
}

export interface OnboardingInput {
  site: { name: string; slug: string };
  models: OnboardingModel[];
  /** The API key's name (never its secret) and granted scope. */
  apiKey: { name: string; scope: readonly string[] };
  /** Base URL the integrator calls, e.g. "https://cms.example.com". */
  baseUrl: string;
}

export interface OnboardingGuide {
  site: { name: string; slug: string };
  /** Markdown guide ready to hand to an integrator. */
  markdown: string;
}

/** Maps each allowed action to a one-line capability description. */
const ACTION_DESCRIPTIONS: Record<string, string> = {
  read_content: 'Read content entries and their details.',
  create_draft: 'Create draft content (never published directly).',
  edit_draft: 'Edit existing drafts or rejected entries.',
  upload_media: 'Upload media files.',
  submit_review: 'Submit a draft for human review.',
  read_versions: 'Read version history of content entries.',
};

/** Builds the onboarding guide markdown. Pure; no I/O. */
export function buildAgentOnboarding(input: OnboardingInput): OnboardingGuide {
  const { site, models, apiKey, baseUrl } = input;
  const base = baseUrl.replace(/\/+$/, '');

  // Only surface allow-listed scope actions; anything else is dropped so a
  // misconfigured key can never advertise a forbidden capability.
  const grantedActions = apiKey.scope.filter(isAgentAllowedAction);

  const capabilities = grantedActions
    .map((a) => `- \`${a}\` — ${ACTION_DESCRIPTIONS[a] ?? a}`)
    .join('\n');

  const modelLines = models.length
    ? models.map((m) => `- **${m.name}** (\`${m.slug}\`)`).join('\n')
    : '_No content models defined yet._';

  const markdown = `# Agent Integration Guide — ${site.name}

This guide explains how an external Agent or MCP client integrates with the
**${site.name}** site (\`${site.slug}\`). Authenticate every request with the
API key named **${apiKey.name}**. Send the key in the \`x-api-key\` header (or
\`Authorization: Bearer <key>\`). The key's plaintext is shown only once at
creation — store it securely; it is never retrievable afterward.

> An Agent can read content, author drafts, upload media, and submit for review.
> It can **never** publish, delete, or modify users, memberships, orders, or
> payments. Publishing is always a human action in the admin UI.

## Content models

${modelLines}

## Your key's capabilities

${capabilities || '_This key has no granted actions._'}

## Surfaces

### Public API (no key required)
- \`GET ${base}/api/public/content?site=${site.slug}\` — list published content.
- \`GET ${base}/api/public/content/:modelSlug/:entrySlug\` — read one published entry.

### Agent API (key required)
- \`GET ${base}/api/agent/content\` — list this site's content.
- \`POST ${base}/api/agent/content\` — create a draft (status is always draft).
- \`PATCH ${base}/api/agent/content/:id\` — edit a draft.
- \`POST ${base}/api/agent/content/:id/submit\` — submit for review.
- \`POST ${base}/api/agent/media\` — upload media (multipart \`file\`).

### MCP (key required)
- Endpoint: \`${base}/api/mcp\` (Streamable HTTP transport).
- Authenticate with the same API key (\`x-api-key\` header).
- Available tools match your key's capabilities listed above.
`;

  return { site: { name: site.name, slug: site.slug }, markdown };
}

/** All actions an Agent key may ever be granted (for reference/UX). */
export const ALL_AGENT_ACTIONS = AGENT_ALLOWED_ACTIONS;
