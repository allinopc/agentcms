/**
 * Blocks navigation (in-app + browser tab close/reload) while a form has
 * unsaved changes. In-app navigation uses react-router's useBlocker; the
 * native beforeunload covers tab close / reload / external links.
 *
 * The caller owns the "dirty" signal — typically Antd's form.isFieldsTouched()
 * combined with whether an autosave is in flight.
 *
 * useBlocker only works under a data router (createBrowserRouter). Under a plain
 * MemoryRouter (e.g. component tests) it throws, so the in-app blocker is split
 * into a child mounted only when a data router is present. The beforeunload
 * guard works regardless.
 */

import { useContext, useEffect, useRef } from 'react';
import {
  useBlocker,
  UNSAFE_DataRouterContext as DataRouterContext,
} from 'react-router-dom';
import { Modal } from 'antd';

function InAppBlocker({ dirty, message }: { dirty: boolean; message: string }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  // Guards against stacking multiple confirm modals: rapid re-triggers (e.g. the
  // effect re-running) must not open a second dialog over the first.
  const confirmOpen = useRef(false);

  useEffect(() => {
    if (blocker.state === 'blocked' && !confirmOpen.current) {
      confirmOpen.current = true;
      Modal.confirm({
        title: message,
        okText: '离开',
        cancelText: '留下',
        onOk: () => blocker.proceed(),
        onCancel: () => blocker.reset(),
        afterClose: () => {
          confirmOpen.current = false;
        },
      });
    }
  }, [blocker, message]);

  return null;
}

export function useUnsavedGuard(dirty: boolean, message: string): JSX.Element | null {
  // Browser-level close/reload: native confirm dialog (text is browser-fixed).
  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Only render the in-app blocker when a data router is in context; otherwise
  // useBlocker would throw. Returns an element the caller renders in its tree.
  const dataRouter = useContext(DataRouterContext);
  return dataRouter ? <InAppBlocker dirty={dirty} message={message} /> : null;
}
