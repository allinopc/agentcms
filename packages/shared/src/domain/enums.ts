/**
 * Core domain enums shared across server, admin, and agent contracts.
 *
 * Values mirror the phase-1 design document.
 * Stored values are stable string literals; do not rename without a migration.
 */

/** Tenant (site) lifecycle status. */
export const TenantStatus = {
  Active: 'active',
  Disabled: 'disabled',
} as const;
export type TenantStatus = (typeof TenantStatus)[keyof typeof TenantStatus];

/** Content entry workflow status. */
export const ContentStatus = {
  Draft: 'draft',
  Review: 'review',
  Published: 'published',
  Archived: 'archived',
} as const;
export type ContentStatus = (typeof ContentStatus)[keyof typeof ContentStatus];

/** Review state of a content entry. */
export const ReviewStatus = {
  NotSubmitted: 'not_submitted',
  Pending: 'pending',
  Approved: 'approved',
  Rejected: 'rejected',
} as const;
export type ReviewStatus = (typeof ReviewStatus)[keyof typeof ReviewStatus];

/**
 * Content access levels (design document section 6).
 * public / login-required / member / specific plan / paid / password-protected.
 */
export const ContentAccessLevel = {
  Public: 'public',
  LoginRequired: 'login_required',
  Member: 'member',
  SpecificPlan: 'specific_plan',
  Paid: 'paid',
  Password: 'password',
} as const;
export type ContentAccessLevel =
  (typeof ContentAccessLevel)[keyof typeof ContentAccessLevel];

/**
 * Backend (admin) roles (design document section 7).
 * Roles map to configurable permission sets; these are the preset role keys.
 */
export const AdminRole = {
  SuperAdmin: 'super_admin',
  SiteAdmin: 'site_admin',
  Editor: 'editor',
  Author: 'author',
  CustomerService: 'customer_service',
  Agent: 'agent',
} as const;
export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];

/** Frontend (site) user account status (design document section 3). */
export const UserStatus = {
  Active: 'active',
  Disabled: 'disabled',
  PendingVerification: 'pending_verification',
} as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

/** Content model field types supported in phase 1 (9 types). */
export const ContentFieldType = {
  Text: 'text',
  RichText: 'richText',
  Number: 'number',
  Boolean: 'boolean',
  Date: 'date',
  Media: 'media',
  Select: 'select',
  Relation: 'relation',
  Json: 'json',
} as const;
export type ContentFieldType =
  (typeof ContentFieldType)[keyof typeof ContentFieldType];

/** Actor types recorded in operation logs. */
export const ActorType = {
  Admin: 'admin',
  FrontendUser: 'frontend_user',
  Agent: 'agent',
} as const;
export type ActorType = (typeof ActorType)[keyof typeof ActorType];

/**
 * Frontend-user verification token kinds (Phase 2). A single table backs email
 * verification, phone verification, and password reset; the type discriminates
 * intent so a reset token can never activate an account and vice versa.
 */
export const VerificationType = {
  EmailVerify: 'email_verify',
  PhoneVerify: 'phone_verify',
  PasswordReset: 'password_reset',
} as const;
export type VerificationType =
  (typeof VerificationType)[keyof typeof VerificationType];

/**
 * Membership plan types (design document section 4). Free/monthly/yearly are
 * fixed-duration (monthly = 30d, yearly = 365d); permanent never expires.
 */
export const PlanType = {
  Free: 'free',
  Monthly: 'monthly',
  Yearly: 'yearly',
  Permanent: 'permanent',
} as const;
export type PlanType = (typeof PlanType)[keyof typeof PlanType];

/**
 * Derived user membership status (design document section 4). Computed at read
 * time from a user's membership records + clock — never stored on the user row.
 *  - none      → no membership record
 *  - active    → a fixed-duration record whose window covers now
 *  - permanent → a permanent record (no end), not cancelled
 *  - expired   → had a fixed-duration record, all now past their end
 *  - cancelled → most recent record was cancelled before its end
 */
export const MembershipStatus = {
  None: 'none',
  Active: 'active',
  Expired: 'expired',
  Cancelled: 'cancelled',
  Permanent: 'permanent',
} as const;
export type MembershipStatus =
  (typeof MembershipStatus)[keyof typeof MembershipStatus];

/**
 * Order product types (design document section 5). Phase 4 supports purchasing
 * a membership plan or unlocking a single piece of paid content.
 */
export const ProductType = {
  MembershipPlan: 'membership_plan',
  PaidContent: 'paid_content',
} as const;
export type ProductType = (typeof ProductType)[keyof typeof ProductType];

/**
 * Order payment status (design document section 5). State machine transitions
 * are enforced by the shared order domain logic:
 *  - pending  → paid | closed | failed
 *  - failed   → pending (retry) | closed
 *  - paid     → refunded
 *  - closed / refunded are terminal.
 */
export const OrderStatus = {
  Pending: 'pending',
  Paid: 'paid',
  Closed: 'closed',
  Refunded: 'refunded',
  Failed: 'failed',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

/**
 * Payment methods (design document section 5). v1 ships manual confirmation;
 * wechat/alipay/stripe are wired through the provider abstraction with stub
 * providers until real SDKs are integrated in later sub-phases.
 */
export const PaymentMethod = {
  Manual: 'manual',
  WechatPay: 'wechat_pay',
  Alipay: 'alipay',
  Stripe: 'stripe',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/**
 * Payment platform recorded on a payment record / callback (design document
 * section 9.4). Mirrors PaymentMethod minus the abstract "manual" channel.
 */
export const PaymentPlatform = {
  Manual: 'manual',
  WechatPay: 'wechat_pay',
  Alipay: 'alipay',
  Stripe: 'stripe',
  /** Allinpay "Shouyinbao" (SYB) H5 cashier. */
  Allinpay: 'allinpay',
} as const;
export type PaymentPlatform =
  (typeof PaymentPlatform)[keyof typeof PaymentPlatform];

/**
 * Payment record status (design document section 5/9.4). A payment row tracks a
 * single attempt against a provider; success drives the order to paid.
 */
export const PaymentStatus = {
  Pending: 'pending',
  Succeeded: 'succeeded',
  Failed: 'failed',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];
