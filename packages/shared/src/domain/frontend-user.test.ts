import { describe, it, expect } from 'vitest';
import {
  validateRegistration,
  isValidEmail,
  isValidPhone,
  isValidUsername,
  isStrongPassword,
  MIN_PASSWORD_LENGTH,
} from './frontend-user.js';

describe('frontend-user field validators', () => {
  it('accepts a normal email and rejects malformed ones', () => {
    expect(isValidEmail('user@example.com')).toBe(true);
    expect(isValidEmail('a.b+tag@sub.example.co')).toBe(true);
    expect(isValidEmail('no-at-sign')).toBe(false);
    expect(isValidEmail('two@@example.com')).toBe(false);
    expect(isValidEmail('spaces in@example.com')).toBe(false);
  });

  it('accepts E.164-ish phones and rejects junk', () => {
    expect(isValidPhone('+8613800138000')).toBe(true);
    expect(isValidPhone('13800138000')).toBe(true);
    expect(isValidPhone('12')).toBe(false);
    expect(isValidPhone('+1-555-0100')).toBe(false);
  });

  it('accepts letter-led usernames and rejects bad ones', () => {
    expect(isValidUsername('alice')).toBe(true);
    expect(isValidUsername('a_b-c1')).toBe(true);
    expect(isValidUsername('1abc')).toBe(false); // must start with a letter
    expect(isValidUsername('ab')).toBe(false); // too short
    expect(isValidUsername('has space')).toBe(false);
  });

  it('requires a minimum password length', () => {
    expect(isStrongPassword('x'.repeat(MIN_PASSWORD_LENGTH))).toBe(true);
    expect(isStrongPassword('x'.repeat(MIN_PASSWORD_LENGTH - 1))).toBe(false);
  });
});

describe('validateRegistration', () => {
  it('accepts a valid email registration', () => {
    const r = validateRegistration({
      email: 'user@example.com',
      password: 'supersecret',
    });
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual({});
  });

  it('accepts a valid phone-only registration', () => {
    const r = validateRegistration({
      phone: '+8613800138000',
      password: 'supersecret',
    });
    expect(r.ok).toBe(true);
  });

  it('requires at least one of email or phone', () => {
    const r = validateRegistration({ password: 'supersecret' });
    expect(r.ok).toBe(false);
    expect(r.errors.identifier).toEqual(['email_or_phone_required']);
  });

  it('flags a weak password', () => {
    const r = validateRegistration({
      email: 'user@example.com',
      password: '123',
    });
    expect(r.ok).toBe(false);
    expect(r.errors.password).toEqual(['too_weak']);
  });

  it('flags a missing password', () => {
    const r = validateRegistration({ email: 'user@example.com' });
    expect(r.ok).toBe(false);
    expect(r.errors.password).toEqual(['required']);
  });

  it('flags a malformed email even when phone is valid', () => {
    const r = validateRegistration({
      email: 'bad',
      phone: '13800138000',
      password: 'supersecret',
    });
    expect(r.ok).toBe(false);
    expect(r.errors.email).toEqual(['invalid_format']);
  });

  it('validates username only when provided', () => {
    const ok = validateRegistration({
      email: 'user@example.com',
      username: 'alice',
      password: 'supersecret',
    });
    expect(ok.ok).toBe(true);

    const bad = validateRegistration({
      email: 'user@example.com',
      username: '1',
      password: 'supersecret',
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.username).toEqual(['invalid_format']);
  });
});
