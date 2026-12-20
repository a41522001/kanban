# Flowboard 資料庫 Schema

最後核對：2026-10-30，依 `backend/prisma/schema.prisma`（共 16 個 migrations）。本文記錄目前的資料表。§11.1 另列 2026-12-13 確認的欄位管理與封存還原規劃。

`backend/prisma/schema.prisma` 是資料模型的唯一 source of truth。本文件說明目前資料表的業務意義、關聯、約束與查詢意圖；型別、欄位名稱與 migration 內容應以 Prisma schema 為準。

## 1. 目前範圍

本節列出以下業務資料表。User、Avatar、Workspace、WorkspaceMember、Notification、WorkspaceInvitation、Project、ProjectMember、BoardColumn、Card、CardCategory。

```text
User
├── Avatar（一對一）
├── Workspace (createdBy)
├── WorkspaceMember
├── Notification (recipient)
├── Notification (actor)
├── WorkspaceInvitation (invitee / inviter)
├── Project (createdBy)
└── ProjectMember

Workspace
├── WorkspaceMember
├── WorkspaceInvitation
└── Project

Project
├── ProjectMember
└── BoardColumn
    └── Card
```

```text
avatars ── users ──< workspace_members >── workspaces ──< projects ──< board_columns ──< cards
  │                                  │              │
  ├────< notifications (recipient)   └─< workspace_invitations
  ├────< notifications (actor)
  └────────────< project_members >───────────────────┘
```

`Project` 是 Kanban Board 的 aggregate root，不另外建立 `boards` 資料表。`Project` 與 `ProjectMember` 已有 create／list／members／memberCandidates／addMember／notification detail／pin API；`ProjectMember.pinnedAt` 保存每位成員自己的 Project 列表偏好。`BoardColumn` schema 與 migration 已建立，建立 Project 時會在同一個 transaction 內由 nested write 建立四個預設 Columns，並另建立建立者的 OWNER membership。`GET /board/:projectId` 已檢查讀取權限，提供可見欄位、卡片、類別與專案角色。`POST /board/addColumn` 已支援新增欄位。13 個 migrations 的隔離 E2E 已通過；預設四欄內容／順序的直接 assertion、pin HTTP E2E、負向授權、rollback 與完整併行測試仍待補。

## 2. Enum

### `AuthProvider`

| 值 | 意義 |
| --- | --- |
| `LOCAL` | 本地密碼帳號，User 預設值；登入前需 emailVerifiedAt 非 null。 |
| `GOOGLE` | 預留 Google OAuth 帳號類型；只有 schema，登入流程尚未實作。 |

### `WorkspaceRole`

| 值 | 意義 |
| --- | --- |
| `OWNER` | 可管理工作區設定、成員與邀請。 |
| `MEMBER` | 可進入工作區；具體管理能力由後續 policy 決定。 |

### `ProjectStatus`

| 值 | 意義 |
| --- | --- |
| `ACTIVE` | 專案進行中，也是建立 Project 時的預設狀態。 |
| `ON_HOLD` | 專案暫停中，仍保留在一般專案資料與權限範圍內。 |
| `COMPLETED` | 專案已完成；不等同封存。 |

`status` 描述專案生命週期，`archived_at` 則控制專案是否從一般列表隱藏，兩者是不同概念。

### `ProjectRole`

| 值 | 意義 |
| --- | --- |
| `OWNER` | 可管理 Project metadata、狀態、成員與 Board。 |
| `EDITOR` | 可操作允許編輯的 Board、Column、Card 與 Project 範圍資源。 |
| `VIEWER` | 只能讀取 Project 與 Board。 |

`ProjectMember.role` 沒有資料庫預設值，建立 membership 時必須由 application service 明確指定角色；建立 Project 時建立者應明確寫入 `OWNER`。

### `NotificationType`

| 值 | 觸發情境 |
| --- | --- |
| `WORKSPACE_INVITED` | 收到工作區邀請。 |
| `WORKSPACE_MEMBER_JOINED` | 有使用者加入工作區。 |
| `PROJECT_MEMBER_ADDED` | 使用者被加入 Project。 |
| `CARD_ASSIGNED` | 卡片被指派給使用者。 |
| `CARD_MENTIONED` | 使用者在卡片或其留言中被提及。 |
| `CARD_REMINDER` | 卡片排程提醒到期。 |

### `NotificationResourceType`

| 值 | `resourceId` 指向 |
| --- | --- |
| `WORKSPACE_INVITATION` | `workspace_invitations.id`（應用層引用，無外鍵）。 |
| `WORKSPACE` | `workspaces.id`。 |
| `PROJECT` | `projects.id`（Notification 仍使用 application-level resource pointer，沒有外鍵）。 |
| `CARD` | `cards.id`。 |

Board 沒有獨立 resource type；看板層級操作以 `PROJECT` 指向 `projects.id`，卡片通知仍以 `CARD` 指向 `cards.id`。

## 3. `users`

帳號主檔。原始密碼不保存，僅保存 `password_hash`。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | 使用者主鍵。 |
| `email` | VARCHAR(320) | 否 | 登入帳號；全系統唯一。 |
| `display_name` | VARCHAR(100) | 否 | 介面與通知顯示名稱。 |
| `password_hash` | TEXT | 是 | 密碼雜湊；LOCAL 登入要求此欄非 null。 |
| `auth_provider` | AuthProvider | 否 | 預設 LOCAL；可為 GOOGLE。 |
| `email_verified_at` | TIMESTAMP(3) | 是 | null 表示未驗證；成功驗證只寫入第一次時間。 |
| `google_sub` | TEXT | 是 | Google 帳號識別碼，唯一；不取代內部 UUID。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |

不建立驗證 token 資料表；Worker 在 Redis 寫入 token 對應的 userId／email hash 與 TTL。驗證 API 先核對帳號，再以 emailVerifiedAt=null 的條件式更新寫入時間，成功後刪除 Redis key。驗證與重寄不在公開 API 暴露 userId。詳細見 [寄信規格](../features/email-verification-worker.md)。

關聯：一位使用者可建立多個 Workspace 與 Project、加入多個 Workspace 與 Project、收到多則 Notification，也可作為多則 Notification 的 actor。

### 3.1 `avatars`

使用者目前的頭像，與 `users` 一對一（`user_id` 同時是主鍵）。2026-09-30 migration `20260930153339_add_avatar_model` 建立，並移除 `users.avatar_url`。規則見[頭像規格](../features/avatar.md)。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `user_id` | UUID | 否 | 主鍵兼 FK → users，刪除使用者時 cascade。 |
| `upload_id` | UUID | 否 | 每次上傳由 server 產生，也是 storage 資料夾名稱；Worker 寫回時以此判斷是否已被取代。 |
| `medium_url` | TEXT | 否 | 上傳時同步產生的 128px WebP。 |
| `small_url` | TEXT | 是 | Worker 產生的 64px；尚未產生或失敗時為 null。 |
| `large_url` | TEXT | 是 | Worker 產生的 256px；尚未產生或失敗時為 null。 |
| `variant_status` | AvatarVariantStatus | 否 | `PENDING`／`COMPLETED`／`FAILED`，預設 PENDING。 |
| `variant_attempts` | INT | 否 | 預設 0；原為補入列排程設計，目前保留不使用。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |

索引：`variant_status, updated_at`。換頭像時 upsert 同一列，sm／lg 清為 null、狀態回到 PENDING；刪除頭像時刪除整列。

## 4. `workspaces`

公司、團隊或個人工作邊界。例如「無限有限公司」是一個 Workspace；其下未來可有「XX 電商」與「XX 飲料」等 Project。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | 工作區主鍵。 |
| `name` | VARCHAR(100) | 否 | 工作區名稱。 |
| `created_by_id` | UUID | 否 | 建立者，參照 `users.id`。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |
| `archived_at` | TIMESTAMP(3) | 是 | 軟封存時間；null 代表可使用。 |

約束與索引：

- `created_by_id` 外鍵指向 `users.id`，`ON DELETE RESTRICT`。
- index：`created_by_id`、`archived_at`。
- 一個 Workspace 可包含多個 Project；Project 的外鍵使用 `ON DELETE RESTRICT`，避免硬刪除仍有 Project 的 Workspace。

## 5. `workspace_members`

使用者進入 Workspace 的 membership。只有 WorkspaceMember 才具備進一步取得 Project／Board 權限的前提。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | Membership 的獨立主鍵，供未來角色變更與移除操作使用。 |
| `workspace_id` | UUID | 否 | 所屬工作區，參照 `workspaces.id`。 |
| `user_id` | UUID | 否 | 成員使用者，參照 `users.id`。 |
| `role` | `WorkspaceRole` | 否 | 成員在工作區內的角色；預設 `MEMBER`。 |
| `joined_at` | TIMESTAMP(3) | 否 | 實際成為成員的時間。 |

約束與索引：

- `@@unique([workspaceId, userId])`：同一個使用者在同一個 Workspace 最多一筆 membership。
- index：`user_id`、`workspace_id`。
- Workspace 或 User 被硬刪除時 membership 使用 `ON DELETE CASCADE` 一併刪除。

## 6. `notifications`

使用者的通知收件匣。Notification 是持久化真相；Socket.IO 僅負責即時推送，漏收後仍可由 HTTP API 重新取得。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | 通知主鍵與前端列表 key。 |
| `recipient_user_id` | UUID | 否 | 收件者；通知列表、未讀數的主要查詢條件。 |
| `actor_user_id` | UUID | 是 | 觸發通知的使用者；系統排程提醒可為 null。 |
| `type` | `NotificationType` | 否 | 業務語意，決定前端顯示文案與互動。 |
| `resource_type` | `NotificationResourceType` | 否 | `resource_id` 所指資源的種類。 |
| `resource_id` | UUID | 是 | polymorphic resource pointer；不建立外鍵。 |
| `dedupe_key` | VARCHAR(160) | 是 | 同一收件者通知去重 key。 |
| `read_at` | TIMESTAMP(3) | 是 | null 代表未讀。 |
| `expires_at` | TIMESTAMP(3) | 是 | 到期後通知仍保留在歷史列表，但不可再執行資源操作；一般通知為 null。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間，也是預設排序依據。 |

約束與索引：

- `@@unique([recipientUserId, dedupeKey])`：同一收件者不能有相同 dedupe key；不同收件者可收到同一事件。PostgreSQL 允許多筆 `dedupe_key = NULL`。
- index：`recipient_user_id, read_at, created_at DESC`，支援未讀篩選與通知列表。
- `recipient_user_id` 使用 `ON DELETE CASCADE`；刪除收件者時一併刪除通知。
- `actor_user_id` 使用 `ON DELETE SET NULL`；保留歷史通知，但移除已不存在的觸發者。

### 6.1 Notification routing 原則

Notification 不保存 payload。前端先依 `type` 判斷顯示文案與互動，再依 `resourceType + resourceId` 呼叫對應的 domain detail API；`WORKSPACE_INVITED` 的 `resourceId` 指向 `WorkspaceInvitation.id`，`PROJECT_MEMBER_ADDED` 的 `resourceId` 指向 `Project.id`。Project member added 的 detail API 另外要求 notification id 與目前收件者，從 Notification 取得 actor display name，再以收件者的 ProjectMember membership 讀取專案名稱、Workspace 名稱、角色與 joinedAt，避免未授權使用 resource pointer 讀取資料。工作區名稱、邀請者名稱、角色與加入時間都以 domain read model 為準，不在 Notification 重複保存。

通知過期不會自動標記已讀，目前未讀查詢沒有排除 expiresAt。

## 7. `workspace_invitations`

已建立 schema、migration 與發送邀請流程。Notification 引用 Invitation，並不取代邀請狀態機。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | 邀請主鍵。 |
| `workspace_id` | UUID | 否 | 邀請加入的工作區。 |
| `invitee_user_id` | UUID | 否 | 已註冊的受邀使用者。 |
| `inviter_user_id` | UUID | 是 | 邀請者，刪除帳號時清空。 |
| `role` | WorkspaceRole | 否 | 預設 MEMBER，目前建立流程使用預設值。 |
| `status` | WorkspaceInvitationStatus | 否 | 預設 PENDING。 |
| `expires_at` | TIMESTAMP(3) | 否 | 目前 Service 設為 now + 7 天。 |
| `responded_at` | TIMESTAMP(3) | 是 | 回覆時間；目前接受與拒絕 invitation 時會寫入。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |

WorkspaceInvitationStatus 包含 PENDING、ACCEPTED、DECLINED、CANCELED、EXPIRED。目前可建立 PENDING；`WorkspaceInvitationExpirationJob` 每分鐘將已到期 PENDING 批次更新為 EXPIRED，再次邀請發現過期 PENDING 時也會條件更新作為 fallback；透過 HTTP API 可將有效 PENDING 更新為 ACCEPTED 並建立 WorkspaceMember，或更新為 DECLINED 且不建立 membership。取消尚未實作。排程只提供最長約一分鐘的最終一致性，回覆操作仍以 `expires_at > now` 作為真相。

- workspace／invitee 外鍵採 ON DELETE CASCADE，inviter 採 ON DELETE SET NULL。
- 索引：`invitee_user_id, status, created_at DESC`、`workspace_id, status, created_at DESC`、`expires_at`。
- 部分唯一索引 `workspace_invitations_workspace_id_invitee_user_id_key`：`(workspace_id, invitee_user_id) WHERE status = 'PENDING'`，同一工作區對同一使用者最多一筆 PENDING（Prisma preview feature `partialIndexes`）。
- Migration：`backend/prisma/migrations/20260905163548_add_workspaec_invitation/migration.sql`（沿用實際目錄拼字）；`20261126030057_workspace_invitation_pending_unique`（清理既有重複 PENDING 後建立部分唯一索引）。

發送邀請的驗證、transaction 範圍與待辦見[邀請與通知](../features/workspace-invitation-notification.md)。

## 8. `projects`

Workspace 之下的專案邊界，也是 Kanban Board 的 aggregate root。ProjectService 的 create flow 會先確認 Workspace membership 與封存狀態，再於同一 Prisma transaction 建立 Project、四個預設 BoardColumns 與 OWNER ProjectMember；`POST /project` 已對外提供此 command。Project list、members、member candidates、addMember、notification detail 與 per-member pin 已形成第一版前後端資料流；獨立 Project detail、角色調整、移除成員、Board snapshot 與 Card persistence 尚未完成。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | Project 主鍵。 |
| `workspace_id` | UUID | 否 | 所屬 Workspace，參照 `workspaces.id`。 |
| `name` | VARCHAR(100) | 否 | Project 顯示名稱。 |
| `description` | VARCHAR(500) | 是 | Project 的簡短說明。 |
| `status` | `ProjectStatus` | 否 | 專案生命週期；預設 `ACTIVE`。 |
| `created_by_id` | UUID | 否 | 建立者，參照 `users.id`；此欄位保存建立紀錄，不直接代表目前操作權限。 |
| `archived_at` | TIMESTAMP(3) | 是 | 軟封存時間；null 代表未封存。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |
| `version` | INTEGER | 否 | Project metadata 的 optimistic concurrency version；預設 1。 |
| `board_revision` | BIGINT | 否 | Column／Card domain mutation 的單調遞增序號；預設 0，對 JavaScript client 應序列化為字串。 |

約束與索引：

- `workspace_id`、`created_by_id` 都使用 `ON DELETE RESTRICT`，避免硬刪除仍被 Project 引用的 Workspace 或建立者。
- index：`workspace_id, archived_at, updated_at DESC`，支援一般 Project 列表與最近更新排序。
- index：`workspace_id, status, archived_at`，支援 Workspace 範圍的狀態篩選。
- index：`created_by_id`，支援依建立者查詢。
- 目前沒有 `workspace_id + name` unique constraint，因此同一 Workspace 可以有同名 Project；API 與前端必須以 UUID 識別。
- `COMPLETED` 不會自動寫入 `archived_at`；完成與封存必須分別處理。
- 建立 Project 時預設 Columns 屬於初始 snapshot，因此 `board_revision` 保持 0；後續成功的 Column／Card mutation 才遞增。

## 9. `project_members`

Project 的最小權限邊界。同一 Project 的所有 Board 共用 ProjectMember，不另外建立 BoardMember。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | Membership 獨立主鍵，供角色調整、移除與通知去重引用。 |
| `project_id` | UUID | 否 | 所屬 Project，參照 `projects.id`。 |
| `user_id` | UUID | 否 | 成員使用者，參照 `users.id`。 |
| `role` | `ProjectRole` | 否 | Project 角色；沒有資料庫預設值。 |
| `joined_at` | TIMESTAMP(3) | 否 | 實際加入 Project 的時間。 |
| `pinned_at` | TIMESTAMP(3) | 是 | 目前成員置頂此 Project 的 UTC 時間；null 代表未置頂。 |

約束與索引：

- `id` 是 UUID primary key；`project_id + user_id` 為 unique constraint，同一使用者在同一 Project 最多一筆 membership。
- index：`user_id`，支援查詢使用者可進入的 Project。
- Project 或 User 被硬刪除時，ProjectMember 使用 `ON DELETE CASCADE` 一併刪除。
- ProjectMember 必須同時是該 Project 所屬 Workspace 的 WorkspaceMember；目前 schema 沒有跨資料表約束，必須由 application service 在 transaction 內驗證。
- 建立 Project 時，Service 會在同一 transaction 建立 Project 與建立者的 `ProjectMember(role=OWNER)`。
- `POST /project/addMember` 會先驗證操作者是未封存 Project 的 OWNER，並確認目標使用者是同一 Workspace 的有效成員；ProjectMember 與 Notification 同 transaction 寫入，`(project_id, user_id)` unique conflict 由 application service 轉為 409。
- `PATCH /project/:projectId/pin` 只更新目前 Session user 對應 membership 的 `pinned_at`；置頂列表依 `pinned_at DESC NULLS LAST`，再依 Project `updated_at DESC, id DESC` 排序。此偏好不改變其他成員的排序。

Project／ProjectMember 初始 migration：`backend/prisma/migrations/20260913135327_add_proejct_and_project_member_data_schema/migration.sql`。目錄中的 `proejct` 是已產生的 migration 名稱拼字；若已套用，不直接更名。獨立 member ID 由 `backend/prisma/migrations/20260915080141_add_project_member_id/migration.sql` 加入；nullable `pinned_at` 由 `backend/prisma/migrations/20260921024927_add_project_pinned_feature/migration.sql` 加入。

`20260915080141_add_project_member_id` 直接新增 `UUID NOT NULL id`，SQL 沒有 database default 或既有資料回填，因此只適合當時沒有 ProjectMember rows 的建置流程。本專案已確認沒有需要保留的舊版資料，環境已清除並重新 deploy，且 2026-09-21 隔離 E2E 已從空資料庫成功套用全部 13 個 migrations；因此不再把 legacy upgrade test 列為目前 blocker。若未來真的出現需要保留舊資料的部署來源，仍必須新增 forward-only 修正 migration，不能修改已套用的歷史 migration。

`20260921024927_add_project_pinned_feature` 只新增 nullable `TIMESTAMP(3)`，既有 membership 會自然得到 null，代表未置頂；這個 migration 不需要資料回填。

## 10. `board_columns`

Project 看板中的欄位。Board 是 UI／read-model 概念，不是資料表；每個 Column 直接屬於一個 Project。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | Column 主鍵。 |
| `project_id` | UUID | 否 | 所屬 Project，參照 `projects.id`。 |
| `title` | VARCHAR(80) | 否 | 欄位顯示名稱。 |
| `color_key` | VARCHAR(30) | 否 | 穩定的視覺語意 key，不保存 CSS class 或色碼。 |
| `position` | INTEGER | 否 | 邏輯排序值，不是 pixel；預設欄位使用 1024 的間隔。 |
| `version` | INTEGER | 否 | Column optimistic concurrency version；預設 1。 |
| `archived_at` | TIMESTAMP(3) | 是 | 軟封存時間。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |

預設 Columns 為「準備開始／coral／1024」、「正在進行／mint／2048」、「等待檢視／amber／3072」、「已完成／violet／4096」。`color_key` 是固定色票的 design token，不代表工作流程狀態；合法值由 `@kanban/contracts/board` 的 runtime whitelist 管理。`position` 保留間距以便插入；移動時依 `position, id` 排序，看板讀取時則依 `position ASC, updated_at DESC` 排序。位置不設唯一約束。Project hard delete 時使用 `ON DELETE CASCADE`；正常產品流程仍應優先採 Project／Column soft archive。

索引：`project_id, archived_at, position, id`。Migration：`backend/prisma/migrations/20260921083115_add_project_board_structure/migration.sql`，同時在 `projects` 加入 `version`／`board_revision`，建立 `board_columns`，並從 `NotificationResourceType` 移除 `BOARD`。

`backend/prisma/migrations/20260921120000_rename_board_column_color_keys/migration.sql` 將舊的 `ready／active／review／done` data tokens 轉為中性的 `coral／mint／amber／violet`，避免自訂或拖曳 Column 後把顏色誤解為固定狀態。

## 11. `cards`

Kanban 卡片，透過 `column_id` 歸屬欄位，再由欄位歸屬 Project；**不存 `project_id`**，權限以 card → column → project 關聯檢查。規則見 [Board 規格](../features/board.md) §4.2。Migration：`20261102070348_add_card_model`。

| 欄位 | 型別 | Null | 說明 |
| --- | --- | --- | --- |
| `id` | UUID | 否 | 主鍵。 |
| `column_id` | UUID | 否 | FK → board_columns，刪除欄位時 cascade（一般只封存欄位）。 |
| `title` | VARCHAR(200) | 否 | 標題。 |
| `description` | TEXT | 是 | 描述；5000 字上限由 DTO 驗證。 |
| `position` | INT | 否 | 欄位內排序，間隔 1024。 |
| `version` | INT | 否 | 預設 1；編輯內容時 +1，移動卡片不改變。 |
| `created_by_id` | UUID | 否 | FK → users，restrict。 |
| `category_id` | UUID | 是 | FK → card_categories。封存與還原保持此關聯。 |
| `archived_at` | TIMESTAMP(3) | 是 | 封存時間，只能封存，不能刪除。 |
| `created_at` | TIMESTAMP(3) | 否 | 建立時間。 |
| `updated_at` | TIMESTAMP(3) | 否 | 最後更新時間。 |

索引包括 `column_id, archived_at, position, id`、`created_by_id` 和 `category_id`。卡片類別表 `card_categories` 見 [Board 規格](../features/board.md) §4.5。

### 11.1 欄位管理與封存還原（規劃）

[Board §10](../features/board.md#10-欄位管理與封存還原) 沿用 `board_columns`、`cards` 的 `archived_at`、`version`、`position` 和 `projects.board_revision`。不新增封存表，不做硬刪除或定期清除。欄位實體刪除會連帶刪除卡片，封存流程不可使用該操作。

| 查詢 | 同一專案內的條件 |
| --- | --- |
| 一般看板 | 只取 `board_columns.archived_at IS NULL` 的欄位，其中只顯示 `cards.archived_at IS NULL` 的卡片 |
| 封存欄位 | `board_columns.archived_at IS NOT NULL`，每欄計算 `cards.archived_at IS NULL` 的筆數，包含零張的欄位 |
| 封存卡片 | `cards.archived_at IS NOT NULL`，透過原欄位取得專案與欄位狀態，保留父欄已封存的結果 |

封存整欄只更新該欄，保留所有子卡片的封存時間、版本和排序。還原欄位清除該欄封存時間，位置取專案可見欄位最大值加 1024。還原單卡先確認原欄未封存，再將卡片追加到該欄可見卡片最大位置加 1024。兩者若無可見項目均從 1024 開始。

**交易順序**

1. 同一專案內的寫入以 Project 資料列鎖序列化。取得鎖後，在同一交易內重驗專案、工作區、成員角色與資源歸屬。G-2 已讓既有卡片寫入與欄位拖曳重查目前的來源、目標及排序參照。新增欄位與類別也在鎖內重驗角色，類別查重在重驗後執行。
2. 確認操作者有權限後，重複封存或還原若已達目標，直接回傳目前 revision 和 `changed: false`。此時不能以預先遞增 revision 取得鎖而留下無效版本。
3. 需要變更時比對 `expectedVersion`。封存欄位另查該欄未封存卡片 ID，與 `expectedActiveCardIds` 做無序集合比較。版本或集合不符就回 409，交易不留下任何變更。
4. 編輯、封存、還原只遞增目標的 `version` 一次。移動或重排只改位置，不遞增內容版本。一次實際修改在同一交易內增加一次 `board_revision`，提交後才[廣播事件](../architecture/socketio-auth.md#41-欄位管理與封存還原規劃)。

**索引評估**

H-1 的封存清單依 `archived_at DESC, id DESC` 分頁。2026-12-20 在隔離的 PostgreSQL 18 測試庫額外加入 100 欄與 10,000 張卡片，用 `EXPLAIN (ANALYZE, BUFFERS)` 檢查無關鍵字的首頁示例 SQL（取 21 筆）。欄位查詢反向掃描現有索引，卡片計數使用既有索引。卡片查詢採循序掃描、Hash Join 和 top-N 排序。兩條示例查詢在這批資料下均低於 1 ms，暫不新增索引。正式環境資料量及專案分布不同，若查詢變慢，需以實際 Prisma SQL 重新評估。

## 12. 後續資料模型

下列是已規劃、但尚未建立的資料表；新增時需同步更新本文件、Prisma schema、contracts、migration 與測試：

- `reminders`：負責未來排程時間；到期時才建立 `CARD_REMINDER` Notification。
- `outbox_messages`：需要可靠背景投遞與 message queue 時才加入。

## 13. Migration 規則

1. 先修改 `backend/prisma/schema.prisma`。
2. 產生可審閱的 Prisma migration，確認 SQL 的 enum、index、FK 與 delete behavior。
3. migration 成功後，更新本文件的「目前範圍」與 table 說明。
4. 不修改已在共享環境套用過的 migration；新增下一個 migration 修正。
