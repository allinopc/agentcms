# AgentCMS AI Agent 接入指南

本指南面向需要让 AI Agent（如 Claude、Cursor 或自建 Agent）接入 AgentCMS 的开发者。所有端点、鉴权方式、工具名称、scope 与错误码均来自真实代码，未做任何编造。

---

## 1. 概述

AgentCMS 为 AI Agent 提供两种接入方式，二者**共享同一套安全边界**（同一份 Agent 动作白名单、同一种 API Key 鉴权、同一套租户隔离）：

| 方式 | 端点前缀 | 协议 | 适用场景 |
| --- | --- | --- | --- |
| **Agent REST API** | `/api/agent` | 标准 RESTful JSON | 自建 Agent、脚本、后端服务集成 |
| **MCP 接口** | `/api/mcp` | MCP Streamable HTTP transport | 支持 MCP 的 AI 客户端（Claude Desktop、Cursor 等） |

两种方式都：
- 使用同一个 **Agent API Key** 鉴权（API Key → 绑定租户 + scope）。
- 受同一份 `AgentAllowedAction` 白名单约束。
- 单租户隔离：一个 Key 只能操作它所属的那个站点（tenant）。

MCP 接口是**无状态**的：每个请求会构建一个全新的 `McpServer` + transport，并绑定到该请求 Key 的租户与 scope，因此租户上下文绝不会在请求之间泄漏。

---

## 2. 能力边界（重要）

Agent 的能力由代码中的白名单 `AgentAllowedAction` 严格限定（来源：`packages/shared/src/permissions/agent.ts`）。这是「Agent 能做什么」的唯一事实来源。

### Agent **能**做的（`AgentAllowedAction`）

| 动作值（scope） | 含义 |
| --- | --- |
| `read_content` | 读取内容条目（列表 / 按 id 读单条） |
| `create_draft` | 创建草稿（状态强制为 draft） |
| `edit_draft` | 编辑草稿 |
| `upload_media` | 上传媒体文件 |
| `submit_review` | 把草稿提交人工审核 |
| `read_versions` | 读取内容版本历史 |
| `publish` | 发布内容（**默认不授予**，需 owner 在 Key scope 显式开启） |
| `delete_content` | 删除内容（**默认不授予**，需 owner 在 Key scope 显式开启） |

> `publish` 与 `delete_content` 是 owner 决策项：它们在允许列表中，但默认 scope 不包含。只有当 owner 在创建 API Key 时显式加入，Agent 才能绕过人工审核直接发布或删除。未授予的 Key 无法执行这两个动作。

### Agent **绝不能**做的（`AgentForbiddenAction`）

| 动作值 | 含义 |
| --- | --- |
| `modify_user` | 修改用户 |
| `modify_membership` | 修改会员 |
| `modify_order` | 修改订单 |
| `modify_payment` | 修改支付 |

这些被禁止的动作**永远无法**写入 API Key 的 scope：`createApiKeyService.create()` 在落库前会调用 `isValidAgentScope()` 校验，凡是包含禁止动作或未知动作的 scope，会直接抛 `InvalidScopeError`（后台表现为 scope 校验错误）。

> 防御纵深：scope 在 Key 创建时被校验为白名单子集；在 REST 层每个路由用 `requirePermission` 再次校验；在 MCP 层，未授权的工具根本不会被注册（客户端列不到该工具）。

---

## 3. 内容工作流

```
draft（草稿） → submit_review（提交审核） → 人工审核 → publish（发布）
```

- Agent 可以创建草稿、编辑草稿、提交审核（`submit_review`）。
- **默认发布只能由人在后台完成**；Agent / MCP 仅在 API Key scope 显式授予 `publish` / `delete_content` 时，才能直接发布或删除（绕过人工审核）。未授予时无对应路由权限、无对应 MCP 工具。
- 创建草稿时状态被强制为 `draft`；即使请求体里带了 `status` / `reviewStatus`，也会被结构性忽略。

---

## 4. 准备工作：生成 API Key

API Key 由后台管理员在「API 密钥」页生成（后端路由：`packages/server/src/routes/admin/api-keys.ts`，挂在 admin API 下，需要管理员具备 `manage_api_keys` 权限，并已选定活动站点）。

创建一个 Key 时需要：

| 字段 | 说明 |
| --- | --- |
| `name` | Key 名称（必填） |
| `scope` | 动作白名单数组（必填、非空），取值只能来自上面的 `AgentAllowedAction` |
| `expiresAt` | 可选，过期时间（ISO 字符串） |

创建成功后，后端返回的 `key` 字段就是**明文 Key，只会出现这一次**，请立即妥善保存。Key 的明文格式为：

```
ak_<keyId>.<secret>
```

（来源：`packages/server/src/agent-auth/api-key-service.ts`，前缀 `ak_`，落库仅存加盐 SHA-256 哈希。）

同时记下：
- **API Key**：`ak_xxx.xxx`
- **站点 ID（tenant）**：Key 所绑定的站点 id。Agent / MCP 请求中租户由 Key 自身决定，无需也无法切换（详见下文）。

> 提示：Key 与站点强绑定。生成时选最小可用 scope（最小权限原则）。

---

## 5. 方式一：Agent REST API

### 基础信息

- **基础 URL**：`https://<你的域名>/api/agent`
- **鉴权头**（来源：`packages/server/src/middleware/require-agent-key.ts`），两种写法都支持：
  - `x-api-key: YOUR_API_KEY`
  - 或 `Authorization: Bearer YOUR_API_KEY`
- **租户头**：Agent REST API **不需要** `x-tenant-id`。租户由 API Key 自身决定（`requireAgentKey` 从 Key 解析出 `tenantId` 并写入请求上下文）。`x-tenant-id` 只用于 admin API 的站点切换（`packages/server/src/middleware/resolve-tenant.ts`），与 Agent 接入无关。

### 统一响应包络

所有响应均为 RESTful JSON（来源：`packages/shared/src/api/contracts.ts`）：

成功：
```json
{ "ok": true, "data": { ... } }
```

失败：
```json
{
  "ok": false,
  "error": {
    "code": "unauthorized",
    "message": "Invalid API key",
    "details": { "field": ["..."] },
    "requestId": "..."
  }
}
```

### 错误码 → HTTP 状态映射

（来源：`packages/server/src/errors/app-error.ts` + `ApiErrorCode`）

| HTTP | `error.code` | 典型场景 |
| --- | --- | --- |
| 400 | `validation_error` | 请求体字段校验失败 |
| 401 | `unauthorized` | 缺失 / 非法 / 已禁用 / 已过期的 API Key（统一返回，避免枚举 Key 状态） |
| 403 | `forbidden` | scope 不含该动作（`requirePermission` 拦截） |
| 404 | `not_found` | 内容 / 版本不存在或不属于该租户 |
| 409 | `conflict` | 冲突 |
| 422 | `unprocessable_entity` | 语义无法处理 |
| 500 | `internal_error` | 服务端内部错误 |

### 端点清单

所有端点均在 API Key 鉴权之后，并按路由用 `requirePermission` 校验对应 scope。

| 方法 | 路径 | 需要的 scope | 作用 |
| --- | --- | --- | --- |
| GET | `/api/agent/ping` | 无（公开存活探针） | 探活 |
| GET | `/api/agent/whoami` | 仅需有效 Key | 回显 keyId / tenantId / scope |
| GET | `/api/agent/content` | `read_content` | 列出内容条目（支持 `?modelId=` `?status=`） |
| GET | `/api/agent/content/:id` | `read_content` | 单条详情 + 版本摘要 |
| POST | `/api/agent/content` | `create_draft` | 创建草稿（状态强制 draft） |
| PATCH | `/api/agent/content/:id` | `edit_draft` | 编辑草稿 |
| POST | `/api/agent/content/:id/submit` | `submit_review` | 提交审核 |
| POST | `/api/agent/content/:id/publish` | `publish` | 发布内容（**默认不授予**，需 owner 在 scope 显式开启） |
| DELETE | `/api/agent/content/:id` | `delete_content` | 删除内容（软删除，**默认不授予**，需 owner 在 scope 显式开启） |
| GET | `/api/agent/content/:id/versions` | `read_versions` | 版本列表 |
| GET | `/api/agent/content/:id/versions/:versionId` | `read_versions` | 单个版本快照 |
| POST | `/api/agent/media` | `upload_media` | 上传媒体（multipart/form-data，字段名 `file`） |

> Agent media 路由只有上传，没有列出或删除（媒体管理归 admin API）。

### curl 示例

探活与身份确认：
```bash
# 公开存活探针
curl https://YOUR_HOST/api/agent/ping

# 确认 Key 有效，回显 tenantId 与 scope
curl https://YOUR_HOST/api/agent/whoami \
  -H "x-api-key: YOUR_API_KEY"
```

列出内容：
```bash
curl "https://YOUR_HOST/api/agent/content?status=draft" \
  -H "x-api-key: YOUR_API_KEY"
```

创建草稿（也可用 `Authorization: Bearer`）：
```bash
curl -X POST https://YOUR_HOST/api/agent/content \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "modelId": "MODEL_ID",
    "title": "我的草稿标题",
    "slug": "my-draft-slug",
    "locale": "zh-CN",
    "data": { "body": "正文内容" }
  }'
```

编辑草稿：
```bash
curl -X PATCH https://YOUR_HOST/api/agent/content/ENTRY_ID \
  -H "x-api-key: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "title": "更新后的标题", "data": { "body": "新正文" } }'
```

提交审核：
```bash
curl -X POST https://YOUR_HOST/api/agent/content/ENTRY_ID/submit \
  -H "x-api-key: YOUR_API_KEY"
```

读取版本历史：
```bash
curl https://YOUR_HOST/api/agent/content/ENTRY_ID/versions \
  -H "x-api-key: YOUR_API_KEY"
```

上传媒体（multipart，字段名必须是 `file`）：
```bash
curl -X POST https://YOUR_HOST/api/agent/media \
  -H "x-api-key: YOUR_API_KEY" \
  -F "file=@/path/to/image.png"
```

---

## 6. 方式二：MCP 接口

### 基础信息

- **端点**：`https://<你的域名>/api/mcp`
- **Transport**：MCP Streamable HTTP transport（基于 SDK 的 `WebStandardStreamableHTTPServerTransport`，`enableJsonResponse: true`，无状态、无 session id）。
- **鉴权**：与 Agent REST API 完全一致——同一个 API Key，通过 `x-api-key` 或 `Authorization: Bearer <key>` 传入。鉴权后租户与 scope 由 Key 决定。
- **scope 决定工具可见性**：某个动作不在 Key 的 scope 内时，对应工具**根本不会被注册**，MCP 客户端就列不到它。

### 工具清单

（来源：`packages/server/src/mcp/mcp-server.ts`，每个工具与 Agent REST 路由一一对应。）

| 工具名 | 需要的 scope | 入参（inputSchema） | 作用 / 返回 |
| --- | --- | --- | --- |
| `read_content` | `read_content` | `id?` `modelId?` `status?`（均为 string，可选） | 传 `id` 读单条；否则按 `modelId`/`status` 列出。返回条目或 `{ items: [...] }` |
| `create_draft` | `create_draft` | `modelId` `title` `slug`（string，必填）`locale?` `data?`（对象，可选） | 创建草稿，状态恒为 draft。返回新条目 |
| `edit_draft` | `edit_draft` | `id`（必填）`title?` `slug?` `data?` | 编辑草稿。返回更新后条目 |
| `submit_review` | `submit_review` | `id`（string） | 提交人工审核。返回条目 |
| `read_versions` | `read_versions` | `id`（string） | 列出该条目的版本历史。返回 `{ items: [...] }` |
| `upload_media` | `upload_media` | `filename` `mimeType` `dataBase64`（均为 string） | 上传 base64 字节，返回 `{ id, filename, url, mimeType, sizeBytes }` |
| `publish` | `publish` | `id`（string） | **仅 scope 含 `publish` 时注册**：发布条目使其公开可见。返回条目 |
| `delete_content` | `delete_content` | `id`（string） | **仅 scope 含 `delete_content` 时注册**：删除（软删除）条目。返回结果 |

> publish / delete_content 工具只有在该 Key 的 scope 显式授予时才会注册；未授予的客户端在 `tools/list` 中根本看不到它们。

> 返回的内容条目字段包含：`id, modelId, title, slug, locale, data, status, reviewStatus, updatedAt`。

### MCP 客户端配置示例

MCP 接口走 Streamable HTTP，API Key 放在 `Authorization` 头里。以下为 `streamable-http` 风格的客户端配置（具体键名以你所用客户端为准）：

```json
{
  "mcpServers": {
    "agentcms": {
      "type": "streamable-http",
      "url": "https://YOUR_HOST/api/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_API_KEY"
      }
    }
  }
}
```

也可以把头改成 `"x-api-key": "YOUR_API_KEY"`，效果等价。

对于只支持 stdio、无法直接连 HTTP 的客户端，可借助通用桥接器（例如 `mcp-remote`）把远程 Streamable HTTP 端点转成本地 stdio：

```json
{
  "mcpServers": {
    "agentcms": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "https://YOUR_HOST/api/mcp",
        "--header",
        "Authorization: Bearer YOUR_API_KEY"
      ]
    }
  }
}
```

> 桥接器（如 `mcp-remote`）属于第三方工具示例，请自行评估后采用；AgentCMS 服务端只负责暴露标准的 `/api/mcp` Streamable HTTP 端点。

---

## 7. 幂等、最佳实践与安全

### 幂等

- 读操作（`read_content` / `read_versions`、对应 GET）天然幂等，可安全重试。
- 写操作：
  - `create_draft` / `POST /content` **不是**幂等的——重复调用会创建多条草稿。建议先 `read_content` 查重（如按 `slug`）再决定创建还是 `edit_draft`。
  - `edit_draft` / `submit_review` 对同一条目重复调用基本是收敛的（同一状态转换），但仍建议带上你自己的去重逻辑。

### 安全最佳实践

- **Key 保密**：明文 Key 只在创建时出现一次，存进安全的密钥管理，不要写进代码或前端。
- **最小 scope**：只勾选 Agent 真正需要的动作。例如只读集成就别给 `create_draft` / `upload_media`。
- **设置过期**：为 Key 配置 `expiresAt`，定期轮换。
- **可随时禁用**：后台可对 Key 执行 disable（`POST /:id/disable`），失效后所有请求统一返回 401。
- **租户隔离自动生效**：一个 Key 只能访问它所属站点的数据，跨租户访问会 404 / 401，无需也无法通过请求头切换站点。

---

## 附：本指南核对的真实值

- 鉴权头：`x-api-key`（常量 `API_KEY_HEADER`）或 `Authorization: Bearer <key>`。
- 租户头：`x-tenant-id`（常量 `TENANT_HEADER`）——仅 admin API 用，Agent / MCP 不用。
- API Key 明文格式：`ak_<keyId>.<secret>`。
- 工具名清单：`read_content` `create_draft` `edit_draft` `submit_review` `read_versions` `upload_media`；以及仅在 scope 授予时注册的 `publish` `delete_content`。
- `AgentAllowedAction`：`read_content` `create_draft` `edit_draft` `upload_media` `submit_review` `read_versions` `publish` `delete_content`（后两者默认不授予，由 owner 在 Key scope 显式开启）。
- `AgentForbiddenAction`：`modify_user` `modify_membership` `modify_order` `modify_payment`。
- 错误码：`validation_error`(400) `unauthorized`(401) `forbidden`(403) `not_found`(404) `conflict`(409) `unprocessable_entity`(422) `internal_error`(500)。
- 挂载点：`/api/agent`（`createAgentRoutes`）、`/api/mcp`（`createMcpRoutes`，仅在 services 存在时挂载）。
