/**
 * Admin login page.
 *
 * An Ant Design email/password form. Client-side validation blocks empty or
 * malformed input; a failed sign-in surfaces the server's error message. On
 * success the session is populated (see useLogin) and the user is redirected to
 * the page they were heading for, or the dashboard.
 */

import { Alert, Button, Card, Form, Input, Typography } from 'antd';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLogin } from './useLogin.js';

interface LoginFormValues {
  email: string;
  password: string;
}

interface LocationState {
  from?: { pathname: string; search?: string; hash?: string };
}

/**
 * Rebuilds the redirect target from the stored origin location, preserving the
 * query string and hash the user was heading to. Only same-origin relative
 * paths are honored (must start with a single "/") so a crafted router state
 * can't drive an open redirect; anything else falls back to the dashboard.
 */
function redirectTarget(state: LocationState | null): string {
  const from = state?.from;
  if (
    !from ||
    !from.pathname.startsWith('/') ||
    from.pathname.startsWith('//')
  ) {
    return '/';
  }
  return `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`;
}

export function LoginPage() {
  const { t } = useTranslation(['auth', 'common']);
  const { submit, loading, error } = useLogin();
  const navigate = useNavigate();
  const location = useLocation();

  async function onFinish(values: LoginFormValues) {
    const profile = await submit(values.email.trim(), values.password);
    if (profile) {
      const target = redirectTarget(location.state as LocationState | null);
      navigate(target, { replace: true });
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f0f2f5',
      }}
      data-testid="login-page"
    >
      <Card style={{ width: 360 }}>
        <Typography.Title level={3} style={{ textAlign: 'center' }}>
          AgentCMS
        </Typography.Title>
        {error && (
          <Alert
            type="error"
            message={error}
            showIcon
            style={{ marginBottom: 16 }}
            data-testid="login-error"
          />
        )}
        <Form<LoginFormValues>
          layout="vertical"
          onFinish={onFinish}
          requiredMark={false}
        >
          <Form.Item
            label={t('auth:emailLabel')}
            name="email"
            rules={[
              { required: true, message: t('auth:emailRequired') },
              { type: 'email', message: t('auth:emailInvalid') },
            ]}
          >
            <Input
              autoComplete="username"
              data-testid="login-email"
              aria-label="email"
            />
          </Form.Item>
          <Form.Item
            label={t('auth:passwordLabel')}
            name="password"
            rules={[{ required: true, message: t('auth:passwordRequired') }]}
          >
            <Input.Password
              autoComplete="current-password"
              data-testid="login-password"
              aria-label="password"
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={loading}
              data-testid="login-submit"
            >
              {t('auth:signInButton')}
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}
