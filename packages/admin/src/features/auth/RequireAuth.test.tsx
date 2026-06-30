/**
 * RequireAuth route guard tests.
 *
 * Without a token, a protected route renders the login page; with a token, it
 * renders the protected content.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { RequireAuth } from './RequireAuth.js';
import { useSessionStore } from '../../store/session.js';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<div data-testid="login">login</div>} />
        <Route element={<RequireAuth />}>
          <Route
            path="/content"
            element={<div data-testid="protected">secret</div>}
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useSessionStore.getState().clear();
});

describe('RequireAuth', () => {
  it('redirects to login when unauthenticated', () => {
    renderAt('/content');
    expect(screen.getByTestId('login')).toBeInTheDocument();
    expect(screen.queryByTestId('protected')).not.toBeInTheDocument();
  });

  it('renders the protected route when a token exists', () => {
    useSessionStore.setState({ token: 'tok' });
    renderAt('/content');
    expect(screen.getByTestId('protected')).toBeInTheDocument();
  });
});
