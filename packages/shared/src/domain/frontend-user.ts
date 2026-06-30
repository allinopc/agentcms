/**
 * Frontend-user registration & credential validation (shared by server + admin).
 *
 * Single source of truth so the public registration form and the backend agree
 * on what a valid email, phone, username, and password look like. Phase-2
 * registration requires at least one contact identifier (email or phone); the
 * username is optional and only constrained when provided.
 *
 * Checks are intentionally simple and representation-level — they do not query
 * the database (uniqueness is enforced server-side against the tenant).
 */

/** Email: a pragmatic single-@ shape, not full RFC 5322. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Phone: optional leading +, then 7–15 digits (E.164-ish, lenient). */
const PHONE_RE = /^\+?[0-9]{7,15}$/;

/** Username: 3–32 chars, letters/digits/underscore/hyphen, letter-led. */
const USERNAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]{2,31}$/;

/** Minimum password length accepted at registration / reset. */
export const MIN_PASSWORD_LENGTH = 8;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function isValidPhone(value: string): boolean {
  return PHONE_RE.test(value.trim());
}

export function isValidUsername(value: string): boolean {
  return USERNAME_RE.test(value.trim());
}

/** A strong-enough password for phase-2: at least MIN_PASSWORD_LENGTH chars. */
export function isStrongPassword(value: string): boolean {
  return typeof value === 'string' && value.length >= MIN_PASSWORD_LENGTH;
}

/** Registration input as received from the public API / admin form. */
export interface RegistrationInput {
  email?: string | null;
  phone?: string | null;
  username?: string | null;
  password?: string | null;
  nickname?: string | null;
}

export interface RegistrationValidationResult {
  ok: boolean;
  /** Per-field error codes, keyed by field name. */
  errors: Record<string, string[]>;
}

/**
 * Validates a registration payload. Requires a valid password and at least one
 * of a valid email or valid phone. Username is optional but validated when a
 * non-empty value is supplied.
 */
export function validateRegistration(
  input: RegistrationInput,
): RegistrationValidationResult {
  const errors: Record<string, string[]> = {};

  const email = input.email?.trim() ?? '';
  const phone = input.phone?.trim() ?? '';
  const username = input.username?.trim() ?? '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (email && !isValidEmail(email)) {
    errors.email = ['invalid_format'];
  }
  if (phone && !isValidPhone(phone)) {
    errors.phone = ['invalid_format'];
  }
  if (username && !isValidUsername(username)) {
    errors.username = ['invalid_format'];
  }
  if (!email && !phone) {
    // Need at least one contact identifier to verify and to log in with.
    errors.identifier = ['email_or_phone_required'];
  }
  if (!password) {
    errors.password = ['required'];
  } else if (!isStrongPassword(password)) {
    errors.password = ['too_weak'];
  }

  return { ok: Object.keys(errors).length === 0, errors };
}
