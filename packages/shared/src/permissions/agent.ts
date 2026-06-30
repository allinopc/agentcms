/**
 * Agent / MCP permission boundary (design document section 10).
 *
 * SECURITY-CRITICAL: the allowed and forbidden lists are the single source of
 * truth for what an Agent API key may do. A forbidden action must never appear
 * in the allowed list. API key scope validation references these.
 *
 * NOTE (owner decision): Publish and DeleteContent were moved from forbidden to
 * allowed so an Agent can publish and delete content directly, bypassing human
 * review. This deliberately widens the original phase-1 boundary (agents were
 * draft-only). Each key still only gets the actions selected in its scope, so a
 * narrower key can still be issued.
 */

/** Actions an Agent is allowed to perform. */
export const AgentAllowedAction = {
  ReadContent: 'read_content',
  CreateDraft: 'create_draft',
  EditDraft: 'edit_draft',
  UploadMedia: 'upload_media',
  SubmitReview: 'submit_review',
  ReadVersions: 'read_versions',
  Publish: 'publish',
  DeleteContent: 'delete_content',
} as const;
export type AgentAllowedAction =
  (typeof AgentAllowedAction)[keyof typeof AgentAllowedAction];

/** Actions an Agent is explicitly forbidden from performing. */
export const AgentForbiddenAction = {
  ModifyUser: 'modify_user',
  ModifyMembership: 'modify_membership',
  ModifyOrder: 'modify_order',
  ModifyPayment: 'modify_payment',
} as const;
export type AgentForbiddenAction =
  (typeof AgentForbiddenAction)[keyof typeof AgentForbiddenAction];

/** Frozen list of allowed action values. */
export const AGENT_ALLOWED_ACTIONS: readonly AgentAllowedAction[] =
  Object.freeze(Object.values(AgentAllowedAction));

/** Frozen list of forbidden action values. */
export const AGENT_FORBIDDEN_ACTIONS: readonly AgentForbiddenAction[] =
  Object.freeze(Object.values(AgentForbiddenAction));

const ALLOWED_SET = new Set<string>(AGENT_ALLOWED_ACTIONS);
const FORBIDDEN_SET = new Set<string>(AGENT_FORBIDDEN_ACTIONS);

/** Returns true if the action is in the Agent allowed list. */
export function isAgentAllowedAction(
  action: string,
): action is AgentAllowedAction {
  return ALLOWED_SET.has(action);
}

/** Returns true if the action is in the Agent forbidden list. */
export function isAgentForbiddenAction(
  action: string,
): action is AgentForbiddenAction {
  return FORBIDDEN_SET.has(action);
}

/**
 * Validates that a requested API key scope contains only allowed Agent actions.
 * Rejects any forbidden action and any unknown action.
 */
export function isValidAgentScope(scope: readonly string[]): boolean {
  return scope.every((action) => isAgentAllowedAction(action));
}
