/**
 * Site-related API types + calls used by the admin SPA.
 *
 * Mirrors the backend `serializeSite` shape from
 * `routes/admin/sites.ts`. Kept local to the admin package to avoid coupling
 * the SPA to server internals beyond the wire contract.
 */

import { apiRequest } from './client.js';

export interface Site {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  status: string;
  defaultLocale: string;
  timezone: string;
}

interface SiteListResponse {
  items: Site[];
}

/** Fetches the sites the current admin may access. */
export async function fetchAccessibleSites(token: string): Promise<Site[]> {
  const data = await apiRequest<SiteListResponse>('/api/admin/sites', {
    token,
  });
  return data.items;
}

export interface CreateSitePayload {
  name: string;
  slug: string;
  defaultLocale?: string;
  timezone?: string;
}

/** Creates a site (requires manage_sites server-side). */
export async function createSiteRequest(
  token: string,
  payload: CreateSitePayload,
): Promise<Site> {
  return apiRequest<Site>('/api/admin/sites', {
    method: 'POST',
    token,
    body: payload,
  });
}

/** Fetches a single site by id (must be accessible to the admin). */
export async function fetchSite(token: string, id: string): Promise<Site> {
  return apiRequest<Site>(`/api/admin/sites/${id}`, { token });
}

/**
 * Permanently deletes a site (platform-admin only). Cascades all of the site's
 * content/orders/users/configs server-side — irreversible. `confirmSlug` must
 * equal the site's slug or the server rejects it.
 */
export async function deleteSiteRequest(
  token: string,
  id: string,
  confirmSlug: string,
): Promise<void> {
  await apiRequest(`/api/admin/sites/${id}`, {
    method: 'DELETE',
    token,
    body: { confirm: confirmSlug },
  });
}

export interface UpdateSitePayload {
  name?: string;
  domain?: string | null;
  defaultLocale?: string;
  timezone?: string;
}

/** Updates a site's general settings (requires manage_sites server-side). */
export async function updateSiteRequest(
  token: string,
  id: string,
  payload: UpdateSitePayload,
): Promise<Site> {
  return apiRequest<Site>(`/api/admin/sites/${id}`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

/** Secret-free view of a site's SMTP (email) config. */
export interface SmtpConfigView {
  configured: boolean;
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  fromAddress: string;
  hasPassword: boolean;
}

/** Payload to upsert a site's SMTP config. Password optional on update. */
export interface SmtpConfigPayload {
  host: string;
  port?: number;
  username?: string;
  fromAddress: string;
  /** New password; omit to keep the stored one. */
  password?: string;
  enabled?: boolean;
}

/** Reads a site's SMTP config (never returns the password value). */
export async function fetchSmtpConfig(
  token: string,
  siteId: string,
): Promise<SmtpConfigView> {
  return apiRequest<SmtpConfigView>(
    `/api/admin/sites/${siteId}/smtp`,
    { token },
  );
}

/** Upserts a site's SMTP config (requires manage_sites server-side). */
export async function saveSmtpConfig(
  token: string,
  siteId: string,
  payload: SmtpConfigPayload,
): Promise<SmtpConfigView> {
  return apiRequest<SmtpConfigView>(
    `/api/admin/sites/${siteId}/smtp`,
    { method: 'PUT', token, body: payload },
  );
}

/** Sends a test email through the site's resolved notifier. */
export async function sendSmtpTest(
  token: string,
  siteId: string,
  to: string,
): Promise<{ sent: boolean; to: string }> {
  return apiRequest<{ sent: boolean; to: string }>(
    `/api/admin/sites/${siteId}/smtp/test`,
    { method: 'POST', token, body: { to } },
  );
}

/** Secret-free view of a site's Allinpay (SYB) payment config. */
export interface AllinpayConfigView {
  configured: boolean;
  enabled: boolean;
  cusId: string;
  appId: string;
  signType: string;
  gatewayUrl: string;
  hasPrivateKey: boolean;
  hasPublicKey: boolean;
}

/** Payload to upsert a site's Allinpay config. Secrets optional on update. */
export interface AllinpayConfigPayload {
  cusId: string;
  appId: string;
  signType?: string;
  gatewayUrl: string;
  /** New private key; omit to keep the stored one. */
  privateKey?: string;
  /** New platform public key; omit to keep the stored one. */
  publicKey?: string;
  enabled?: boolean;
}

/** Reads a site's Allinpay payment config (never returns secret values). */
export async function fetchAllinpayConfig(
  token: string,
  siteId: string,
): Promise<AllinpayConfigView> {
  return apiRequest<AllinpayConfigView>(
    `/api/admin/sites/${siteId}/payments/allinpay`,
    { token },
  );
}

/** Upserts a site's Allinpay config (requires manage_sites server-side). */
export async function saveAllinpayConfig(
  token: string,
  siteId: string,
  payload: AllinpayConfigPayload,
): Promise<AllinpayConfigView> {
  return apiRequest<AllinpayConfigView>(
    `/api/admin/sites/${siteId}/payments/allinpay`,
    { method: 'PUT', token, body: payload },
  );
}

/** Secret-free view of a site's Stripe payment config. */
export interface StripeConfigView {
  configured: boolean;
  enabled: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
}

/** Payload to upsert a site's Stripe config. Secrets optional on update. */
export interface StripeConfigPayload {
  /** New secret key (sk_...); omit to keep the stored one. */
  secretKey?: string;
  /** New webhook signing secret (whsec_...); omit to keep the stored one. */
  webhookSecret?: string;
  enabled?: boolean;
}

/** Reads a site's Stripe payment config (never returns secret values). */
export async function fetchStripeConfig(
  token: string,
  siteId: string,
): Promise<StripeConfigView> {
  return apiRequest<StripeConfigView>(
    `/api/admin/sites/${siteId}/payments/stripe`,
    { token },
  );
}

/** Upserts a site's Stripe config (requires manage_sites server-side). */
export async function saveStripeConfig(
  token: string,
  siteId: string,
  payload: StripeConfigPayload,
): Promise<StripeConfigView> {
  return apiRequest<StripeConfigView>(
    `/api/admin/sites/${siteId}/payments/stripe`,
    { method: 'PUT', token, body: payload },
  );
}

/** Secret-free view of a site's Alipay payment config. */
export interface AlipayConfigView {
  configured: boolean;
  enabled: boolean;
  appId: string;
  gatewayUrl: string;
  hasPrivateKey: boolean;
  hasPublicKey: boolean;
}

/** Payload to upsert a site's Alipay config. Secrets optional on update. */
export interface AlipayConfigPayload {
  appId: string;
  gatewayUrl: string;
  /** New private key; omit to keep the stored one. */
  privateKey?: string;
  /** New platform public key; omit to keep the stored one. */
  publicKey?: string;
  enabled?: boolean;
}

/** Reads a site's Alipay payment config (never returns secret values). */
export async function fetchAlipayConfig(
  token: string,
  siteId: string,
): Promise<AlipayConfigView> {
  return apiRequest<AlipayConfigView>(
    `/api/admin/sites/${siteId}/payments/alipay`,
    { token },
  );
}

/** Upserts a site's Alipay config (requires manage_sites server-side). */
export async function saveAlipayConfig(
  token: string,
  siteId: string,
  payload: AlipayConfigPayload,
): Promise<AlipayConfigView> {
  return apiRequest<AlipayConfigView>(
    `/api/admin/sites/${siteId}/payments/alipay`,
    { method: 'PUT', token, body: payload },
  );
}
