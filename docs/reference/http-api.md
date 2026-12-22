# 目前 HTTP API

最後核對：2026-10-30，依 Controllers、Service、DTO、Prisma 與 `packages/contracts`。除標記「規劃」的段落外，本文描述**目前的行為**。尚未實作的功能與缺口見[進度](../progress.md)，目標設計見 `features/` 底下的規格。

## 基本約定

- 預設 base URL：`http://localhost:4001/v1/api`。2026-10-06 起 `main.ts` 設定全域前綴 `v1/api`（排除 `GET /health`，目前尚未實作），下表路徑皆需加上此前綴，例如 `POST /v1/api/auth/signup`。Socket.IO 不受前綴影響，仍為 `/socket.io/`。E2E 測試未套用前綴。
- 除公開 Auth 端點外，下表受保護的路徑都使用 `sessionId` HttpOnly Cookie。
- SessionGuard 從 Redis 驗證 Cookie，將 userId 放入 request，必要時用 Set-Cookie 輪轉。
- 成功與錯誤皆包成 `{ code, data, message, time, error }`；以下「data」指 envelope 內部資料。
- DTO whitelist、transform、forbidNonWhitelisted 已開啟；詳細錯誤格式見 [API contract](api-contract.md)。
- 每個回應都帶 `X-Request-Id` header（server 產生的 UUID，不採用請求自帶的值），可用來在 log／Seq 查詢該請求，見 [Logging 規格](../architecture/logging.md) §7。
- 開發環境（`NODE_ENV=development`）另提供 `GET /media/...` 讀取頭像圖片，不在 `/v1/api` 前綴下；正式環境不掛載。
- 使用 `ParseUUIDPipe` 且未指定版本的 path param 接受一般 UUID，並非只接受 v4；格式錯誤會由 Filter 回 400 / RequestError (4000)。DTO 上的 `@IsUUID('4')` 則只接受 v4，驗證失敗回 400 / ValidationError (1000)。

## 已實作端點

| Method / path | 身分與權限 | Request | 成功 status / data |
| --- | --- | --- | --- |
| POST `/auth/signup` | 公開 | `{ email, password, name }` | 201 / `SignupResult`；code 1 或 2007，均不建立 Session。同一 IP 超過上限 429 / SignupRateLimited (2010) |
| POST `/auth/login` | 公開 | `{ email, password }` | 200 / null；已驗證 LOCAL 帳號才設定 Session Cookie。失敗次數超過上限 429 / LoginRateLimited (2009) |
| POST `/auth/logout` | 不套 Guard | 無 body；可帶 Cookie | 200 / null；撤銷本次 token 並清 Cookie |
| PATCH `/auth/verify/:token` | 公開，不需 Session | URL token；無 body | 200 / null；消耗 token，不建立 Session |
| POST `/auth/resend-verification-email` | 公開，不需 Session | `{ email }` | 202 / `{ retryAfterSeconds }`；條件式受理 |
| POST `/auth/reset-password` | 公開，憑有效重設 token | `{ token, password }` | 200 / null，更新密碼並撤銷原有 Session 與 Socket |
| GET `/user/userInfo` | 有效 Session | 無 | 200 / PublicUser |
| POST `/user/avatar` | 有效 Session，只能操作自己的頭像 | `multipart/form-data`，檔案欄位 `avatar`（≤ 5 MiB） | 200 / `AvatarImageSet`；同步產生 128px `mediumUrl`，`smallUrl`／`largeUrl` 為 null，數秒後由 Worker 補上。錯誤：缺檔 400 / ValidationError (1000)、無法解碼或格式不符 400 / AvatarInvalidImage (6001)、超過 5 MiB 413 / RequestError (4000)、MIME 不支援 415 / AvatarUnsupportedType (6003)、每 60 秒超過 5 次 429 / AvatarRateLimited (6004，`data.retryAfterSeconds`)、寫檔或 DB 失敗 503 / AvatarStorageUnavailable (6005)。見[頭像規格](../features/avatar.md) |
| DELETE `/user/avatar` | 有效 Session，只能操作自己的頭像 | 無 | 200 / null；冪等，原本沒有頭像也回 200；刪除 DB 後刪除 media 與 temp 資料夾，刪檔失敗只記 log |
| POST `/workspaces` | 有效 Session | `{ name }` | 201 / WorkspaceDto |
| GET `/workspaces` | 有效 Session | 無 | 200 / WorkspaceListItemDto[] |
| GET `/workspaces/:workspaceId/members` | 有效 Session，且為未封存工作區成員 | UUID path param | 200 / WorkspaceMemberDto[] |
| POST `/workspaceInvitation/invite` | 有效 Session，且為未封存工作區 Owner | `{ workspaceId, email }` | 201 / null，message 為「邀請已送出」 |
| POST `/workspaceInvitation/accept` | 有效 Session，且為該有效 PENDING 邀請的受邀者 | `{ invitationId }` | 200 / null，message 為「已接受邀請」；建立 WorkspaceMember |
| POST `/workspaceInvitation/decline` | 有效 Session，且為該有效 PENDING 邀請的受邀者 | `{ invitationId }` | 200 / null，message 為「已拒絕邀請」；不建立 WorkspaceMember |
| GET `/workspaceInvitation/:workspaceInvitationId` | 有效 Session，且為該邀請的受邀者 | UUID path param | 200 / `WorkspaceInvitationDetail`；只回傳本人可查看的邀請 |
| GET `/notifications` | 有效 Session，只查本人收件匣 | 目前無 query DTO | 200 / `{ items, nextCursor }` |
| GET `/notifications/unreadCount` | 有效 Session，只查本人未讀數 | 無 | 200 / `{ count }` |
| PATCH `/notifications/read` | 有效 Session，只能標記本人通知 | `{ notificationId }` | 200 / null；通知不存在或不屬於本人回 404 |
| PATCH `/notifications/readAll` | 有效 Session，只能標記本人通知 | 無 | 200 / number；回傳本次實際標記的筆數，沒有未讀時為 0 |
| POST `/project` | 有效 Session，且為未封存 Workspace 的成員 | `{ name, description?, workspaceId }` | 201 / null，message 為「創建成功」；建立 Project 與 OWNER ProjectMember |
| GET `/project/:projectId/memberCandidates` | 有效 Session、未封存 Project 與 Workspace 的 Project OWNER | Path `projectId` | 200 / 同 Workspace 成員清單；`projectRole=null` 代表尚未加入 |
| POST `/project/addMember` | 有效 Session、未封存 Project 的 OWNER；目標 membership 必須屬於同一個有效 Workspace | `{ projectId, workspaceMemberId, role }`，role 僅允許 EDITOR／VIEWER | 201 / null，message 為「新增專案成員成功」；建立 ProjectMember 與通知 |
| GET `/project/notificationDetail/:notificationId` | 有效 Session，只能查本人收到且類型正確的 Project member added 通知 | UUID path param | 200 / `ProjectMemberAddedNotificationDetail`；回傳 Project、Workspace、邀請者、角色與加入時間 |
| GET `/project/:projectId/members` | 有效 Session，且為未封存 Project 的 ProjectMember；目前未檢查 Workspace 封存 | UUID path param | 200 / `ProjectMemberDto[]` |
| GET `/project/:workspaceId` | 有效 Session，且為未封存 Workspace 的成員 | UUID path param | 200 / `ProjectListItemDto[]`；只回傳目前使用者所屬且未封存的 Project |
| PATCH `/project/:projectId/pin` | 有效 Session，且為未封存 Project／Workspace 的 ProjectMember | Path `projectId`；body `{ pinned: boolean }` | 200 / null，message 為「更新成功」；只修改目前使用者自己的 `ProjectMember.pinnedAt` |

Logout 若 Redis 操作拋錯，Controller 仍清 Cookie，但錯誤會交由 Filter 回傳，不能保證總是 200。

## Auth API 詳細規格

Email 欄位會 trim 並轉小寫，需符合 Email 格式且最多 320 字元；登入／註冊 password 為 8–72 字元，不 trim。註冊 name 會 trim，非空且最多 100 字元。confirmPassword 與同意條款目前只在前端驗證，不傳給 API；額外 body 欄位回 400 / ValidationError。

所有範例 Email、時間均為假資料。`retryAfterSeconds` 以後端回傳值為準，冷卻由 `RATE_LIMIT_VERIFY_EMAIL_SECONDS` 設定，預設 60 秒。

### POST /auth/signup

Request：`{ "email": "user@example.com", "password": "example-password", "name": "示範使用者" }`。

| 結果 | HTTP / code | data | 前端動作（第 1 階段已實作） |
| --- | --- | --- | --- |
| 帳號建立、工作入列 | 201 / Success (1) | `{ accountCreated: true, emailQueued: true, retryAfterSeconds: 60 }` | 直接進入信箱提示頁，顯示已安排寄送與首次冷卻；完成驗證後前往登入 |
| 帳號建立，但設定冷卻或入列失敗 | 201 / SignupEmailQueueFailed (2007) | `{ accountCreated: true, emailQueued: false, retryAfterSeconds: number }` | 直接進入信箱提示頁並顯示失敗 Dialog；保留後端冷卻，稍後同頁重寄，不重新註冊 |
| Email 已存在（前置查詢） | 409 / EmailAlreadyRegistered (2002) | null | 留在表單，提供登入入口；登入未驗證時再進入重寄提示頁 |
| 同一 IP 註冊次數超過上限 | 429 / SignupRateLimited (2010) | `AuthRateLimitedData`：`{ retryAfterSeconds: number }` | 留在表單，送出按鈕下方顯示倒數並停用送出，倒數結束後恢復 |
| DTO 錯誤 | 400 / ValidationError (1000) | null | 以 error 顯示欄位錯誤 |
| 建立帳號等未處理例外 | 500 / InternalError (5000) | null | 顯示服務失敗；不能從一般 500 推定帳號建立結果 |

201 的 `emailQueued: true` 只表示 BullMQ 接受工作；SMTP 在 Worker 非同步執行，之後的寄信失敗不會改寫這次 HTTP 回應。201 / 2007 也會走 Axios 的成功分支，前端必須讀取 code 與 data，不能只在 catch 處理排信失敗。排信失敗保留已存在的冷卻；Redis 無法查 TTL 時以設定秒數回傳。

部分成功範例（HTTP 201）：

```json
{
  "code": 2007,
  "data": { "accountCreated": true, "emailQueued": false, "retryAfterSeconds": 60 },
  "message": "帳號已建立，驗證信暫時無法寄送，請稍後重寄",
  "time": "2026-09-27T00:00:00.000Z",
  "error": null
}
```

### POST /auth/login

Request：`{ "email": "user@example.com", "password": "example-password" }`。

| 結果 | HTTP / code | data / 副作用 |
| --- | --- | --- |
| LOCAL 帳號、密碼正確且已驗證 | 200 / Success (1) | null；建立 Session，設定 HttpOnly sessionId Cookie |
| 帳號不存在、非 LOCAL、無密碼或密碼錯誤 | 401 / InvalidCredentials (2001) | null；不建立 Session |
| 密碼正確但 emailVerifiedAt 為 null | 403 / EmailVerificationRequired (2005) | `{ email: "user@example.com" }`；不建立 Session、不設定登入 Cookie |
| 失敗次數超過上限（任一維度） | 429 / LoginRateLimited (2009) | `AuthRateLimitedData`：`{ retryAfterSeconds: number }`；不比對密碼，正確密碼也回 429 |
| DTO 錯誤／服務故障 | 400 / 1000 或 500 / 5000 | null；Redis 故障時限流擋下，回 500 |

**Rate limit**（[規格](../features/rate-limit.md)）：檢查在查 DB 之前，所以帳號存不存在都會被擋，不會洩漏帳號是否存在。計數的是失敗（帳號不存在、非 LOCAL、密碼錯誤）；密碼正確（200 或 403 / 2005）時 `email + IP` 清空，`IP` 與 `email` 各退回 1。被擋的請求不計數。

| 維度 | 預設上限／視窗 | env |
| --- | --- | --- |
| email + IP | 5 次／15 分鐘 | `RATE_LIMIT_LOGIN_EMAIL_IP_*` |
| IP | 50 次／15 分鐘 | `RATE_LIMIT_LOGIN_IP_*` |
| email | 100 次／1 小時 | `RATE_LIMIT_LOGIN_EMAIL_*` |

signup 以 IP 計數，預設 20 次／1 小時（`RATE_LIMIT_SIGNUP_IP_*`），每次請求都算（含 409）、不退回。`retryAfterSeconds` 是所有超過上限的維度中剩餘時間最長者，毫秒無條件進位成秒，最小為 1；訊息固定為「嘗試次數過多，請稍後再試」，不透露是哪個維度。IP 取自 `req.ip`，由 `TRUST_PROXY_HOPS` 決定信任幾層 `X-Forwarded-For`（[規格](../features/rate-limit.md) §6）。

429 範例（HTTP 429）：

```json
{
  "code": 2009,
  "data": { "retryAfterSeconds": 420 },
  "message": "嘗試次數過多，請稍後再試",
  "time": "2026-11-19T00:00:00.000Z",
  "error": null
}
```

前端遇到 2005 應帶回應中的 Email 前往 `/checkEmail`，清除密碼輸入；進頁本身不自動重寄。註冊 201 也會進入同頁，但使用註冊結果文案。2005 不等於 Session 失效的 2003，不應觸發全域 session-expired 清理。

### PATCH /auth/verify/:token

信件 URL 是 `${FRONTEND_URL}/verifyEmail/:token`；前端公開頁面從路由讀 token，再向後端 `PATCH /auth/verify/:token` 送出一次請求，無 request body。驗證期間顯示載入畫面，成功後顯示前往登入；不自動建立 Session。

| 結果 | HTTP / code | data |
| --- | --- | --- |
| 有效 token、符合原 userId 與 Email 的 LOCAL 帳號 | 200 / Success (1) | null |
| token 無效、到期、已消耗、內容缺漏或使用者不符合 | 400 / AuthVerifyFail (2004) | null |
| Redis／DB 操作失敗 | 500 / InternalError (5000) | null |

先更新 DB 再刪 Redis token；已驗證帳號使用另一封仍有效的信也回 200，不重寫驗證時間。同一個 token 消耗後再次使用回 400，不能辨認是已用、過期還是錯誤 token，UI 合併顯示「連結已無法使用」。若 DB 已更新但 DEL 失敗，這次回 500，可重試清理。驗證成功不登入、不改變既有 Session。

目前沒有 token path 的專用 DTO；缺少 token 的 URL 不屬於此 handler，不能依賴後端回 2004。前端 `/verifyEmail` 直接顯示連結不可用，不呼叫 API。2004 與 500／網路錯誤使用不同 Dialog；後者允許手動重試，且不推定連結已失效。

### POST /auth/resend-verification-email

Request：`{ "email": "user@example.com" }`。

| 結果 | HTTP / code | data |
| --- | --- | --- |
| 申請受理 | 202 / Success (1) | `{ retryAfterSeconds: 60 }` |
| 冷卻中 | 429 / EmailVerificationCooldown (2006) | `{ retryAfterSeconds: number }`，剩餘 TTL，最小為 0 |
| 符合條件但入列失敗 | 503 / VerificationEmailQueueFailed (2008) | `{ retryAfterSeconds: number }` |
| DTO 錯誤／Redis 取得資格或查帳號失敗 | 400 / 1000 或 500 / 5000 | null |

所有合法 Email 都先以 Redis SET NX EX 取得冷卻資格，再查帳號；只有未驗證 LOCAL 帳號會入列。不存在、已驗證及 GOOGLE 帳號均回相同 202 與受理文案，且也適用 429 冷卻。202 不保證實際寄信。重寄產生新 token，但不主動取消舊 token；有效期限從各工作寫入 Redis 時計算。

429 範例：

```json
{
  "code": 2006,
  "data": { "retryAfterSeconds": 42 },
  "message": "冷卻中，請稍後再試",
  "time": "2026-09-27T00:00:00.000Z",
  "error": null
}
```

倒數資訊固定放 `data`，沒有 Retry-After header。前端可自行算 `retryAt = Date.now() + retryAfterSeconds * 1000`；retryAt 不是 API 欄位。500／網路錯誤可能無倒數資料，不可視為冷卻已解除。

Auth response 目前沒有 token、jobId、驗證到期時間或 SMTP 寄送狀態。登入 403 也不提供剩餘冷卻秒數；無本機暫存時可顯示寄送按鈕，提交遇到 429 再依回應校正倒數。精確的驗證期限顯示在信件中，前端先使用「請在信件標示的期限內完成驗證」。詳細 Worker 流程見[寄信規格](../features/email-verification-worker.md)。

### POST /auth/reset-password

送出 `ResetPasswordRequest` 型別的 JSON body，`token` 是重設連結中的 UUID v4，`password` 是 8–72 字元的新密碼。兩個欄位都保留輸入原樣。

| 結果 | HTTP / code | data |
| --- | --- | --- |
| 密碼更新成功 | 200 / Success (1) | null |
| Request body 格式不符 | 400 / ValidationError (1000) | null；`error` 提供欄位訊息，`token` 和 `password` 的錯誤值為 null |
| 連結無效、過期、已使用、已被取代，或帳號已無法使用這條連結 | 400 / PasswordResetTokenInvalid (2011) | null |
| 等待帳號鎖逾時 | 503 / RequestError (4000) | null；稍後可手動重試 |
| Redis 或資料庫操作出現未處理例外 | 500 / InternalError (5000) | null |

成功後使用者要用新密碼重新登入。此端點不簽發 Session Cookie。[忘記密碼規格](../features/forgot-password.md)

## Public data

- SignupResult：`accountCreated: true, emailQueued: boolean, retryAfterSeconds: number`。
- ResendVerificationEmailResult：`retryAfterSeconds: number`。
- AvatarImageSet：`smallUrl: string | null, mediumUrl: string, largeUrl: string | null`；網址只含隨機 uploadId，不含 userId。
- 清單用的 `avatarUrl`（ProjectMemberDto、WorkspaceMemberDto、MemberCandidate）：`smallUrl ?? mediumUrl`，沒有頭像時為 null。
- ProjectMemberDto：`memberId, displayName, role, avatarUrl`；memberId 是 ProjectMember UUID，沒有 joinedAt。
- PublicUser：`email, displayName, avatar`；`avatar` 為 `AvatarImageSet | null`，沒有頭像時為 null。實際完整型別見 `packages/contracts/user.ts`。
- WorkspaceDto：`id, name, createdAt, updatedAt`。
- WorkspaceListItemDto：上述欄位加 `currentUserRole`。
- WorkspaceMemberDto：`memberId, displayName, role, avatarUrl`；memberId 是 membership UUID。
- WorkspaceInvitationDetail：`invitationId, workspaceId, workspaceName, inviterName, role, status, expiresAt, respondedAt`；詳細型別見 `packages/contracts/workspaceInvitation.ts`。
- ProjectListItemDto：`id, workspaceId, name, description, status, createdAt, updatedAt, pinnedAt`；只包含目前使用者是 ProjectMember 且 Project 未封存的資料，不包含 `currentUserRole`。`pinnedAt` 為 ISO 8601 字串或 null，來自目前使用者自己的 ProjectMember。
- MemberCandidate：`workspaceMemberId, displayName, projectRole, avatarUrl`；前端新增 Project member 時只提交 membership id，不取得內部 userId。
- ProjectMemberAddedNotificationDetail：`role, projectName, projectId, workspaceName, workspaceId, inviterName, joinedAt`；只由通知收件者取得，詳細型別見 `packages/contracts/project.ts`。
- PublicNotification：`id, type, resourceType, resourceId, readAt, expiresAt, createdAt`；不包含 recipientUserId、actorUserId、dedupeKey、workspaceId 或 payload。`resourceId` 由 `type + resourceType` 導向對應的 domain detail API。
- 日期以 ISO 8601 字串回傳；nullable 日期保留 null。

公開 HTTP response 與前端 shared contract 不得包含內部 `User.id`／`userId`。成員相關 UI 必須使用 `workspaceMemberId` 或 `projectMemberId` 等 membership identifier；Backend 由 membership 在 server 內部解析 userId。SessionGuard 寫入 request 的 userId、資料庫關聯與 `user:{userId}` Socket room 都屬於 Backend 內部實作，不是公開 API contract。

## Workspace 邊界

建立 Workspace 的 name 會 trim，需非空且最多 100 字元。建立者透過 nested create 同時成為 Owner。列表只回本人加入且未封存的工作區。

成員查詢會先檢查呼叫者 membership 與 archivedAt，無存取權回 404 / RequestError (4000)，因 Service 拋的是一般 `NotFoundException`。邀請要求 workspaceId 為 UUID v4，email 會 trim／lowercase 並限制 320 字元；業務錯誤如下：

| 情況 | HTTP status / code |
| --- | --- |
| 不是 Owner、無 membership 或工作區封存 | 403 / RequestError (4000) |
| 受邀帳號不存在 | 404 / ResourceNotFound (3001) |
| 邀請自己 | 400 / RequestError (4000) |
| 已是成員、已有有效 PENDING 邀請、過期更新競爭失敗 | 409 / RequestError (4000) |

邀請成功不會直接加入成員。接受與拒絕共用 UUID v4 `invitationId` DTO；找不到 invitation 時回 404 / ResourceNotFound (3001)，其餘非受邀者、已回覆或已過期等條件式更新筆數為 0 時回 409 / RequestError (4000)。接受成功會在同一 transaction 建立 WorkspaceMember；拒絕成功只寫入 DECLINED 與 respondedAt。另有每分鐘執行的背景 job 將已到期 PENDING invitation 改為 EXPIRED；操作端仍自行驗證 expiresAt，不依賴排程已執行。詳見[邀請與通知](../features/workspace-invitation-notification.md)。

## Notification 邊界

目前 Controller 只傳 recipientUserId。Repository 雖已支援 cursor、limit、type、unreadOnly，但尚未接 query DTO；HTTP 固定使用預設每頁 20 筆，依 createdAt DESC、id DESC 排序。回應有 nextCursor，但目前不能透過 HTTP 傳 cursor 取得下一頁。通知列表只回傳 type 與 resource pointer；前端依 `type` 選擇 domain detail API：`WORKSPACE_INVITED` 使用 `resourceId` 呼叫 `GET /workspaceInvitation/:workspaceInvitationId`，`PROJECT_MEMBER_ADDED` 使用 notification id 呼叫 `GET /project/notificationDetail/:notificationId`。

未讀數條件只有 `recipientUserId + readAt = null`，過期通知仍會計入。單筆已讀以 `notificationId + recipientUserId + readAt IS NULL` 條件更新；全部已讀同樣限定目前 Session 的 recipient，兩者皆為冪等操作。通知以 HTTP 載入為持久化真相；邀請與 Project member added 都在 transaction commit 後由 Socket.IO 以 `notification:created` 推送 `PublicNotification` 摘要給收件者目前在線的 user room。接受邀請建立 WorkspaceMember 的 transaction commit 後，另以 `workspace:memberChanged` `{ workspaceId }` 推送給該 Workspace room 的目前訂閱者；前端再呼叫成員清單 API，不把事件 payload 當作完整資料。前端透過集中式 notification effect／resource sync handler 更新 domain Store：Workspace 與 Project 已接上，Board／Card 尚為佔位。Socket 斷線或漏收時仍需由前端重新呼叫通知列表、未讀數或對應 domain API，因目前尚未完成 reconnect resync。

## Project 邊界

建立 Project 時，name 會 trim 且限制 100 字元，description 會 trim、空字串轉為未提供並限制 500 字元，workspaceId 必須是 UUID v4。任一未封存 WorkspaceMember 都可建立 Project；Service 在同一 transaction 建立 Project 與建立者的 `ProjectMember(role=OWNER)`。目前成功回應不回傳新 Project。

`GET /project/:workspaceId` 會先驗證目前使用者是該 Workspace 的有效成員，再透過 `workspaceId + userId` 查詢其所屬且未封存的 Project。Project 的 `status` 不作額外過濾，因此 `ACTIVE`、`ON_HOLD`、`COMPLETED` 都可能回傳。排序固定為目前 membership 的 `pinnedAt DESC NULLS LAST`，再依 Project `updatedAt DESC, id DESC`；不同使用者可以對同一個 Project 有不同排序。

`PATCH /project/:projectId/pin` 接受 `{ pinned: true }` 或 `{ pinned: false }`。`true` 會把目前成員的 `pinnedAt` 寫成 Server UTC 現在時間，`false` 會寫回 null。這是 membership preference，不修改 Project、其他成員或 `Project.updatedAt`；任何仍有效的 ProjectMember 都能管理自己的置頂狀態，不要求 OWNER。前端成功後以本機時間 optimistic 更新並用相同規則重排，重新載入列表時以 Server 回傳的 `pinnedAt` 為準。

`GET /project/:projectId/memberCandidates` 提供新增成員 UI 的 read model，列出 Project 所屬 Workspace 的成員；`projectRole` 為 `null` 表示可加入，非 `null` 表示已加入並供前端停用。此清單只開放 Project OWNER，且封存的 Project／Workspace 不可存取。

`POST /project/addMember` 是 command-style endpoint，不採邀請接受／拒絕流程。`workspaceMemberId` 必須指向 Project 所在 Workspace 的有效 membership；只有未封存 Project 的 OWNER 可操作，且 shared contract 與 runtime DTO 都只允許 `EDITOR`／`VIEWER`。ProjectMember 與 `PROJECT_MEMBER_ADDED` Notification 在同一 transaction 建立，通知使用 `resourceType=PROJECT`、`resourceId=projectId`，commit 後才向目標使用者的 user room 推送 `notification:created`。`(projectId, userId)` unique constraint 是重複加入的最終併行保護，Prisma P2002 轉為 409。

`GET /project/notificationDetail/:notificationId` 會先以 `notificationId + recipientUserId` 查詢收件者自己的通知，再確認 `type=PROJECT_MEMBER_ADDED`、`resourceType=PROJECT` 與 `resourceId` 存在；接著用收件者的 ProjectMember membership 讀取 Project、Workspace 與 joinedAt。通知不存在、不是本人通知、類型／資源不符、成員不存在，或 Project／Workspace 已封存時，皆回 404 / `ResourceNotFound`。因此前端不會直接信任通知列表的 resource pointer 作為完整授權依據。

前端點擊 `PROJECT_MEMBER_ADDED` 通知內容時，流程為「標記單筆已讀 → 關閉 Notification Dropdown → 呼叫 detail API → 開啟 Project Member Added Notification Detail Dialog」。Dialog 顯示邀請者、專案、工作區、Project role 與加入時間；載入中使用 skeleton，API 失敗提供 retry；成功後的「前往專案」導向 `/projects/:projectId` 的 `ProjectView`，並以 `workspaceId` query 保留 Workspace context。

| 情況 | HTTP status / code |
| --- | --- |
| 建立者不是 WorkspaceMember | 404 / ResourceNotFound (3001) |
| 建立 Project 時 Workspace 已封存 | 400 / RequestError (4000) |
| addMember 操作者不是 Project OWNER、Project 不存在或已封存 | 403 / RequestError (4000) |
| 目標 Workspace membership 不存在、已失效或屬於其他 Workspace | 404 / ResourceNotFound (3001) |
| 目標已是 ProjectMember，包含併行 unique conflict | 409 / RequestError (4000) |
| pin 操作者不是有效 ProjectMember，或 Project／Workspace 已封存 | 403 / RequestError (4000) |
| pin body 不是 boolean 或含額外欄位 | 400 / ValidationError (1000) |
| pin 通過 membership 檢查但更新筆數為 0 | 400 / RequestError (4000) |

Project list 的存取錯誤如下：

| 情況 | HTTP status / code |
| --- | --- |
| 不是 WorkspaceMember 或找不到 Workspace | 404 / ResourceNotFound (3001) |
| Workspace 已封存 | 400 / RequestError (4000) |

## Board：現有 API

以下路徑已掛載於 BoardModule，均套 SessionGuard。階段 E 沿用現有新增欄位 API。後續欄位和封存管理契約另列於下節。

| Method / path | Request | 現況 response | 完成程度 |
| --- | --- | --- | --- |
| GET `/board/:projectId` | UUID path param | 200 / `BoardSnapshot` | 只允許未封存 Project／Workspace 的 ProjectMember（含 VIEWER），否則 404 / ResourceNotFound (3001) |
| POST `/board/addColumn` | `{ projectId, title, colorKey }` | 201 / `AddColumnResult`：`{ column: BoardColumnSnapshot（cards 為空陣列）, boardRevision: string }`（F-1 起含 `version`，不公開 `archivedAt`） | 已檢查有效 Project OWNER／EDITOR，transaction 新增 Column 並遞增 revision |
| POST `/board/addCard` | `{ columnId, title, description?, categoryId? }`；title trim 後 1–200 字，description 最多 5000 字 | 201 / `CardMutationResult`：`{ card, boardRevision }` | 只允許欄位所屬 Project 的 OWNER／EDITOR，且欄位、Project、Workspace 皆未封存；否則（含 VIEWER）404 / ResourceNotFound (3001)。卡片放在欄位最下面，`boardRevision` +1，只有空白的描述存成 null |
| PATCH `/board/updateCard` | `{ cardId, title?, description?, categoryId?, expectedVersion }`，title、description、categoryId 至少送一個 | 200 / `CardMutationResult` | 權限同 addCard（含 VIEWER 回 404）。description 不送＝不改、空字串或只有空白＝清空（null）。版本不符 409 / CardVersionConflict (7001)；都沒送 400 / ValidationError (1000)。成功時卡片 `version` 與 `boardRevision` 各 +1 |
| PATCH `/board/archiveCard` | `{ cardId, expectedVersion }` | 200 / `ArchiveCardResult`，含 `{ cardId, columnId, changed, boardRevision }` | 權限同 addCard（含 VIEWER 回 404）。已單獨封存的卡片回 `changed: false`，僅隨整欄隱藏的卡片回 404。仍需封存時若版本不符回 409 / CardVersionConflict (7001)。封存後可透過下方 `PATCH /board/restoreCard` 還原 |
| PATCH `/board/moveColumn` | `{ columnId, afterColumnId }`；`afterColumnId: null` 代表放在最前面，必須明確送出 | 200 / `MoveColumnResult`：`{ columns: [{ id, position }], boardRevision }`，專案內所有未封存欄位的最新 position | 2026-11-12（Board D-1）完成。權限同 addCard（OWNER／EDITOR，VIEWER 與非成員 404）；`afterColumnId === columnId` 400；`afterColumnId` 不存在、封存或屬於別的專案 409 / ColumnMoveConflict (7004)；不檢查 boardRevision；`boardRevision` +1 並廣播 `board:columnMoved`。見 [Board 規格](../features/board.md) §8.3 |

`GET /board/:projectId` 回傳 `BoardSnapshot`（`packages/contracts/board.ts`）：`{ boardRevision: string, currentUserRole: ProjectRole, categories: CardCategorySnapshot[], columns: [{ id, title, colorKey, position, version, cards: [{ id, columnId, title, description, categoryId, position, version, createdAt, updatedAt }] }] }`。只含未封存的欄位與卡片；欄位依 position ASC、updatedAt DESC 排序，卡片依 position ASC、updatedAt DESC。`boardRevision` 是 BigInt，以字串傳輸；日期為 ISO 8601。`currentUserRole` 是目前使用者在此專案的角色，前端用來決定 VIEWER 唯讀。成員但所有欄位都已封存時 `columns` 為空陣列；非成員、Project 或 Workspace 已封存、Project 不存在一律 404 / ResourceNotFound (3001)，不透露 Project 是否存在。`addColumn` 回傳的欄位沿用同一個 `BoardColumnSnapshot`。

新增 Column 的 projectId 必須 UUID v4；title trim、非空且最多 80 字元；colorKey 限 coral／mint／amber／violet。position 設為未封存欄位的最大值加 1024（空集合從 1024 開始）。無 membership、VIEWER、Project 或 Workspace 已封存回 403 / RequestError；DTO 錯誤回 400 / ValidationError。

前端 ProjectView 呼叫 GET `/board/:projectId`，含載入／空清單／失敗重試；卡片與欄位拖曳都會存檔（`moveCard`、`moveColumn`），並透過 project room 即時同步（Board 規格 §7、§8）。卡片移動和類別契約見 [Board 規格](../features/board.md) §5。

Project 成員清單補充：`GET /project/:projectId/members` 無 membership 或 Project 已封存時拋一般 NotFoundException，經 Filter 回 404 / RequestError (4000)，目前不是 ResourceNotFound (3001)；Service 尚未拒絕 Workspace 已封存的情況。

## Board 欄位管理與封存還原（規劃）

2026-12-13 定案，F-3 已完成 `PATCH /board/updateColumn` 的權限檢查與交易寫入。F-4 在欄位內容實際變更且交易提交後廣播 `board:columnUpdated`。G-1 已完成封存欄位的契約、DTO 與交易。G-3 已接上 `PATCH /board/archiveColumn` 與交易提交後的廣播。H-1 已完成兩條封存清單 GET 路由。H-2 已完成兩項還原交易。H-3 已接上兩條還原 PATCH 路由與提交後的 Socket 廣播。G 與 H 一起上線。下表列出完成後的契約。詳見 [Board §10](../features/board.md#10-欄位管理與封存還原)。每次查詢與寫入都要驗證 Session、有效的 Project／Workspace 和目前的 OWNER／EDITOR 權限。VIEWER 不可讀取封存清單。兩條固定 GET 路徑要在 `GET /board/:projectId` 之前註冊，避免被當作專案 ID。

| 階段 | Method / path | Body 或 query | 成功時的資料 |
| --- | --- | --- | --- |
| F | PATCH `/board/updateColumn` | `{ columnId, title, colorKey, expectedVersion }` | `UpdateColumnResult` 回傳 `{ column: { id, title, colorKey, version }, boardRevision }`，前端保留位置與卡片 |
| G | PATCH `/board/archiveColumn` | `{ columnId, expectedVersion, expectedActiveCardIds: string[] }` | `ArchiveColumnResult` 回傳 `{ columnId, changed, boardRevision }`，重試已封存欄位時 `changed: false` |
| H | PATCH `/board/restoreColumn` | `{ columnId, expectedVersion }` | `RestoreColumnResult`，實際還原時帶完整 `column` 與可見卡片、`changed: true`、`boardRevision` |
| H | PATCH `/board/restoreCard` | `{ cardId, expectedVersion }` | `RestoreCardResult`，實際還原時帶完整 `card`、`changed: true`、`boardRevision` |
| H | GET `/board/archivedColumns` | `{ projectId, keyword?, cursor? }` | `{ items, nextCursor }`，僅已封存的欄位 |
| H | GET `/board/archivedCards` | `{ projectId, keyword?, cursor? }` | 同上，僅單獨封存的卡片，含原欄已封存者 |

### 寫入與衝突

- F-1 已讓看板 GET、新增欄位的 201 回應與 `board:columnCreated` 共用含 `version` 的 `BoardColumnSnapshot`。編輯沿用新增的名稱和色票驗證，名稱可重複。還原使用清單項目的版本。
- 編輯時帶入開啟表單當下的 `expectedVersion`。取得專案鎖後重驗權限和欄位歸屬。無編輯權限、欄位不存在或已封存回 404 / `ResourceNotFound`。版本不符即使內容相同也回 409 / `ColumnVersionConflict` (7005)。版本相符且名稱、色票都沒有變更時回 200，保留目前的 `version` 與 `boardRevision`。
- 封存欄位時傳入開啟確認框當下的未封存卡片 ID 集合，空欄送 `[]`。缺少陣列、ID 非 UUID v4 或忽略大小寫後重複均回 400。無權限或欄位不存在回 404。
- 封存交易先比對欄位版本，不符回 409 / `ColumnVersionConflict` (7005)。再比對卡片 ID 集合，忽略順序。若確認時有 A、B，送出時變成 A、C，回 409 / `ColumnCardsConflict` (7006)。兩種衝突都要重載並請使用者再次確認。
- 封存或還原先檢查權限，再判斷是否已達目標狀態，仍需變更時才比對版本與確認集合。重複操作回 HTTP 200，`data` 帶 `changed: false`、目標 `columnId` 或 `cardId` 和目前 `boardRevision`。不寫入、不廣播。前端提示已完成並同步最新資料，不能只把本地 revision 調高。
- 實際封存或還原回 HTTP 200 與 `changed: true`。階段 I 已將 `PATCH /board/archiveCard` 納入相同規則，卡片封存與還原在取得專案鎖後都會重驗權限和歸屬。
- 還原時若目標仍封存且版本已過期，欄位回 409 / `ColumnVersionConflict` (7005)，卡片回 409 / `CardVersionConflict` (7001)。單卡版本相符但原欄仍封存時回 409 / `CardRestoreColumnArchived` (7007)，提示先還原欄位。整欄還原只帶回未單獨封存的卡片。
- 每次實際異動只增加一次 `boardRevision`，以字串回傳。詳見[交易規則](database-schema.md#111-欄位管理與封存還原規劃)與[事件對照](../architecture/socketio-auth.md#41-欄位管理與封存還原規劃)。

### 封存清單

- 伺服器將 `keyword` 去除前後空白後，對欄位名稱或卡片標題做不分大小寫的部分比對。空字串不篩選，最長 200 字元，`%`、`_` 和反斜線按字面搜尋。依 `archivedAt DESC, id DESC` 排序，每頁 20 筆。首次省略 `cursor`，`nextCursor` 為字串，末頁回 `null`。切換分頁或關鍵字後從第一頁查起。
- 前端原樣傳回 `nextCursor`，格式錯誤回 400。游標保存上一頁末筆的 UTC 時間（毫秒精度）與 UUID v4。下一頁取時間更早、或時間相同且 ID 更小的資料。即使末筆已被還原，仍可用游標值接續查詢，無須找到該筆資料。
- 兩種清單每列均含 `id`、`version`、`title` 與 `archivedAt`。欄位另含 `colorKey` 與 `activeCardCount`（還原整欄會出現的卡片數）。單獨封存的卡片另含 `column: { id, title, colorKey, archived }`。若 `column.archived` 為真，需先還原原欄位。

## Swagger 與待辦

Swagger 位於 `/api/docs`（僅於 `NODE_ENV=development` 啟用）。既有 Auth／User／Workspace／Invitation／Notification／Project 多數端點已有基本 metadata；Auth 驗證 handler、Project members／notification detail／pin 與 Board handlers 仍缺完整 endpoint-specific metadata。驗證／重寄的完整錯誤 data schema、signup 的 201 / 2007 分支也尚未完整列在 Swagger 中。

Auth 手寫 error schema 已改為 object，但 additionalProperties 仍描述成字串陣列，實際應是 `{ value, messages }` 的 FieldError。可重用 typed response decorators 尚未完成，因此目前以本文件、contracts 和執行程式共同核對 API，不把 Swagger 視為完整唯一真相。

尚未實作的功能包括：Google OAuth、忘記／重設密碼、修改帳號 Email、寄信狀態查詢、通知 query DTO、邀請取消、Workspace／Project 成員角色調整與移除、Project detail／編輯／封存。分批優先順序與 SVG 設計邊界見[進度與已知缺口](../progress.md)。
