/**
 * Top-level error boundary.
 *
 * React has no functional equivalent yet, so this is the one class component in
 * the app. It catches render-time throws from the routed pages and shows a
 * recoverable fallback (with a reload) instead of unmounting to a blank screen.
 * Data-fetch errors are handled per-page via react-query's isError; this is the
 * last-resort net for unexpected render crashes.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Result } from 'antd';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // No remote error tracker is wired yet; surface it to the console so a
    // crash is at least diagnosable in the browser devtools.
    console.error('Unhandled render error', error, info);
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div data-testid="error-boundary">
          <Result
            status="error"
            title="页面出错了"
            subTitle="发生了意外错误，请刷新页面重试。"
            extra={
              <Button type="primary" onClick={() => window.location.reload()}>
                刷新页面
              </Button>
            }
          />
        </div>
      );
    }
    return this.props.children;
  }
}
