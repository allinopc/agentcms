/**
 * ContentModelCreatePage tests.
 *
 * Confirms a valid form submission calls the create API, and that a duplicate
 * field key is blocked client-side (shared validation) without calling the API.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { validateFieldDefinitions } from '@agentcms/shared';
import {
  ContentModelCreatePage,
  TEMPLATES,
} from './ContentModelCreatePage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ContentModelCreatePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
});

describe('ContentModelCreatePage', () => {
  it('submits a valid model to the create API', async () => {
    const user = userEvent.setup();
    const spy = vi.spyOn(api, 'createContentModelRequest').mockResolvedValue({
      id: 'm1',
      tenantId: 'site-a',
      name: 'Article',
      slug: 'article',
      fields: [],
      enabled: true,
      createdAt: '',
      updatedAt: '',
    });

    renderPage();
    // Slug auto-derives from the name; no manual slug entry needed.
    await user.type(screen.getByTestId('model-name-input'), 'Article');
    await user.click(screen.getByTestId('submit-model'));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy).toHaveBeenCalledWith(
      'tok',
      'site-a',
      expect.objectContaining({ name: 'Article', slug: 'article' }),
    );
  });

  it('blocks submit when two fields share the same key', async () => {
    const user = userEvent.setup();
    const spy = vi
      .spyOn(api, 'createContentModelRequest')
      .mockResolvedValue({} as never);

    renderPage();
    await user.type(screen.getByTestId('model-name-input'), 'Article');

    // Add two field rows with the same key.
    await user.click(screen.getByTestId('add-field'));
    await user.click(screen.getByTestId('add-field'));

    const keyInputs = screen.getAllByLabelText('字段键');
    const labelInputs = screen.getAllByLabelText('字段标签');
    const typeSelects = screen.getAllByLabelText('字段类型');
    await user.type(keyInputs[0]!, 'title');
    await user.type(labelInputs[0]!, 'Title A');
    await user.selectOptions(typeSelects[0]!, 'text');
    await user.type(keyInputs[1]!, 'title');
    await user.type(labelInputs[1]!, 'Title B');
    await user.selectOptions(typeSelects[1]!, 'text');

    // Submitting surfaces the shared-validation duplicate-key error and must
    // not call the API.
    await user.click(screen.getByTestId('submit-model'));

    expect(await screen.findByTestId('field-errors')).toBeInTheDocument();
    expect(screen.getByTestId('field-errors')).toHaveTextContent(
      /duplicate key/i,
    );
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('starter templates', () => {
  // Regression: a template field key once used camelCase (coverImage), which
  // the shared field-key rule (^[a-z][a-z0-9_]*$) rejects — making the model
  // impossible to create or edit. Every template must pass validation.
  it.each(TEMPLATES.map((tpl) => [tpl.key, tpl] as const))(
    'template "%s" has valid field definitions',
    (_key, tpl) => {
      const result = validateFieldDefinitions(
        tpl.fields.map((f) => ({ key: f.key, label: f.label, type: f.type })),
      );
      expect(result.ok).toBe(true);
    },
  );
});
