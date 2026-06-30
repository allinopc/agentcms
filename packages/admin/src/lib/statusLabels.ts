/**
 * Human-friendly labels + colors for raw backend enum strings.
 *
 * Non-technical users read 'not_submitted' / 'pending_verification' as bugs.
 * Each map turns a domain's enum value into a Chinese label and an antd Tag
 * color. Unknown values fall back to the raw string with a neutral color, so a
 * new backend status degrades gracefully instead of rendering blank.
 *
 * Labels intentionally live here (not i18n namespaces) because they are a
 * single tight value→label table shared across many pages; centralizing keeps
 * the mapping consistent and one-edit-wide.
 */

export interface StatusMeta {
  label: string;
  color: string;
}

type StatusMap = Record<string, StatusMeta>;

/** content_entries.status */
export const CONTENT_STATUS: StatusMap = {
  draft: { label: '草稿', color: 'default' },
  published: { label: '已发布', color: 'green' },
};

/** content_entries.review_status */
export const REVIEW_STATUS: StatusMap = {
  not_submitted: { label: '未提交', color: 'default' },
  pending: { label: '待审核', color: 'gold' },
  approved: { label: '已通过', color: 'green' },
  rejected: { label: '已退回', color: 'red' },
};

/** frontend_users.status */
export const USER_STATUS: StatusMap = {
  active: { label: '正常', color: 'green' },
  disabled: { label: '已禁用', color: 'red' },
  pending_verification: { label: '待验证', color: 'gold' },
};

/** membership_plans.type */
export const PLAN_TYPE: StatusMap = {
  free: { label: '免费', color: 'default' },
  monthly: { label: '月度', color: 'blue' },
  yearly: { label: '年度', color: 'purple' },
  permanent: { label: '永久', color: 'gold' },
};

/** derived membership status */
export const MEMBERSHIP_STATUS: StatusMap = {
  none: { label: '非会员', color: 'default' },
  active: { label: '有效会员', color: 'green' },
  expired: { label: '已过期', color: 'red' },
  cancelled: { label: '已取消', color: 'default' },
  permanent: { label: '永久会员', color: 'gold' },
};

/** orders.status */
export const ORDER_STATUS: StatusMap = {
  pending: { label: '待支付', color: 'gold' },
  paid: { label: '已支付', color: 'green' },
  closed: { label: '已关闭', color: 'default' },
  refunded: { label: '已退款', color: 'cyan' },
  failed: { label: '支付失败', color: 'red' },
};

/** content access level */
export const ACCESS_LEVEL: StatusMap = {
  public: { label: '所有人可见', color: 'green' },
  login_required: { label: '需登录', color: 'blue' },
  member: { label: '仅会员', color: 'purple' },
  specific_plan: { label: '指定套餐', color: 'purple' },
  paid: { label: '单独付费', color: 'gold' },
  password: { label: '密码访问', color: 'orange' },
};

/** Looks up a value in a map, falling back to the raw string. */
export function statusMeta(map: StatusMap, value: string): StatusMeta {
  return map[value] ?? { label: value, color: 'default' };
}
