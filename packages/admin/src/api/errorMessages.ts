/**
 * Server error message → Chinese.
 *
 * The backend returns API messages in English (by design — the API contract is
 * English). The admin UI is Chinese-only, so we translate at the single point
 * where the client turns an error envelope into a thrown error (see
 * api/client.ts). Keyed by the exact server message string; an unmapped message
 * falls back to the raw server text so nothing is ever swallowed.
 *
 * Validation field-detail codes (the `details` map values like "required") are
 * translated separately by `translateDetailCode`.
 *
 * When the backend adds or changes a message, add the pair here. Kept as a flat
 * lookup rather than i18next keys because the input is the server string, not a
 * UI-owned key — a plain map is the smallest thing that works.
 */

const MESSAGE_ZH: Record<string, string> = {
  // Auth
  'Invalid email or password': '邮箱或密码错误',
  'Invalid credentials': '凭据无效',
  'Account is not active': '账号未激活',
  'Account no longer exists': '账号已不存在',
  'Authentication required': '请先登录',
  'Not authenticated': '请先登录',
  'Missing bearer token': '缺少登录凭据',
  'Invalid or expired token': '登录已过期，请重新登录',
  'Invalid refresh token': '登录已过期，请重新登录',
  'Invalid or expired reset token': '重置链接无效或已过期',
  'Invalid or expired verification token': '验证链接无效或已过期',
  'Current password is incorrect': '当前密码不正确',
  'Not an admin token': '需要管理员身份',
  'Not a frontend-user token': '令牌类型不正确',
  'Too many requests': '请求过于频繁，请稍后再试',

  // API key / agent
  'Missing API key': '缺少 API 密钥',
  'Invalid API key': 'API 密钥无效',

  // Authorization / tenant
  'No access to the requested site': '无权访问该站点',
  'Platform administrator access required': '需要平台管理员权限',
  'No active site context': '未选择站点',
  'No tenant context': '未选择站点',
  'Missing site context': '未选择站点',
  'no publish rights': '没有发布权限',

  // Not found
  'API key not found': 'API 密钥不存在',
  'Admin user not found': '后台用户不存在',
  'Category not found': '分类不存在',
  'Content entry not found': '内容不存在',
  'Content model not found': '内容模型不存在',
  'Content not found': '内容不存在',
  'Content version not found': '内容版本不存在',
  'Media not found': '媒体文件不存在',
  'Membership not found': '会员记录不存在',
  'Membership plan not found': '会员套餐不存在',
  'Order not found': '订单不存在',
  'Role not found': '角色不存在',
  'Site not found': '站点不存在',
  'Unknown site': '站点不存在',
  'Tag not found': '标签不存在',
  'User not found': '用户不存在',

  // Conflict
  'A category with this slug already exists': '已存在相同 Slug 的分类',
  'A tag with this slug already exists': '已存在相同 Slug 的标签',
  'A category cannot be its own parent': '分类不能将自己设为父级',
  'Failed to allocate an order number': '订单号生成失败，请重试',
  'Preset roles cannot be deleted': '预设角色不可删除',
  'Role is assigned to users and cannot be deleted': '该角色已分配给用户，不可删除',
  'Cannot grant a disabled plan': '无法授予已停用的套餐',

  // Validation (top-level)
  'Email and password are required': '请输入邮箱和密码',
  'Invalid email': '邮箱格式不正确',
  'Invalid phone': '手机号格式不正确',
  'Invalid order': '订单无效',
  'Invalid payment platform': '支付方式无效',
  'Invalid Alipay config': '支付宝配置无效',
  'Invalid Allinpay config': '收银宝配置无效',
  'Invalid Stripe config': 'Stripe 配置无效',
  'Invalid SMTP config': 'SMTP 配置无效',
  'Invalid content data': '内容字段校验未通过',
  'newPassword is too weak': '新密码强度不足',
  'expiresAt must be in the future': '过期时间必须是将来的时间',
  'expiresAt must be a valid date': '过期时间格式不正确',
  'scope must be a non-empty array': '请至少选择一项权限',
  'Parent category not found in this site': '父级分类不存在',
  'Some categories do not belong to this site': '部分分类不属于当前站点',
  'Some tags do not belong to this site': '部分标签不属于当前站点',

  // Generic internal
  'Internal server error': '服务器内部错误，请稍后再试',
  'Invalid request parameter': '请求参数无效',
};

/** Field-level detail codes (values in the error `details` map). */
const DETAIL_CODE_ZH: Record<string, string> = {
  required: '必填',
  invalid: '无效',
  invalid_format: '格式不正确',
  too_weak: '强度不足',
  too_large: '过大',
  must_be_future: '必须是将来的时间',
  not_found: '不存在',
  unsupported: '不支持',
  empty: '不能为空',
  encryption_key_missing: '缺少加密密钥配置',
};

/** Translate a server message to Chinese, falling back to the raw text. */
export function translateApiMessage(message: string): string {
  return MESSAGE_ZH[message] ?? message;
}

/** Translate a field detail code, falling back to the raw code. */
export function translateDetailCode(code: string): string {
  return DETAIL_CODE_ZH[code] ?? code;
}
