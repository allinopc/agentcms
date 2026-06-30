/**
 * ContentDraftCreatePage tests.
 *
 * Confirms that picking a model, filling the title/slug and field values, then
 * submitting calls the create-draft API with the model id and field data; and
 * that invalid field data (missing required field) blocks the call and shows
 * inline errors.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContentFieldType } from '@agentcms/shared';
import { ContentDraftCreatePage } from './ContentDraftCreatePage.js';
import { useSessionStore } from '../../store/session.js';
import * as modelsApi from '../content-models/api.js';
import * as entriesApi from './api.js';
import type { ContentModel } from '../content-models/api.js';

const MODELS: ContentModel[] = [
  {
    id: 'm1',
    tenantId: 'site-a',
    name: 'Article',
    slug: 'article',
    fields: [
      {
        key: 'title',
        label: 'Headline',
        type: ContentFieldType.Text,
        required: true,
      },
    ],
    enabled: true,
    createdAt: new Date('2024-01-01').toISOString(),
    updatedAt: new Date('2024-01-02').toISOString(),
  },
];

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ContentDraftCreatePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState({
    token: 'tok',
    currentSiteId: 'site-a',
    permissions: [],
  });
  vi.spyOn(modelsApi, 'fetchContentModels').mockResolvedValue(MODELS);
});

describe('ContentDraftCreatePage', () => {
  it('creates a draft with the selected model and field data', async () => {
    const createSpy = vi
      .spyOn(entriesApi, 'createDraftRequest')
      .mockResolvedValue({} as never);
    renderPage();

    // Pick the model (native select), which reveals the model fields.
    const select = await screen.findByTestId('model-select');
    fireEvent.change(select, { target: { value: 'm1' } });

    fireEvent.change(screen.getByTestId('entry-title-input'), {
      target: { value: 'Hello World' },
    });
    fireEvent.change(screen.getByTestId('entry-slug-input'), {
      target: { value: 'hello-world' },
    });
    fireEvent.change(screen.getByLabelText('field title'), {
      target: { value: 'My headline' },
    });

    fireEvent.click(screen.getByTestId('submit-draft'));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0]![2]).toMatchObject({
      modelId: 'm1',
      title: 'Hello World',
      slug: 'hello-world',
      data: { title: 'My headline' },
    });
  });

  it('blocks submit and shows errors when a required field is empty', async () => {
    const createSpy = vi
      .spyOn(entriesApi, 'createDraftRequest')
      .mockResolvedValue({} as never);
    renderPage();

    const select = await screen.findByTestId('model-select');
    fireEvent.change(select, { target: { value: 'm1' } });

    fireEvent.change(screen.getByTestId('entry-title-input'), {
      target: { value: 'Hello World' },
    });
    fireEvent.change(screen.getByTestId('entry-slug-input'), {
      target: { value: 'hello-world' },
    });
    // Leave the required model field 'title' empty.

    fireEvent.click(screen.getByTestId('submit-draft'));

    expect(await screen.findByTestId('data-errors')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
  });
});
