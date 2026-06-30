/**
 * Human-friendly metadata for Agent API-key scopes.
 *
 * Maps each AGENT_ALLOWED_ACTIONS token to a plain-language label + one-line
 * description, and defines a "recommended" preset (read + draft + edit + submit
 * — the everyday "let the AI draft content for me" set, excluding media upload).
 * Shared by the API-keys page and the Agent onboarding wizard so both speak the
 * same language. Unknown tokens fall back to the raw value.
 */
import { AgentAllowedAction } from '@agentcms/shared';

export interface ScopeMeta {
  label: string;
  desc: string;
}

export const SCOPE_META: Record<string, ScopeMeta> = {
  [AgentAllowedAction.ReadContent]: {
    label: '读取内容',
    desc: '让 AI 能查看你已有的内容',
  },
  [AgentAllowedAction.CreateDraft]: {
    label: '起草内容',
    desc: '让 AI 能新建草稿（不会直接发布）',
  },
  [AgentAllowedAction.EditDraft]: {
    label: '修改草稿',
    desc: '让 AI 能编辑还未发布的草稿',
  },
  [AgentAllowedAction.SubmitReview]: {
    label: '提交审核',
    desc: '让 AI 能把草稿提交给你审核',
  },
  [AgentAllowedAction.UploadMedia]: {
    label: '上传图片',
    desc: '让 AI 能上传图片等媒体文件',
  },
  [AgentAllowedAction.ReadVersions]: {
    label: '查看历史版本',
    desc: '让 AI 能查看内容的修改历史',
  },
  [AgentAllowedAction.Publish]: {
    label: '直接发布',
    desc: '让 AI 能直接发布内容、对外可见（跳过人工审核）',
  },
  [AgentAllowedAction.DeleteContent]: {
    label: '删除内容',
    desc: '让 AI 能永久删除内容（不可恢复，请谨慎授予）',
  },
};

/** Everyday preset: read + draft + edit + submit (no media upload). */
export const RECOMMENDED_SCOPE: string[] = [
  AgentAllowedAction.ReadContent,
  AgentAllowedAction.CreateDraft,
  AgentAllowedAction.EditDraft,
  AgentAllowedAction.SubmitReview,
];

export function scopeMeta(value: string): ScopeMeta {
  return SCOPE_META[value] ?? { label: value, desc: '' };
}
