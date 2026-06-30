/**
 * Permission gate hook.
 *
 * Reads the current admin's permission set from the session store (populated by
 * GET /auth/me at login) and reports whether a given action is granted. Used to
 * conditionally render UI — the server still enforces every permission, so this
 * is an affordance, not a security boundary.
 */

import { useSessionStore } from '../store/session.js';

export function usePermission(action: string): boolean {
  const permissions = useSessionStore((s) => s.permissions);
  return permissions.includes(action);
}
