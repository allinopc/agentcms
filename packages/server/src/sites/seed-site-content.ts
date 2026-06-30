/**
 * New-site content seeding (P2.1).
 *
 * Eliminates the cold-start blank slate: when an admin creates a site, we seed
 * one example "文章" (Article) model plus a single starter draft so the content
 * list, model list, and editor all have something to show immediately.
 *
 * Best-effort: callers run this AFTER the site row is committed and must not
 * let a seeding failure fail the site creation itself — the site is the
 * critical resource, the samples are a convenience.
 */

import { ContentFieldType, ActorType } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { createContentModel } from '../content-models/content-model-service.js';
import { createContentEntryService } from '../content-entries/content-entry-service.js';

export interface SeedSiteContentInput {
  tenantId: string;
  /** Admin who created the site; recorded as the draft's author/actor. */
  actorId: string | null;
}

/** Seeds the example Article model + a starter draft for a new site. */
export async function seedSiteContent(
  db: Database,
  input: SeedSiteContentInput,
): Promise<void> {
  const model = await createContentModel(db, {
    tenantId: input.tenantId,
    name: '文章',
    slug: 'article',
    fields: [
      {
        key: 'body',
        label: '正文',
        type: ContentFieldType.RichText,
        required: true,
      },
      { key: 'summary', label: '摘要', type: ContentFieldType.Text },
      { key: 'cover_image', label: '封面图', type: ContentFieldType.Media },
    ],
    enabled: true,
  });

  const entries = createContentEntryService(db);
  await entries.createDraft({
    tenantId: input.tenantId,
    modelId: model.id,
    title: '欢迎使用 AgentCMS',
    slug: 'welcome',
    data: {
      body: '这是一篇示例草稿，帮助你快速上手。\n\n你可以直接编辑它，或者新建自己的内容。准备好后点「提交审核」，由管理员审核并发布。',
      summary: '示例草稿：编辑或删除它，开始创作你的第一篇内容。',
    },
    actor: { actorType: ActorType.Admin, actorId: input.actorId },
  });
}
