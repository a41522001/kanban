# Kanban Avatar 功能規格與實作計畫

日期：2026-09-29。最後修訂：2026-12-08（正式 media bucket 公開讀取權限見 §0.4.4，Nginx 頭像上傳限制見 §4.3）。狀態：**實作中**（步驟 0–10 已完成；步驟 11 依 §0.4 進行）。

## 0. 2026-10-19 修訂與實作步驟

本節優先於下方各節；與本節衝突的內容以本節為準，並已在原處標註。

### 0.1 已確認的決定

| 項目 | 決定 | 理由 |
| --- | --- | --- |
| 範圍 | 上傳時**同步**產生 md（128px）並回傳；**背景 Worker** 產生 sm（64px）與 lg（256px），含 BullMQ 重試與條件式寫回 | 使用者上傳後畫面立即有圖；保留 Worker 作為練習 |
| 維護排程 | **不做**補入列排程與孤兒清理排程（§6 延後） | 屬於維運，與 Worker 核心觀念關係不大；主流程完成後再評估 |
| 舊檔處理 | 上傳新頭像時，在 DB upsert **成功之後**刪除舊的 `avatars/<舊 uploadId>/`；失敗只記 log | 先刪舊檔再寫 DB 失敗，會同時失去新舊頭像 |
| 網址 | 每次上傳產生新的隨機 `uploadId`，路徑 `avatars/<uploadId>/<sm\|md\|lg>.webp` | 網址每次不同，可長期 immutable 快取；Worker 以 uploadId 判斷 job 是否為最新上傳 |
| **userId 不外露** | 對外的網址與 API 回應**不可出現 userId** 或可推算出 userId 的值 | uploadId 由 `randomUUID()` 產生，與 userId 無關；userId 只出現在 Redis 內部的 job 資料 |
| 儲存位置 | **開發用本機磁碟**（`LocalStorageService`），**正式環境用 GCP Cloud Storage**（`GcsStorageService`），以環境變數切換；`AvatarService` 與 Worker 只依賴 `StorageService` 介面 | 本機開發不需網路與憑證；正式環境 backend 與 worker 是兩個容器，必須共用雲端儲存。專案的雲端服務一律使用 GCP，VM 以附帶的服務帳號存取 GCS，不需金鑰檔。2026-11-03：本機開發改為可切換到 dev bucket，以 dev 專用服務帳號的帳密寫在 `.env`，正式環境禁止設定，見 §0.4 |
| Bucket | 兩個：`media`（公開讀取，sm／md／lg）與 `temp`（私有，原圖）；`temp` 設定生命週期規則，**超過 1 天自動刪除** | GCS 建議以整個 bucket 統一設定權限，無法同一 bucket 部分公開；原圖不可公開。生命週期規則在正式環境取代 temp 的孤兒清理排程，`queue.add` 失敗、Worker 最終失敗或中途當機留下的原圖都會自動清除 |
| CDN | **Cloudflare 免費方案**；正式圖片網址為 `https://media.<網域>/avatars/<uploadId>/md.webp`（網域已於 Cloudflare 購買） | Cloud CDN 需搭配外部負載平衡器，有每月固定費用；Cloudflare 免費且已用於 DNS。網址綁定自有網域，之後更換 CDN 或儲存服務只需改 DNS，DB 不需 migration |
| DB 存完整網址 | 開發：`http://localhost:4001/media/avatars/...`；正式：`https://media.<網域>/avatars/...`。`AVATAR_PUBLIC_BASE_URL` 維持 `z.url()` 驗證 | 兩個環境都不會遇到換網域問題，取代原先「存相對路徑」的決定 |
| Cloudflare 連到 GCS | **2026-11-03 已決定：Cloudflare Worker 代理**（原為「待實作時確認」）；Worker 細節仍為 Decision pending，見 §0.4.5 | CNAME 做法要求 bucket 名稱等於網域，且到 GCS 只支援 HTTP，與規劃的 Full (strict) 衝突 |
| 三層檢查 | 前端（體驗）→ Multer declared MIME 與 5 MiB → Sharp 實際解碼 | 前兩層可被繞過，只有 Sharp 可信；`validate` 只讀檔頭，損壞檔到 `render` 才失敗，也要回 400 |
| 上傳次數限制 | 每人每分鐘 5 次，Redis `INCR` + 首次 `EXPIRE 60`，做成 Guard，排在 SessionGuard 之後、Multer 之前 | 超過限制時不讀取檔案內容 |
| 設定 | 目前只有 `AVATAR_STORAGE_ROOT`、`AVATAR_TEMP_ROOT`、`AVATAR_PUBLIC_BASE_URL` 是環境變數；其餘為 `backend/src/modules/avatar/avatar.constants.ts` 與 `packages/contracts/avatar.ts` 的常數。步驟 11 新增的變數見 §0.4.2 | 取代 §8 |
| 路由名稱 | 由 `/user/me/avatar` 改為 `/user/avatar` | 專案不提供以 userId 指定使用者的路由，`me` 沒有需要區分的對象；與既有 `/user/userInfo` 風格一致 |
| 路由前綴 | API 為 `/v1/api/user/avatar`；開發環境的 `/media` 由 static middleware 提供，不屬於 controller 路由；正式環境不提供 `/media` | 取代 §4.1「沒有前綴」 |

### 0.2 實作步驟

每一步只加入一個新概念，完成後以 Bruno（2026-10-21 起移入 repo：`bruno/User`）或瀏覽器驗證。後端程式由使用者撰寫，前端與測試可由 AI 撰寫。

| 步驟 | 內容 | 驗證 | 狀態 |
| --- | --- | --- | --- |
| 0 | schema、migration `20260930153339_add_avatar_model`、移除 `users.avatar_url` | `prisma migrate status` | ✅ |
| 1 | `LocalStorageService`、`ImageProcessingService` 與測試 | storage 21、image 19 個測試通過（2026-10-19 Windows 重跑） | ✅ |
| 1.5 | 讀懂 `ImageProcessingService`（AI 撰寫，使用者尚未逐行理解） | 能說明 validate 與 render 各自做什麼 | ✅ 2026-10-19 |
| 2 | **最小上傳**：Multer 接收 → validate → render md → 寫入 media → upsert Avatar → 回傳 `AvatarImageSet`。不含次數限制、錯誤分類、背景處理 | Bruno 上傳成功，`backend/storage/media/avatars/<uploadId>/md.webp` 存在 | ✅ 2026-10-19：上傳回 200、產生 128×128 WebP、avatars 寫入 PENDING；缺檔回 400／1000。無效圖片目前回 500，於步驟 6 處理 |
| 3 | **開發環境專用**的 `/media` static serving（只放行 `.webp`、`nosniff`、immutable cache）；正式環境不掛載 | 瀏覽器開啟回傳網址看到圖片；Bruno `GetAvatarImage` 通過 | ✅ 2026-10-19：`main.ts` 於 `NODE_ENV=development` 時掛載；200 且帶 `Content-Type: image/webp`、`nosniff`、`Cache-Control: public, max-age=31536000, immutable`；資料夾、不存在檔案與 `../` 路徑皆回 404 |
| 4 | `PublicUser.avatar`，`userInfo` 回傳頭像 | 重新取得 userInfo 帶回 avatar | ✅ 2026-10-19：`UserRepository.getById` include avatar，`getUserInfo` 只投影三個 URL，無頭像回 null；UserService 5 個測試涵蓋無頭像、PENDING、COMPLETED、不外露 userId |
| 5 | 前端：共用 `Avatar.vue`、`AvatarSettingsDialog`、`vue-advanced-cropper`（AI 撰寫）。流程：先畫 `design/` SVG → 使用者確認 → Figma Plugin 產生原生設計稿 → 前端依 Figma 實作 | 網頁上可裁切、上傳並顯示 | ✅ 2026-10-20：SVG 已確認；Figma v15 已由使用者執行並確認。前端完成 `shared/Avatar`（32/40/64/128、@error fallback）、`account/AvatarSettingsDialog`（Idle／Crop／Error／RateLimited 倒數／Uploading／Removing）、`services/avatar.ts`（30 秒 timeout）、`userStore.setAvatar`、UserMenu「更換頭像」。Vitest 35 個新／更新測試通過，vue-tsc、ESLint、oxlint、vite build 通過。使用者已在瀏覽器實測上傳與顯示；移除頭像需等步驟 7 的 DELETE 完成，目前會顯示失敗文案 |
| 6 | 錯誤處理：缺檔 400、MIME 415、過大 413、無法解碼 400、寫檔失敗 503 | Bruno 傳錯誤檔案看到對應狀態碼 | ✅ 2026-10-20：6-1 完成，`InvalidAvatarImageException extends AppException`（`common/exceptions/avatar.exception.ts`）由全域 Filter 直接回 400／6001，假圖片實測通過。6-2 完成，Multer `fileFilter` 以 `AVATAR_ALLOWED_MIME_TYPES` 檢查 declared MIME，不符丟 `UnsupportedAvatarTypeException`（NestJS 對 `HttpException` 原樣拋出），Bruno 上傳 `text/plain` 回 415／6003，正常 PNG 仍回 200。6-3 完成，後端不改：Bruno 上傳 6 MiB 檔案回 413／4000（RequestError），規格由 6002 修訂為 4000，見 §4 錯誤表。6-4 完成，`write` 或 `upsertCurrent` 失敗時記 log（含 `err`、`uploadId`）並丟 `AvatarStorageUnavailableException`（503／6005）；upsert 失敗會刪除剛寫入的資料夾，刪除失敗只記 log，不蓋掉 503。無法用 Bruno 自然重現，改由 `avatar.service.spec.ts` 4 個單元測試驗證 |
| 7 | `DELETE /user/avatar`，以及換頭像時刪除舊資料夾 | 磁碟只留最新一份 | ✅ 2026-10-21：7-1 完成，`remove` 先 `findByUserId`，沒有頭像直接回 200；有則 `deleteMany` 後刪除 `avatars/<uploadId>/`，`count` 為 0（已被其他請求刪除）時不刪檔，刪檔失敗只記 log。Bruno 上傳→刪除→資料夾消失→`userInfo.avatar` 為 null→再刪仍 200 全部通過；單元測試 4 個。7-2 完成，`upload` 在 upsert 前以 `findByUserId` 取得舊 `uploadId`（與 upsert 同一個 try，失敗回 503 並刪新資料夾），upsert 成功後才刪舊資料夾，失敗只記 log 仍回 200；Bruno 連續上傳兩次後只剩一個資料夾，單元測試 5 個 |
| 8 | 上傳次數限制 Guard | 第 6 次回 429 與 `retryAfterSeconds` | ✅ 2026-10-21：`AvatarRateLimitGuard` 以 `INCR` + `EXPIRE <window> NX`（每次都呼叫，補上可能遺失的過期時間，取代原本「count 為 1 才 EXPIRE」），超過 `AVATAR_UPLOAD_LIMIT` 丟 429／6004，`data.retryAfterSeconds = max(0, TTL)`；以 `@UseGuards` 掛在 upload，排在 class 層的 SessionGuard 之後、Multer 之前。Bruno 第 6 次回 429；單元測試 5 個 |
| 9 | 背景 Worker 產生 sm／lg（含 Redis 連線調整 §9）。拆成 9-1 Redis 連線調整、9-2 API 寫原圖並入列、9-3 Worker 處理 job、9-4 失敗處理，規格見 §0.3 | 上傳後數秒內 `smallUrl`／`largeUrl` 被補上 | ✅ 2026-10-23 完成。2026-10-21：§0.3 規格已由使用者逐項確認（grill Q1–Q14）。9-1 完成：`RedisService.onApplicationShutdown` 關閉 `mqRedisClient`，移除 `destroyBullMqConnection()`；暫時關閉 `devAutoVerifyEmail` 註冊新帳號，worker 收到 job 並寄信成功、API 收到 `completed`；以腳本直接呼叫 `app.close()` 確認順序為 `WorkerService.onModuleDestroy` → `RedisService.onModuleDestroy` → `RedisService.onApplicationShutdown`，無錯誤、exit code 0。9-2a 完成：上傳時原圖以 Sharp 判斷的真實格式（`image/<format>`）寫入 temp `avatars/<uploadId>/original`（無副檔名，不經 `/media` 公開），md 與原圖依序寫入，任一失敗回 503 並清除兩邊資料夾；新增 `deleteUploadDirs(uploadId, reason)` 同時刪除 media 與 temp（各自 try，失敗只記 log），用於寫檔失敗、upsert 失敗、刪舊頭像與 `remove()`。Bruno 驗證 temp 原圖存在、換頭像只留新資料夾、刪除後兩邊清空、`/media/.../original` 回 404；單元測試 42 個通過。9-2b 完成：`QueueService` 新增 `avatar` queue 與 `addAvatarQueue`（job name `generate-avatar-variants`、jobId `avatar-variants-<uploadId>`、attempts 3、exponential 2000、removeOnComplete 1 天、removeOnFail 7 天，不建立 QueueEvents）；`AvatarModule` import `QueueModule`，upsert 成功後入列，失敗只記 log 仍回 200。關閉 worker 上傳後，Redis `bull:avatar:wait` 有該 job，`data` 只有 `userId`、`uploadId`，`opts` 與規格一致；單元測試 45 個通過。9-3a 完成：新增獨立的 `worker/avatarWorker.service.ts`（`concurrency: AVATAR_WORKER_CONCURRENCY`），`WorkerModule` 只加入 `PrismaModule` 與 `AvatarRepository`，不 import 整個 `AvatarModule`（避免把 `QueueModule`、`SessionModule` 帶進 worker）；處理函式先做 Q7 檢查，`uploadId` 不符即略過。實測排隊中的 job 與新上傳都印出「開始產生 sm／lg」。9-3b 完成：`WorkerModule` 加入 `StorageModule`、`ImageProcessingService`；Worker 讀 temp 原圖（`null` 暫時丟 `Error`，9-4 改為 `UnrecoverableError`），以 `render` 產生 sm／lg 並寫入 media，實測資料夾有 md／sm／lg 三個檔案。9-3c 進行中：`AvatarRepository.completeVariants` 以 `updateMany where { userId, uploadId, variantStatus: PENDING }` 寫回 sm／lg 並設為 `COMPLETED`，回傳筆數；Worker 寫檔後呼叫。實測上傳回應 sm／lg 為 null，數秒後 `userInfo` 三個尺寸皆有值。9-3c 完成：寫回後一律刪除 temp `avatars/<uploadId>/`，`count === 0` 時另外刪除 media 的同名資料夾（Q11、Q12），兩者各自 try/catch 只記 log，避免清理失敗觸發 BullMQ 重試整個 job。實測上傳後 temp 資料夾消失、media 保留 md／sm／lg。9-4 完成：原圖不存在與解碼失敗丟 `UnrecoverableError`（解碼失敗先記 Sharp 原始錯誤），寫檔與 DB 錯誤維持一般錯誤交給重試；監聽 Worker `failed` 事件（每次失敗都會觸發），只在 `UnrecoverableError` 或 `attemptsMade >= attempts` 時以 `markVariantsFailed`（`updateMany where PENDING`）標記 `FAILED` 並刪除 temp 原圖。實測：關閉 worker 上傳、手動刪除 temp 原圖後開啟 worker，只失敗一次、DB 為 `FAILED`。`avatarWorker.service.spec.ts` 14 個單元測試 |
| 10 | 成員、候選人、通知 read model 加回頭像。拆成 10-1 專案成員、10-2 成員候選人、10-3 Workspace 成員與通知 actor | 成員清單顯示頭像 | ✅ 2026-10-24：使用者已在瀏覽器確認三個畫面。10-1 完成，`ProjectMemberDto.avatarUrl = smallUrl ?? mediumUrl`（無頭像為 null），repository 以 `user.avatar.select { smallUrl, mediumUrl }` 查詢；前端 `ProjectMembers` 改用共用 `Avatar`（32px、aria-hidden，名稱已在旁顯示）。後端 project 36 個測試、前端新增 `ProjectMembers.spec.ts` 2 個測試通過。10-2 完成：`MemberCandidate.avatarUrl` 由原生 SQL `LEFT JOIN avatars` 與 `COALESCE(a.small_url, a.medium_url)` 取得（PostgreSQL 無 SQL Server 的 `ISNULL(a, b)`）；已在開發 DB 實跑確認無頭像者未被過濾、sm 缺少時退回 md。前端 `ProjectAddMemberDialog` 改用共用 `Avatar`（40px、aria-hidden），新增 1 個元件測試。10-3 完成：`WorkspaceMemberDto.avatarUrl`（寫法同 10-1），Workspace 側邊欄成員圓圈改用共用 `Avatar`（32px，旁邊沒有名稱，保留 alt／aria-label 與 title）；workspaces 21 個後端測試通過。通知 actor 目前沒有任何畫面顯示頭像，`actorUserDisplayName` 只用於邀請人名稱，**不加頭像欄位**，等有畫面需要時再加 |
| 11 | **Cloud Storage**：拆成 11-1 `GcsStorageService`、11-2 `StorageModule` 切換與 `env.ts` 驗證、11-3 dev bucket 實測、11-4 正式 bucket 與 Cloudflare Worker，規格見 §0.4 | 見 §0.4.6 | 🔄 2026-11-03：規格已由使用者以 grill 逐項確認（Q1–Q28）；2026-11-17 11-1 完成；2026-11-22 11-2 完成；2026-11-26 11-3 完成，11-4 等網域與 HTTPS |
| 12 | 部署：`.env.prod` 加入儲存與 bucket 設定（[VM Runbook §10.1](../operations/vm-setup-runbook.md)）；backend 與 worker 都使用 GCS，**不需共用 volume**，Nginx 不需 `/media`。重建 VM 時一併設定服務帳號 `kanban-app`、scope `cloud-platform` 與靜態 IP（§0.4.4） | 部署到 VM 後可上傳、顯示，Worker 補上 sm／lg | ⬜ |

> **2026-10-24 部署決定**：步驟 0–10 已在本機完成，步驟 11–12 延後。頭像相關 commit **留在 `feature/windows`，不 merge 到 `main`**，等步驟 11 完成後一起上線。原因：merge 到 `main` 會觸發 CI/CD 部署，而正式環境不掛載 `/media`（只在 `NODE_ENV=development`）、檔案存在容器內且 backend 與 worker 容器互相看不到，上傳會成功但圖片全部 404，sm／lg 也會被標為 FAILED。

步驟 2–5 完成即為可用的頭像功能；之後每一步都在此基礎上擴充。步驟 3–10 皆在本機開發環境以 `LocalStorageService` 進行，步驟 11 才接上 Cloud Storage。

既有骨架 `avatar.controller.ts`、`avatar.service.ts`、`avatar.repository.ts`、`avatarRateLimit.guard.ts` 含有多個後續步驟的 TODO，由使用者在步驟 2 起依當下需要重寫，可參考但不必照用。`TEMP_STORAGE` 到步驟 9 才使用。

### 0.3 步驟 9 的 Worker 規格（2026-10-21 已確認）

2026-10-19 提出的提案，已於 2026-10-21 由使用者以 grill 逐項確認（Q1–Q14）。§5 與本節不一致時，以本節為準。

**架構**

- （Q1）新增 `avatar` queue，放在既有 worker process（`worker/main.ts`），寫成獨立的 `AvatarWorkerService`，不併入 Email 的 `WorkerService`。理想上應拆成獨立 process，避免 Sharp 吃 CPU 拖慢寄信；目前選擇同一個 process 以簡化部署，日後拆分時只需新增 entry 與 module。
- （Q6）BullMQ 共用的 `mqRedisClient` 由建立它的 `RedisService` 在 `onModuleDestroy` 關閉，並防止重複關閉；Queue／Worker／QueueEvents 只 `close()` 自己。必須在新增 avatar queue 之前完成（9-1）。
- （Q13）`concurrency` 為常數 `AVATAR_WORKER_CONCURRENCY = 2`（`avatar.constants.ts`），不做成環境變數。

**入列（API）**

- （Q2）Job 資料只放 `{ userId, uploadId }`，不放圖片內容、路徑或網址；Worker 以 `uploadId` 自行組出 storage key。
- （Q3）上傳流程：validate → render md → 寫入 media md 與 temp 原圖（`avatars/<uploadId>/original`）→ 查舊頭像＋upsert → 入列 → 刪舊資料夾。原圖寫入失敗與 md 寫入失敗相同，回 503 並刪除已寫入的檔案。
- （Q4）`queue.add` 失敗只記 log，API 仍回 200；該頭像停在 PENDING、只有 md（不做補入列排程的代價），重新上傳即恢復。
- （Q5）jobId 為 `avatar-variants-<uploadId>`。去重來自 `uploadId`；前綴只為了可讀性，以及日後同一 queue 新增其他 job 時不衝突。`variantAttempts` 欄位保留但不使用。Email queue 維持自動流水號 jobId（重寄必須能再次入列，不可用固定 jobId）。
- （Q14）job options：`attempts: 3`、`backoff: { type: 'exponential', delay: 2000 }`、`removeOnComplete: { age: 86400 }`、`removeOnFail: { age: 604800 }`。

**處理（Worker）**

- （Q7）開始處理前查 `Avatar where userId`；row 不存在或 `uploadId` 不符（已刪除或被取代），直接結束，不產生 sm／lg。
- （Q8）暫時性錯誤（DB、寫檔）交給 BullMQ 重試 3 次（2／4／8 秒）；原圖遺失或解碼失敗丟 `UnrecoverableError`，不重試。
- （Q10）最終失敗（重試用盡或 `UnrecoverableError`）時，以 `updateMany where { userId, uploadId, variantStatus: PENDING }` 標記 `FAILED`；前端不處理，繼續使用 md。
- （Q11）條件式寫回結果為 0 筆時，Worker **重新查詢 Avatar**，只有 row 不存在或 `uploadId` 已不同（處理途中被取代或刪除）才刪除自己的 media `avatars/<uploadId>/`，避免寫入 sm／lg 時重新建立的資料夾成為孤兒；`uploadId` 相同代表同一個 job 重跑時已經 COMPLETED，**不可刪**（2026-10-25 修正：原本 0 筆一律刪除，重跑時會刪掉使用中的頭像）。重新查詢失敗時不刪、只記 log。
- （Q12）temp 原圖的刪除，失敗皆只記 log：
  - Worker：處理成功、最終失敗、被取代或被刪除時，刪除自己的 temp `avatars/<uploadId>/`。
  - API：上傳新頭像（7-2）與刪除頭像（7-1）時，連同 media 一併刪除舊的 temp 資料夾。
  - 正式環境的 temp bucket 有 1 天生命週期規則作為保險；開發環境漏刪的檔案會留在本機。

**前端**

- （Q9）不輪詢 sm／lg；下次取得 `userInfo` 時自然拿到。顯示時使用 `smallUrl ?? mediumUrl`。

> **2026-09-30 過渡狀態**：`avatars` schema 與 migration `20260930153339_add_avatar_model` 已建立，`users.avatar_url` 已移除。在上傳功能完成前，所有公開 contract（`PublicUser`、Workspace／Project 成員、候選人）與通知 read model 都**暫時不含頭像欄位**，後端測試也已移除相關斷言。前端 `ProjectMembers`、`ProjectAddMemberDialog` 只顯示首字佔位，並以 `TODO(avatar)` 標記。§4.2 的欄位會在實作階段連同後端測試一起加回。

本版取代 2026-09-28 的提案。舊版以 outbox dispatcher、AvatarAttempt fencing、StorageCleanupTask、reconciler 追求完整可靠性，複雜度超出需求；本版依使用者決策改為「同步產生主要尺寸＋背景補其他尺寸」，可靠性採「B 加強」等級。文中程式區塊都是未來實作的契約草案。

### 0.4 步驟 11 Cloud Storage 規格（2026-11-03 已確認）

由使用者以 grill 逐項確認（Q1–Q28）。§0.1、§7、§8 與本節不一致時，以本節為準。GCS 與 Cloudflare 的行為於 2026-11-01 依官方文件與 `@google-cloud/storage` 8.4.0（2026-10-09 發布，需要 Node ≥ 22；backend Dockerfile 為 `node:24-alpine`）原始碼查證。

#### 0.4.1 子步驟與分工

| 步驟 | 內容 | 驗證 | 狀態 |
| --- | --- | --- | --- |
| 11-1 | `GcsStorageService` 實作 `StorageService`（§0.4.3） | `gcsStorage.service.spec.ts` 通過 | ✅ 2026-11-17：使用者完成 `write`（`resumable: false`、`cacheControl` 為 null 時不帶 metadata、不加 `ifGenerationMatch`）、`read`（`ApiError` 404 回 null）、`deleteDir`（`getFiles` + `delete({ ignoreNotFound: true })`）、`getPublicUrl` 與 key／prefix 驗證；`@google-cloud/storage` 8.4.0。`gcsStorage.service.spec.ts` 26 個測試（假 `Bucket`，不連 GCS）通過，`tsc`、ESLint 通過 |
| 11-2 | `StorageModule` 依 `AVATAR_STORAGE_DRIVER` 建立 local／gcs；`env.ts` 驗證（§0.4.2）；`.env.example` 加入註解範例 | driver 為 `local` 時既有測試與 Bruno 結果不變；§0.4.6 第 7 項的錯誤設定皆啟動失敗 | ✅ 2026-11-22：`env.ts` 新增 5 個變數與 `superRefine` 4 條規則（規則 2 以 `else if` 避免兩個 bucket 都缺時誤報「不可相同」）；`avatar` namespace 加 `storageDriver`／`mediaBucket`／`tempBucket`，新增 `gcs` namespace；`StorageModule` 以 `GCS_CLIENT` provider 讓兩個 bucket 共用一個 `Storage`。測試：`env.spec.ts` 22 個（逐條暫時移除規則與 `\n` transform 皆有測試失敗）、`storage.module.spec.ts` 8 個。local 模式以 Playwright 實際上傳驗證：sm／md／lg 產生、舊資料夾與 temp 原圖刪除、`/media` header 正確。`.env.example` 加入 driver 與註解範例（提醒空值會驗證失敗），`.env.prod.example` 改為 gcs 與正式 bucket 名稱 |
| 11-3 | Console 建立 dev bucket 與 dev 服務帳號（§0.4.4），本機以 `gcs` 實測 | §0.4.6 第 1–6 項 | ✅ 2026-11-26：組織政策 `iam.disableServiceAccountKeyCreation` 禁止建立服務帳號金鑰，本機改以 gcloud ADC 模擬 `kanban-dev`（Q20 修訂，見 §0.4.4）。以 Bruno 測試帳號呼叫 API、並以同一個 ADC 身分列出 bucket 驗證：上傳後 dev media 有 sm／md／lg（`image/webp`、`Cache-Control: public, max-age=31536000, immutable`），temp 原圖在 worker 完成後刪除，匿名讀取 temp 回 403、匿名讀取 media 回 200；換頭像後舊 uploadId 三個網址回 404、兩個 bucket 只剩新資料夾；刪除後兩個 bucket 皆清空；缺檔 400／1000、`text/plain` 415／6003、假圖片 400／6001、6 MiB 413／4000，同一分鐘第 6 次 429／6004（`retryAfterSeconds=60`），失敗的上傳不在 bucket 留下檔案；瀏覽器頁面頭像皆由 `storage.googleapis.com` 載入。第一次上傳的 sm／lg 約 10 秒才寫回（含首次換取模擬 token），之後約數秒 |
| 11-4 | 正式環境 bucket 與服務帳號、Cloudflare Worker（§0.4.5） | `https://media.<網域>/...` 可讀取，同一張圖第二次請求 `cf-cache-status: HIT`；匿名列出正式 media 物件回 `403`，temp 原圖不可公開讀取 | 🔄 2026-11-27：GCP 端完成（Console 建立）——`flowboard-prod-avatar-media`（asia-east1、統一存取、未強制公開存取防護、虛刪除 7 天）、`flowboard-prod-avatar-temp`（asia-east1、統一存取、強制公開存取防護、虛刪除停用、生命週期刪除 1 天）、服務帳號 `kanban-app`（無專案層級角色，僅在兩個 prod bucket 授予物件使用者）；匿名請求 media 不存在物件回 404 `NoSuchKey`、temp 回 403 `AccessDenied`。2026-12-08：正式 media 的 `allUsers` 改授 `roles/storage.legacyObjectReader`，匿名列表實測回 `403`（§0.4.4）。待辦：Cloudflare Worker（Decision pending，Q26）等網域與 HTTPS |

分工（Q28）：`GcsStorageService`、`StorageModule`、`env.ts`、`.env.example` 與 Console 設定由使用者完成；單元測試（`gcsStorage.service.spec.ts`、`env.ts` 驗證規則）與文件由 AI 撰寫。

#### 0.4.2 環境變數

程式內以 config namespace 讀取：`AVATAR_*` 對應 `avatar.*`、`GCS_*` 對應 `gcs.*`（例如 `avatar.storageDriver`、`gcs.privateKey`），對照表見 [Config Namespace](../architecture/config.md) §2。

| 變數 | 規則 |
| --- | --- |
| `AVATAR_STORAGE_DRIVER` | `local`／`gcs`，預設 `local`。以獨立變數切換，不由 `NODE_ENV` 推斷，開發環境才能切到 GCS（Q1）。E2E 與 CI 不設定 |
| `AVATAR_MEDIA_BUCKET`、`AVATAR_TEMP_BUCKET` | driver 為 `gcs` 時必填，兩者不可相同（Q3） |
| `AVATAR_PUBLIC_BASE_URL` | 沿用。dev（gcs）：`https://storage.googleapis.com/flowboard-dev-avatar-media`（Q19）；正式：`https://media.<網域>` |
| `AVATAR_STORAGE_ROOT`、`AVATAR_TEMP_ROOT` | 只在 `local` 使用，維持現有預設 |
| `GCS_CLIENT_EMAIL`、`GCS_PRIVATE_KEY` | **只供本機開發**，值取自 dev 服務帳號 JSON 金鑰的 `client_email`、`private_key`（Q20）。2026-11-26：目前專案無法建立金鑰，本機改用 gcloud ADC 模擬，這兩個變數不設定（§0.4.4）。不加 `AVATAR_` 前綴，之後其他功能使用 GCS 時共用（Q21）。`GCS_PRIVATE_KEY` 以 `.transform((v) => v.replace(/\\n/g, '\n'))` 把 `\n` 字串轉成換行，不依賴 dotenv 或 Docker `env_file` 的引號處理（Q23） |

`env.ts` 以 `superRefine` 檢查，違反任一條即啟動失敗：

- `NODE_ENV=production` 且 driver 為 `local`（Q2）：避免「上傳成功、圖片全部 404」。
- driver 為 `gcs` 且缺少 bucket 名稱，或兩個名稱相同（Q3）。
- `GCS_CLIENT_EMAIL`、`GCS_PRIVATE_KEY` 只設定其中一個（Q22）。
- `NODE_ENV=production` 且設定了 `GCS_*`（Q22）：正式環境只使用 VM 服務帳號，避免永久有效的金鑰被放上正式機。

#### 0.4.3 `GcsStorageService`

- 位置 `backend/src/infrastructure/storage/gcsStorage.service.ts`。與 `LocalStorageService` 相同不使用 `@Injectable()`，由 `StorageModule` factory 建立 media、temp 兩個實例。
- constructor：`(bucket: Bucket, options: { publicBaseUrl: string | null; cacheControl: string | null })`（Q4、Q5）。收 `Bucket` 物件，單元測試直接傳入假物件，不需 `jest.mock` 套件。
- `new Storage()` 在 factory 建立一次，兩個 bucket 共用。有 `GCS_*` 時傳入 `credentials: { client_email, private_key }`；沒有時使用預設身分（正式環境為 VM 服務帳號）。
- `cacheControl`：media 傳 `public, max-age=31536000, immutable`，temp 傳 `null`。明確傳入，不由 `publicBaseUrl` 推斷，`StorageModule` 中即可看出每個實例的快取設定（Q5）。
- Key 驗證（Q6），違反時丟 `Error`；與 Local 的 `resolveKey` 邏輯不同，各自實作：
  - `write`／`read`／`getPublicUrl` 的 key：不可為空、不可以 `/` 開頭或結尾、不可含 `..` 段。
  - `deleteDir` 的 prefix：必須以 `/` 結尾且不可只有 `/`（現有呼叫端皆傳 `avatars/<uploadId>/`）。空前綴等於整個 bucket，必須擋下。
- `write`（Q8）：`file.save(body, { contentType, resumable: false, metadata: { cacheControl } })`（`cacheControl` 為 `null` 時不帶）。GCS 物件上傳本身即原子，不需 `.part`。不加 `ifGenerationMatch`：client 因此不自動重試上傳，API 失敗回 503、Worker 由 BullMQ 重試；同一 key 重寫直接覆蓋，與 Local 語意一致。若加上 `ifGenerationMatch: 0`，Worker 重試時重寫 sm／lg 會得到 412，最終被標為 `FAILED`。
- `read`（Q9）：`file.download()`；`ApiError` 且 `code === 404` 回傳 `null`，其他錯誤往外丟，Worker「原圖不存在不重試、暫時讀不到交給重試」的判斷不變。
- `deleteDir`（Q9）：`bucket.getFiles({ prefix })` 後逐一 `file.delete({ ignoreNotFound: true })`。不使用 `bucket.deleteFiles({ prefix })`：兩邊同時刪除時，晚到的 404 會被視為失敗，違反介面「不存在視為成功」。每個資料夾最多 4 個物件。
- `getPublicUrl`：`publicBaseUrl` 為 `null` 時丟錯；否則去掉結尾 `/` 後接上 key，與 Local 相同。
- `listDirs`：維持 `NotImplementedException`（Q7）；temp 由 bucket 生命週期規則清理。

#### 0.4.4 GCP 設定

以 GCP Console 手動建立，設定結果記錄在 [VM Runbook §10.1](../operations/vm-setup-runbook.md)（Q13）。

| 項目 | 正式 | dev |
| --- | --- | --- |
| Bucket 名稱（Q18、Q24） | `flowboard-prod-avatar-media`、`flowboard-prod-avatar-temp` | `flowboard-dev-avatar-media`、`flowboard-dev-avatar-temp` |
| 位置（Q14） | `asia-east1` 單一區域（與 VM 同區） | 同左 |
| media 權限（Q11） | Uniform bucket-level access、不強制 public access prevention、`allUsers` 授予 `roles/storage.legacyObjectReader` | Uniform bucket-level access、不強制 public access prevention、`allUsers` 授予 `roles/storage.objectViewer` |
| temp 權限（Q11） | 強制 public access prevention；生命週期規則 Delete，條件 `age: 1` | 同左 |
| Soft delete（Q15） | media 維持預設 7 天（`deleteDir` 誤刪時可救回）；temp 關閉 | 兩個皆關閉 |
| 存取身分 | 服務帳號 `kanban-app`，只在兩個 prod bucket 授予 `roles/storage.objectUser`；VM scope 設為 `cloud-platform`（Q12）。於重建 VM 時設定（Q25） | 服務帳號 `kanban-dev`，只在兩個 dev bucket 授予 `roles/storage.objectUser`。本機以 gcloud ADC **模擬** `kanban-dev`，不使用金鑰（2026-11-26 修訂 Q20，見下方） |

- 2026-12-08，正式 media bucket 的 `allUsers` 改用 `roles/storage.legacyObjectReader`。匿名請求可用完整物件網址讀取頭像（`storage.objects.get`），列出 bucket 內容則需要 `storage.objects.list`。匿名 `GET https://storage.googleapis.com/flowboard-prod-avatar-media?max-keys=1` 實測回 `403 Forbidden`。[Google Cloud 公開存取說明](https://docs.cloud.google.com/storage/docs/access-control/making-data-public?hl=en)
- Bucket 名稱全球唯一；已被使用時在名稱後加上 GCP 專案 ID，並同步修改本表與 runbook。
- VM 預設 scope 只有 storage 唯讀，即使 IAM 已授權，寫入仍會失敗；變更 VM 的服務帳號或 scope 必須先停機，因此併入重建 VM。
- 生命週期 `age: 1` 自物件建立時間起算，刪除為非同步且不保證時間；程式不依賴它，只作為漏刪原圖的保險。
- **2026-11-26 修訂 Q20**：專案所屬組織強制執行 `iam.disableServiceAccountKeyCreation`（2024-05-03 後建立的組織預設啟用），無法建立金鑰。依官方驗證決策樹，本機開發需要服務帳號身分時應「以使用者憑證模擬服務帳號」，金鑰只是程式不在 Google Cloud 上且無法使用 Workload Identity Federation 時的最後手段。本機做法：
  1. 專案啟用 IAM Service Account Credentials API（`iamcredentials.googleapis.com`）。
  2. 在 `kanban-dev` 上授予開發者自己的帳號「服務帳戶憑證建立者」（`roles/iam.serviceAccountTokenCreator`；專案擁有者也必須另外授予）。
  3. 安裝 gcloud CLI（`brew install --cask gcloud-cli`），執行 `gcloud auth application-default login --impersonate-service-account kanban-dev@<專案 ID>.iam.gserviceaccount.com`。
  4. `backend/.env` **不設定** `GCS_*`：`new Storage()` 經 google-auth-library 的 ADC 讀取 `~/.config/gcloud/application_default_credentials.json`（類型 `impersonated_service_account`），以 IAM Credentials API 換取 `kanban-dev` 的短期 token（預設 3600 秒、自動更新）。
- `GCS_CLIENT_EMAIL`／`GCS_PRIVATE_KEY` 與 `env.ts` 規則 3、4 暫時保留，供未來沒有此組織政策的專案使用；是否移除待決定。
- 若改用 fake-gcs-server，須以 `new Storage({ apiEndpoint })` 連線；`STORAGE_EMULATOR_HOST` 在 8.4.0 中上傳與一般 API 的路徑不一致，無法搭配 fake-gcs-server 使用。

#### 0.4.5 Cloudflare（11-4）

- 等網域與 HTTPS（[VM Runbook §10](../operations/vm-setup-runbook.md)）完成後才做（Q16）。DB 存完整網址，若先以暫時網址上線，換網域時要另外處理已存的網址。
  - 2026-11-27 補充（[部署計畫 §0.1](../operations/deployment.md) Q2）：重建正式環境的第一階段即把 `dev` 合進 `main`，`AVATAR_PUBLIC_BASE_URL` 直接填最終網址 `https://media.nagareboard.com`。第一階段以 `http://<IP>` 存取無法登入，不會有人上傳頭像，DB 不會存入暫時網址；Worker 仍等網域與 HTTPS。
- 以 **Cloudflare Worker 代理**（Q17）：`media.<網域>` → Worker → `https://storage.googleapis.com/flowboard-prod-avatar-media/<key>`。兩段都是 HTTPS，可與 Full (strict) 共存；bucket 名稱不受網域限制。
- 未採用：CNAME 指向 `c.storage.googleapis.com`（bucket 名稱須等於網域、須驗證網域擁有權、到 GCS 只支援 HTTP）；Origin Rules 的 Host header override（免費方案不提供）；GCP 外部負載平衡器（有每小時固定費用）。
- **Decision pending**（Q26，11-4 開始時再 grill）：
  - 快取方式（Worker 中如何讓回應進入 Cloudflare 快取）。
  - 放行的路徑與方法，比照開發環境 `/media`：只放行 `.webp`、回應 `nosniff`。
  - Worker 程式碼放在 repo 或直接寫在 Cloudflare 後台。
  - 快取命中的請求是否計入免費方案每日 10 萬次請求額度（尚未查證）。

#### 0.4.6 驗收（11-1～11-3）

在 dev 設定 `AVATAR_STORAGE_DRIVER=gcs` 後（Q27）：

1. Bruno 上傳：`md.webp` 出現在 dev media bucket，`original` 出現在 dev temp bucket。
2. 數秒後 Worker 補上 `sm.webp`、`lg.webp`，temp 原圖被刪除，`userInfo` 回傳三個網址。
3. 瀏覽器可開啟 `https://storage.googleapis.com/flowboard-dev-avatar-media/...`；Console 中物件 metadata 為 `Cache-Control: public, max-age=31536000, immutable`。
4. 直接以網址開啟 temp bucket 的原圖被拒絕。
5. 換頭像後舊資料夾在兩個 bucket 都消失；刪除頭像後兩邊都清空。
6. Bruno 既有錯誤案例（缺檔、MIME、過大、無法解碼、次數限制）結果不變。
7. 以下設定皆啟動失敗：driver 為 `gcs` 但缺 bucket 名稱；正式環境 driver 為 `local`；正式環境設定了 `GCS_*`；`GCS_*` 只設定一個。
8. 單元測試全部通過；driver 為 `local` 時行為完全不變。

## 1. 決策紀錄

| 項目 | 決定 | 理由／影響 |
| --- | --- | --- |
| 處理模式 | **同步**產生 128px 並立即回傳；64px、256px 交由 BullMQ **背景**產生 | 使用者上傳後當前頁面立刻有圖；背景失敗只影響非必要尺寸 |
| 同步尺寸 | 128px | 目前 `Avatar.vue` 為 32px（`size-8`）；128px 在 2x 螢幕可覆蓋到 64px 顯示 |
| 背景可靠性 | B 加強：BullMQ retry＋條件式寫回＋補入列排程＋孤兒檔清理排程。**2026-10-19 修訂：兩個排程延後，見 §0.1** | 不做 outbox／attempt fencing／lease／cleanup task 表 |
| 資料模型 | 只有 `Avatar` 一張表，與 `User` 一對一；`User` 不放 avatar 欄位 | 之後需要上傳歷史或更多尺寸再擴充 |
| 原圖 | 背景尺寸完成後刪除 | 節省空間，不長期保存 EXIF／GPS |
| 儲存 | Local 先做，保留 `StorageService` 抽象 | S3／MinIO 之後以新 adapter 接入。**2026-10-19 修訂：正式環境改用 GCP Cloud Storage（`GcsStorageService`），見 §0.1** |
| 前端裁切 | 使用 `vue-advanced-cropper` 1:1 裁切後上傳 | 原生支援 Vue 3；後端仍以 Sharp 置中 cover 作為保險 |
| 儲存格式 | 三種輸出尺寸一律存為 `.webp`；temp 原圖保留上傳時的原始 bytes | 見 §3.1 |
| 背景完成通知 | **不通知** | 前端先以 128px 顯示；下次取得資料時拿到其他尺寸 |
| 其他成員看到新頭像 | 下次 refetch 時 | v1 不做 Socket 廣播 |
| 上傳限制 | 5 MiB、JPEG／PNG／WebP、拒絕動圖、每人每分鐘 5 次 | 同步路徑已完整解碼，不需要 Idempotency-Key |

### 1.1 不納入 v1

上傳歷史／還原、GIF／APNG／動態 WebP、SVG、HEIC、原圖下載、Google Avatar 匯入、~~S3 adapter~~（2026-10-19：改為 GCS adapter，納入步驟 11）、Socket 即時推播、全站 CSRF 防護（另案處理，見 §10）。

### 1.2 與目前工作區 schema 草稿的差異

`backend/prisma/schema.prisma` 未 commit 的草稿已有 `Avatar` model，本規格調整如下：

| 草稿 | 本規格 | 原因 |
| --- | --- | --- |
| `avatarUrl`／`avatarSmallUrl`／`avatarLargeUrl` | `mediumUrl`（必填）／`smallUrl?`／`largeUrl?` | 有 Avatar row 就一定有同步產生的 128px |
| `avatarUploadId String?` | `uploadId String`（必填） | 背景 job 條件式寫回的依據 |
| `AvatarStatus NONE / PENDING / PROCESSING / COMPLETED / FAILED` | `AvatarVariantStatus PENDING / COMPLETED / FAILED` | 沒有 row 即代表沒有頭像，不需要 `NONE`；只追蹤背景尺寸狀態 |
| `avatarUpdatedAt DateTime?` | `createdAt`、`updatedAt @updatedAt` | 補入列排程依 `updatedAt` 判斷逾時 |
| `onDelete: Restrict` | `onDelete: Cascade` | 一對一附屬資料；檔案由孤兒清理排程回收，不需要靠 DB 擋刪除 |
| — | `variantAttempts Int @default(0)` | 補入列排程的上限計數 |

## 2. 系統流程

```mermaid
flowchart TD
  A[Vue：選圖 → vue-advanced-cropper 1:1 裁切 → 512px PNG Blob] --> B[POST /user/avatar]
  B --> C[SessionGuard → Rate limit → Multer memory 5 MiB]
  C --> D[Sharp 驗證 + 產生 128px WebP]
  D --> E[寫入 media md.webp + temp 原圖]
  E --> F[DB upsert Avatar：新 uploadId、PENDING]
  F --> G[queue.add 背景 job，失敗只記 log]
  G --> H[200 回傳 AvatarImageSet]
  G -.-> I[Avatar Worker：64 / 256px]
  I --> J[條件式 UPDATE：uploadId 相符才寫回]
  J --> K[刪 temp 原圖]
  L[排程：補入列] -.-> I
  M[排程：孤兒檔清理] -.-> E
```

責任分工：

- `AvatarController`：路由、Multer 設定、錯誤轉換。
- `AvatarService`：上傳／刪除業務流程、交易、入列。
- `AvatarRepository`：Prisma 存取與條件式更新。
- `ImageProcessingService`：只處理 Sharp，不碰 DB 與 Storage。
- `StorageService`（injection token）：`LocalStorageService` 實作，負責 media 與 temp。
- `AvatarQueueService`：封裝 `avatar` queue 的 `add` 與 lifecycle。
- `AvatarWorkerService`、`AvatarMaintenanceService`：位於 worker process，分別負責背景 job 與兩個排程。

## 3. 資料模型

```prisma
enum AvatarVariantStatus {
  // 已產生 128px，64／256px 等待背景處理。
  PENDING
  // 三種尺寸皆已產生。
  COMPLETED
  // 背景重試用盡；前端持續使用 128px。
  FAILED
}

model User {
  // ...既有欄位，移除 avatarUrl
  avatar Avatar?
}

model Avatar {
  // 與 User 一對一，同時作為主鍵。
  userId          String              @id @map("user_id") @db.Uuid
  // 每次上傳由 server randomUUID() 產生；也是 storage 目錄名稱。
  uploadId        String              @map("upload_id") @db.Uuid
  // 同步產生的 128px URL。
  mediumUrl       String              @map("medium_url")
  // 背景產生的 64px URL。
  smallUrl        String?             @map("small_url")
  // 背景產生的 256px URL。
  largeUrl        String?             @map("large_url")
  variantStatus   AvatarVariantStatus @default(PENDING) @map("variant_status")
  // 補入列排程已重新派送的次數。
  variantAttempts Int                 @default(0) @map("variant_attempts")
  createdAt       DateTime            @default(now()) @map("created_at")
  updatedAt       DateTime            @updatedAt @map("updated_at")

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([variantStatus, updatedAt])
  @@map("avatars")
}
```

不變量：

- 沒有 `Avatar` row 代表使用者沒有頭像，前端顯示首字。
- 有 row 時 `mediumUrl` 一定可用。`smallUrl`／`largeUrl` 為 null 時，前端改用 `mediumUrl`。
- 每次新上傳都換新的 `uploadId`，並把 `smallUrl`／`largeUrl` 設為 null，避免不同上傳的尺寸混用。
- URL 由 `AVATAR_PUBLIC_BASE_URL` 加上 storage key 組成後寫入 DB。~~更換 media 網域需要資料 migration，v1 接受這個限制。~~ **2026-10-19 修訂：存相對路徑 `/media/...`，換網域不需 migration，見 §0.1。**

### 3.1 Storage key 規則

```text
media root：avatars/<uploadId>/sm.webp   ← 64px
            avatars/<uploadId>/md.webp   ← 128px（同步產生）
            avatars/<uploadId>/lg.webp   ← 256px
temp root ：avatars/<uploadId>/original
```

格式：公開輸出一律是 WebP（quality 80，保留 alpha），不論使用者上傳 JPEG、PNG 或 WebP。原因是 WebP 在相同畫質下通常比 JPEG／PNG 小，而且支援透明背景，主流瀏覽器都能顯示。temp 的 `original` 不加副檔名，存放上傳的原始 bytes（前端裁切後為 PNG），格式由 Sharp 讀取時判斷，而且永不公開。

檔名使用 `sm`／`md`／`lg` 而不是像素數字，之後調整像素尺寸時 key 名稱與 DB 欄位（`smallUrl`／`mediumUrl`／`largeUrl`）都不必改。Local 與 GCS（原文為 S3）使用完全相同的 key；GCS 同樣沒有真正的目錄，`avatars/<uploadId>/` 是 key 前綴，刪除時以前綴列出後刪除。

每次上傳的產物都集中在 `<uploadId>` 目錄。孤兒檔清理只需要比對「目錄名稱是否等於某個 `Avatar.uploadId`」，不需要額外的 metadata 表。

### 3.2 Migration

新增 migration `add_avatar`，不改寫既有 migrations：

1. 建立 `AvatarVariantStatus` enum 與 `avatars` 表。
2. 執行 drop 之前，先確認 `SELECT count(*) FROM users WHERE avatar_url IS NOT NULL` 為 0。目前沒有任何寫入 `avatarUrl` 的 HTTP 流程（`UserRepository.updateAvatar` 無呼叫端），但真實資料庫內容 **【資料不足，無法確認】**。若不為 0，改為建立 legacy 資料搬遷步驟，不直接 drop。
3. drop `users.avatar_url`。
4. `UserRepository.updateAvatar` 一併移除。

## 4. HTTP API 與 contracts

### 4.1 共通

- 路由沿用 `/user` namespace。**2026-10-19 修訂：全域前綴為 `/v1/api`，完整路徑為 `/v1/api/user/avatar`。**
- 三個 endpoint 都掛 `SessionGuard`，只能操作 `req.userId` 自己的頭像。
- multipart 只接受 `avatar` 一個檔案欄位，不接受 userId、path、URL 或 crop 座標。
- Controller 回傳 `ApiResult<T>`，沿用 `WrapResponseInterceptor` 與 `HttpExceptionFilter`。

### 4.2 共享型別（`packages/contracts/avatar.ts`）

```ts
export interface AvatarImageSet {
  smallUrl: string | null;  // 64px，背景產生
  mediumUrl: string;        // 128px，同步產生
  largeUrl: string | null;  // 256px，背景產生
}
```

既有 contracts 調整：

| 型別 | 變更 |
| --- | --- |
| `PublicUser`（`user.ts`） | `avatarUrl: string \| null` 改為 `avatar: AvatarImageSet \| null` |
| Workspace 成員（`workspaces.ts`）、Project 成員與候選人（`project.ts`） | 欄位名稱維持 `avatarUrl: string \| null`，值改為 `smallUrl ?? mediumUrl`，供清單的 32px 顯示使用 |
| 後端通知 read model `actorUserAvatarUrl` | 同上規則 |

後端 repository 由 `user: { select: { avatarUrl: true } }` 改為 `user: { select: { avatar: { select: { smallUrl: true, mediumUrl: true, largeUrl: true } } } }`，由 service 投影成公開欄位。

### 4.3 `POST /user/avatar`

`multipart/form-data`，欄位 `avatar`。

Nginx 對 `/v1/api/user/avatar` 與尾端帶 `/` 的同一路徑設定 `client_max_body_size 6m`。這是整個 multipart 請求 body 的上限，包含檔案、boundary 和欄位標頭。前端與 Multer 共用 `AVATAR_MAX_FILE_BYTES`（5 MiB）。請求 body 超過 `6m` 時，Nginx 會在轉送前回 `413`。[Nginx 設定](../../frontend/nginx.conf)

1. `SessionGuard`。
2. Rate limit：Redis fixed window。`INCR rateLimit:avatarUpload:<userId>`，第一次同時 `EXPIRE 60`，超過 5 次回 429，`data.retryAfterSeconds` 取 TTL。必須在讀取 body 前執行，因此做成 Guard，而不是 Service 內檢查。
3. Multer `memoryStorage`：`limits: { fileSize: 5_242_880, files: 1, fields: 0 }`。declared MIME 只允許 `image/jpeg`、`image/png`、`image/webp`。
4. `ImageProcessingService.validate`：以 Sharp 讀取 metadata，並檢查以下條件：
   - 真實格式屬於 jpeg／png／webp。
   - `pages` 不大於 1。
   - 寬、高各不超過 8000。
   - 總像素不超過 16,000,000。
5. `ImageProcessingService.render(128)`：依序 `rotate()`（EXIF 轉正）→ `resize(128, 128, { fit: 'cover', position: 'centre' })` → `webp({ quality: 80 })`。不保留 metadata。
6. 產生 `uploadId = randomUUID()`，寫入兩個檔案（原子寫入見 §7）：
   - `media: avatars/<uploadId>/md.webp`
   - `temp: avatars/<uploadId>/original`（上傳的原始 bytes）
7. DB `upsert Avatar`：設定 `uploadId`、`mediumUrl`，`smallUrl`／`largeUrl` 設 null，`variantStatus=PENDING`，`variantAttempts=0`。
8. `AvatarQueueService.add({ userId, uploadId })`。這一步失敗時只記錄 log，**仍回 200**，由補入列排程恢復。
9. 回 `200`，`data: AvatarImageSet`（此時 `smallUrl`／`largeUrl` 為 null）。

~~不立即刪除舊上傳的檔案。其他使用者的畫面可能仍引用舊 URL，交給孤兒檔清理排程在寬限期後回收。~~ **2026-10-19 修訂：不做孤兒清理排程，改為 DB upsert 成功後立即刪除舊的 `avatars/<舊 uploadId>/`，失敗只記 log。其他使用者畫面上的舊圖會載入失敗並回退為首字，重新整理後取得新頭像。**

失敗處理：

- 步驟 6 之後、步驟 7 之前失敗：已寫入的檔案成為孤兒，由清理排程回收，並回傳錯誤。
- 兩個上傳同時進行：以最後 commit 的 upsert 為準。落敗那次的檔案不再被引用，成為孤兒後被回收。

### 4.4 `DELETE /user/avatar`

- `deleteMany({ where: { userId } })`，冪等；原本就沒有頭像時也回 `200`，`data: null`。
- ~~不刪檔，交給清理排程。~~ **2026-10-19 修訂：刪除 DB row 成功後，刪除 media 與 temp 的 `avatars/<uploadId>/`。** 執行中的背景 job 會因為條件式更新找不到 row 而變成 no-op（並依 §0.3 刪除自己的資料夾）。

### 4.5 取得頭像

不新增 status API。`GET /user/userInfo` 回傳的 `PublicUser.avatar` 就是目前狀態。

### 4.6 錯誤碼

| HTTP | ApiCode | 情況 |
| --- | --- | --- |
| 400 | ValidationError（1000） | 缺少 `avatar`、多檔、未知欄位 |
| 400 | AvatarInvalidImage（6001） | Sharp 無法解碼、真實格式不符、動圖、尺寸或像素超限 |
| 401 | Unauthenticated（2003） | Session 失效 |
| 413 | ~~AvatarFileTooLarge（6002）~~ **2026-10-20 修訂：RequestError（4000）** | 超過 5 MiB，包含串流途中超限。Multer 的 `LIMIT_FILE_SIZE` 由 NestJS 轉成 `PayloadTooLargeException`，全域 Filter 對非 `AppException` 的 `HttpException` 一律回 4000「請求失敗」；前端以狀態碼 413 判斷檔案過大，因此不另外轉換 |
| 415 | AvatarUnsupportedType（6003） | declared MIME 不在允許清單 |
| 429 | AvatarRateLimited（6004） | 每分鐘超過 5 次；`data.retryAfterSeconds` |
| 503 | AvatarStorageUnavailable（6005） | 寫檔或 DB 暫時失敗 |

Multer 的 `LIMIT_FILE_SIZE`、`LIMIT_UNEXPECTED_FILE` 等錯誤必須轉成上表的 `AppException`，不能落成 generic 500。6001–6005 目前沒有被 `packages/contracts/api.ts` 占用。

## 5. 背景處理（Worker）

### 5.1 Queue 與部署

- Queue：`avatar`；job name：`generate-avatar-variants`；jobId：~~`avatar-variants-<uploadId>-<variantAttempts>`~~ **2026-10-21 修訂：`avatar-variants-<uploadId>`，見 §0.3 Q5**。jobId 不可含 `:`。
- payload：`{ userId, uploadId }`。不放 buffer、路徑或 URL。
- job options：`attempts: 3`、`backoff: { type: 'exponential', delay: 2000 }`、`removeOnComplete: { age: 86400 }`、`removeOnFail: { age: 604800 }`。
- 放在既有 worker process（`backend/src/worker/main.ts`），新增獨立的 `Worker` instance，`concurrency = AVATAR_WORKER_CONCURRENCY`（~~預設 2~~ **2026-10-21 修訂：常數 2，不做成環境變數**），與 Email worker 分開。
- API 與 worker 必須看得到同一個 `AVATAR_TEMP_ROOT` 與 `AVATAR_STORAGE_ROOT`。本機開發為同一台機器，不需要額外設定。

### 5.2 Job 流程

1. 讀取 `Avatar where userId`。row 不存在，或 `uploadId !== job.uploadId`：代表已被刪除或被新上傳取代，直接結束（成功、不重試）。
2. `variantStatus === COMPLETED`：直接結束。
3. 讀取 temp 原圖。檔案不存在時，丟出 `UnrecoverableError`，由步驟 7 標記 FAILED。
4. Sharp 產生 64px 與 256px，參數與同步路徑相同。
5. 原子寫入 `avatars/<uploadId>/sm.webp` 與 `lg.webp`。重複執行會覆寫同一個 key，結果冪等。
6. 條件式寫回：

   ```ts
   updateMany({
     where: { userId, uploadId, variantStatus: 'PENDING' },
     data: { smallUrl, largeUrl, variantStatus: 'COMPLETED' },
   })
   ```

   `count === 0` 代表已被取代、刪除或已完成，不視為錯誤。**2026-10-21 修訂：此時刪除自己的 media `avatars/<uploadId>/`，見 §0.3 Q11。2026-10-25 修正：「已完成」不可刪，需重新查詢確認是被取代或刪除，見 Q11。**
7. 刪除 temp 原圖（best-effort，~~失敗由清理排程補做~~ **2026-10-21 修訂：失敗只記 log，正式環境由 temp bucket 生命週期規則清除**）。步驟 1 直接結束與步驟 8 最終失敗時也要刪除，見 §0.3 Q12。
8. 最終失敗：在 Worker 的 `failed` 事件中，若 `job.attemptsMade >= attempts` 或錯誤為 `UnrecoverableError`，執行 `updateMany where { userId, uploadId, variantStatus: PENDING }` 設為 `FAILED`。

錯誤分類：解碼失敗、原圖遺失屬於不可恢復錯誤，丟 `UnrecoverableError`；寫檔 IO、DB 暫時失敗則交給 BullMQ 重試。

Log 只記錄 `jobId`、`uploadId`、耗時與錯誤碼，不 `console.log(job.data)`，也不輸出檔案內容。

## 6. 維護排程（B 加強）

> **2026-10-19：本節延後，不在目前範圍內。** 見 §0.1。

在 worker process 加上 `ScheduleModule`，由 `AvatarMaintenanceService` 負責。v1 假設只有單一 worker instance；兩個排程的動作都是冪等的，即使多個 instance 重複執行也不會造成錯誤資料，只是多做工。

### 6.1 補入列（每 5 分鐘）

目的：處理「DB 已寫入但 `queue.add` 失敗」或「job 遺失」的情況。

1. 查詢 `variantStatus = PENDING AND updatedAt < now() - 5 分鐘`，每批最多 100 筆。
2. 若 `variantAttempts < 3`：將 `variantAttempts` 加 1，以新的 jobId（`avatar-variants-<uploadId>-<variantAttempts>`）重新入列。使用新 jobId，是為了避免同 ID 的舊 job 仍留在 failed／completed 狀態，導致 BullMQ 忽略這次 add。
3. 若 `variantAttempts >= 3`：設為 `FAILED`。
4. 原本的 job 若其實只是排隊較久，會和補送的 job 重複執行。§5.2 的流程是冪等的，可以接受。

`variantAttempts` 更新時也會刷新 `updatedAt`，因此同一筆資料至少間隔 5 分鐘才會再被補送。

### 6.2 孤兒檔清理（每小時）

1. 分頁列出 media root 的 `avatars/*` 目錄，以及 temp root 的 `avatars/*` 目錄。
2. 以目錄名稱（uploadId）批次查詢 `Avatar.uploadId IN (...)`。
3. 依下表處理：

| 位置 | 條件 | 動作 |
| --- | --- | --- |
| media | uploadId 不被任何 Avatar 引用，且目錄 mtime 超過 `AVATAR_ORPHAN_GRACE_HOURS`（預設 24） | 刪除目錄 |
| temp | uploadId 不被引用，且 mtime 超過 1 小時 | 刪除 |
| temp | uploadId 被引用，且 `variantStatus` 為 COMPLETED 或 FAILED | 刪除原圖 |

4. DB 查詢失敗時，本輪完全不刪。
5. 只處理 `avatars/` 前綴下、名稱符合 UUID 格式的目錄，其他檔案一律不動。

寬限期的作用：替換頭像後，舊 URL 在其他使用者的畫面上仍可顯示一段時間，減少破圖。

## 7. Storage

```ts
interface StorageService {
  write(key: string, body: Buffer, contentType: string): Promise<void>; // 原子寫入
  read(key: string): Promise<Buffer | null>;
  deleteDir(prefix: string): Promise<void>;                             // 不存在視為成功
  listDirs(prefix: string): Promise<{ name: string; modifiedAt: Date }[]>;
  getPublicUrl(key: string): string;
}
```

- 以兩個 injection token 注入：`MEDIA_STORAGE`（公開）與 `TEMP_STORAGE`（私有）。v1 兩者皆為 `LocalStorageService`，只是 root 不同。
- 原子寫入：先寫 `<key>.part`，完成後 `rename`，避免公開半份檔案。
- 路徑安全：key 只由 server 產生。resolve 後必須位於設定的 root 內，拒絕 `..`、絕對路徑與 symlink 越界。
- Media root 以受限的 static middleware 提供於 `/media`：
  - 只放行 `.webp`，拒絕 dotfile 與 `.part`，停用 directory listing。
  - 回應 `Content-Type: image/webp`、`X-Content-Type-Options: nosniff`、`Cache-Control: public, max-age=31536000, immutable`（每次上傳 URL 都不同，可以長期快取）。
- Temp root 永不公開，必須與 media root 分開，也不能放在 repo 內。
- 正式環境新增 `GcsStorageService`（2026-10-19 修訂，原文為 S3）實作同一介面，API／Worker 程式不變。規格見 §0.4.3。

## 8. Config

> **2026-10-19：本節已被取代。** 目前只有 `AVATAR_STORAGE_ROOT`（預設 `./storage/media`）、`AVATAR_TEMP_ROOT`（預設 `./storage/temp`）、`AVATAR_PUBLIC_BASE_URL` 三個環境變數；`AVATAR_PUBLIC_BASE_URL` 將改為相對路徑 `/media`，需放寬 `env.ts` 的 `z.url()`。其餘數值為常數，見 §0.1。步驟 11 新增的變數見 §0.4.2。下表保留作為原始設計紀錄。

新增至 `config/env.ts`（Zod）、`.env.example`、`.env.e2e.example`。全部都有預設值，避免 Email worker 被迫提供 Avatar 設定。

| 變數 | 預設 | 驗證 |
| --- | --- | --- |
| `AVATAR_MAX_FILE_BYTES` | 5242880 | 正整數 |
| `AVATAR_MAX_PIXELS` | 16000000 | 正整數 |
| `AVATAR_WEBP_QUALITY` | 80 | 1..100 |
| `AVATAR_STORAGE_ROOT` | `./storage/media`（相對於 backend） | 啟動時建立並檢查可寫入 |
| `AVATAR_TEMP_ROOT` | `./storage/temp` | 同上，不可與 media root 相同 |
| `AVATAR_PUBLIC_BASE_URL` | `http://localhost:4001/media` | URL |
| `AVATAR_UPLOAD_LIMIT_PER_MINUTE` | 5 | 正整數 |
| `AVATAR_WORKER_CONCURRENCY` | 2 | 1..8 |
| `AVATAR_ORPHAN_GRACE_HOURS` | 24 | 正整數 |

`.gitignore` 加入 `backend/storage/`，禁止提交使用者圖片。

## 9. Redis 連線調整（2026-10-21 已完成）

修正前，`RedisService.createBullMQConnection()` 回傳同一個 `mqRedisClient`，而 `QueueService` 與 `WorkerService` 的 `onModuleDestroy` 都會呼叫 `destroyBullMqConnection()`。新增 Avatar queue 之後，同一條連線會被多個 provider 重複 `quit`。

調整方式：

- 由 `RedisService` 關閉 `mqRedisClient`。**2026-10-21 實作：放在 `onApplicationShutdown`**。`app.close()` 的順序為 `onModuleDestroy`（全部 module）→ `beforeApplicationShutdown` → `onApplicationShutdown`（`@nestjs/core/nest-application-context.js` 的 `close()`），放在最後一階段，不論 module 順序都保證 Queue／Worker 已經關閉。（註：global module 的 distance 為 `Number.MAX_VALUE`，但 destroy／shutdown 系列 hook 會把排序 `reverse()`，global module 其實是**最後**執行，因此原本放在 `onModuleDestroy` 也可行；選用 `onApplicationShutdown` 是為了不依賴 module 排序。）
- 只有 `RedisService` 會關閉這條連線，不需要防重複關閉的旗標。BullMQ 收到現成的 client 時會標記為 `shared`（`bullmq/dist/cjs/utils/create-backend.js`），`close()` 不會 `quit()` 它；Worker 的 blocking 連線由 BullMQ 自行 `duplicate()` 並負責關閉。
- Queue／Worker／QueueEvents 只負責 `close()` 自己，不再呼叫 `destroyBullMqConnection()`。

這項修正會同時影響 Email queue，必須和既有 Email 行為一起測試。

## 10. 安全

- Guard 順序：`SessionGuard` → `AvatarRateLimitGuard` → Multer。未登入或超過限額時，不讀取 body。
- 真實格式由 Sharp 解碼驗證。declared MIME 只作第一層過濾。
- Sharp constructor 設定 `limitInputPixels = AVATAR_MAX_PIXELS`，不可設為 unlimited。
- 輸出一律重新編碼為 WebP，不保留 EXIF／GPS。
- Avatar 視為知道 URL 即可讀取的公開圖片。
- CSRF：全站 Cookie（含 production）皆已採 `SameSite=Lax`（同站反代部署）阻擋跨站表單／fetch 附帶 Cookie；後續若全站導入 Origin 檢查或改為跨站部署再統一處理。

## 11. 前端

### 11.1 套件

- `vue-advanced-cropper`：npm `latest` 為 2.8.9，peer `vue ^3.0.0`，最後發布時間為 2024 年。安裝後需以 `vue-tsc` 確認型別可用。
- 使用方式（依官方文件）：
  - `import { Cropper } from 'vue-advanced-cropper'` 與 `import 'vue-advanced-cropper/dist/style.css'`。
  - `:stencil-props="{ aspectRatio: 1 }"` 固定 1:1。
  - `:canvas="{ maxWidth: 512, maxHeight: 512 }"` 限制輸出尺寸。
  - 透過 template ref 呼叫 `getResult()` 取得 `{ canvas }`，再以 `canvas.toBlob(cb, 'image/png')` 產生 Blob。
- 若要圓形裁切框，可使用 `CircleStencil`（輸出仍是正方形，圓形只是顯示）。實際 export 名稱以安裝版本為準。

### 11.2 AvatarSettingsDialog

入口：`UserMenu` 新增「更換頭像」，開啟 `components/account/AvatarSettingsDialog/AvatarSettingsDialog.vue`，沿用既有 Reka Dialog 與 i18n。

| 狀態 | 行為 |
| --- | --- |
| Idle | 以 256px 顯示目前頭像（`largeUrl ?? mediumUrl`），沒有頭像時顯示首字；提供「選擇圖片」與「移除頭像」 |
| Selected | 先在前端檢查 type（jpeg／png／webp）與大小（5 MiB 以內），通過後以 `URL.createObjectURL` 載入 `vue-advanced-cropper`，固定 1:1、可縮放拖曳 |
| Uploading | 裁切結果輸出為 **512×512 PNG Blob**（保留透明度），以 `FormData` 送出；鎖定按鈕，顯示「上傳中」 |
| Success | 用回應的 `AvatarImageSet` 更新 user store，關閉 Dialog 並提示成功 |
| Error | 400／413／415 顯示對應文案，並保留已選檔案讓使用者重選；429 顯示 `retryAfterSeconds` 倒數 |
| Removing | 等待 DELETE 回應後，將 store 的 `avatar` 設為 null |

裁切在前端完成，後端的置中 cover 只是保險，對已經是正方形的圖不會再改變構圖。產生預覽時使用的 Blob URL，在換檔、關閉 Dialog 或元件 unmount 時要 `revokeObjectURL`。

### 11.3 Service／Store

- `services/avatar.ts`：`uploadAvatarApi(blob)`、`deleteAvatarApi()`。
- `ApiOption` 新增可選的 `timeout`。上傳使用 30 秒，一般請求維持 10 秒；`FormData` 不手動設定 `Content-Type`。
- `stores/user.ts` 新增 `setAvatar(avatar: AvatarImageSet | null)`，不重新呼叫已有快取的 `initializeUser()`。
- 不做輪詢，也不監聽 Socket。頁面重新載入時，`userInfo` 會帶回背景處理完成的尺寸。

### 11.4 Avatar 元件

`components/shared/Avatar/Avatar.vue` 改為：

- props：`name`、`src?: string | null`、`size?: 'sm' | 'md' | 'lg'`。
- 有 `src` 時顯示 `<img class="object-cover">`；載入失敗（`@error`）時回退為首字。
- 呼叫端依顯示尺寸挑選 URL：
  - 32px：`smallUrl ?? mediumUrl`
  - 64px：`mediumUrl`
  - 預覽：`largeUrl ?? mediumUrl`

`ProjectMembers`、`ProjectAddMemberDialog` 目前自行寫 `<img>`，改為使用共用的 Avatar 元件，統一 fallback 行為。

### 11.5 Accessibility／手機

- 檔案 input 要有 label 與格式提示；錯誤以文字呈現，不只用顏色區分。
- Dialog 使用 focus trap，按 Escape 可關閉。
- 320px 寬度下仍可操作；cropper 在手機上支援觸控拖曳與縮放。
- Vue SFC 順序為 template → script setup lang=ts → style scoped；樣式沿用 Tailwind v4 CSS-first tokens。

## 12. 檔案位置

> 2026-10-30：原本的「檔案變更計畫」是實作前的規劃（資料夾重構前的路徑，且部分檔案最後沒有建立），步驟 0–10 完成後改為目前實際的檔案位置。

| 位置 | 內容 |
| --- | --- |
| `packages/contracts/avatar.ts` | `AvatarImageSet`、尺寸與 MIME 等共用常數 |
| `backend/prisma/migrations/20260930153339_add_avatar_model/` | `avatars` 表，移除 `users.avatar_url` |
| `backend/src/modules/avatar/` | controller、service、repository、`avatarRateLimit.guard.ts`、`avatar.constants.ts`、`image/imageProcessing.service.ts` |
| `backend/src/common/exceptions/avatar.exception.ts` | `InvalidAvatarImageException`、`UnsupportedAvatarTypeException`、`AvatarStorageUnavailableException` |
| `backend/src/infrastructure/storage/` | `StorageService` 介面、`MEDIA_STORAGE`／`TEMP_STORAGE` token、`LocalStorageService` |
| `backend/src/infrastructure/queue/queue.service.ts` | avatar queue 與 `addAvatarQueue` |
| `backend/src/worker/avatarWorker.service.ts` | 產生 sm／lg 的 Worker |
| `backend/src/main.ts` | 開發環境的 `/media` static serving |
| `frontend/src/services/avatar.ts` | 上傳、刪除 API |
| `frontend/src/components/shared/Avatar/` | 共用頭像元件（圖片與首字 fallback） |
| `frontend/src/components/account/AvatarSettingsDialog/` | 裁切與上傳的對話框 |
| `bruno/User/` | `UploadAvatar*`、`DeleteAvatar`、`GetAvatarImage` |

## 13. 測試與驗收

### 13.1 Backend unit（Jest，AAA）

| 對象 | 必測 |
| --- | --- |
| ImageProcessingService | 使用真實 Sharp 與 fixtures：jpeg／png／webp 成功、輸出 128×128 WebP、EXIF 旋轉、alpha 保留、小圖放大、損壞檔、動態 webp、超像素被拒 |
| AvatarService | upsert 設定新 uploadId 並清空 small／large；入列失敗仍回成功；寫檔失敗回 503；DELETE 冪等 |
| AvatarRateLimitGuard | 第 6 次回 429 並帶 retryAfterSeconds |
| AvatarWorkerService | 成功寫回、uploadId 不符時 no-op、row 不存在時 no-op、原圖遺失丟 UnrecoverableError、最終失敗標 FAILED 且不覆蓋新上傳 |
| AvatarMaintenanceService | 逾時 PENDING 重新入列且 attempts 遞增、達上限標 FAILED；孤兒 media／temp 依寬限期刪除、被引用者不刪、DB 失敗時不刪 |
| LocalStorageService | 原子寫入、path traversal 被拒、刪除不存在的目錄視為成功 |
| RedisService | 多個 consumer 關閉時不重複 quit |

### 13.2 E2E（尚未建立；規劃為 `backend/test/avatar.e2e.spec.ts`，真實 PostgreSQL／Redis／BullMQ／Sharp）

1. 上傳 PNG → 200 且只有 `mediumUrl` → 啟動 worker 後，`userInfo` 的 small／large 都存在，檔案實際可經由 `/media` 讀取。
2. 未登入 401、超過 5 MiB 413、錯誤 MIME 415、假圖 400、第 6 次 429。
3. 連續上傳 A、B，先暫停 worker，之後讓 A 的 job 晚執行：最終只有 B 的尺寸寫入。
4. 上傳後立即 DELETE，再讓 job 執行：頭像不會復活。
5. 模擬 `queue.add` 失敗：手動觸發補入列排程後，尺寸補齊。
6. 孤兒清理：被取代的 uploadId 目錄超過寬限期後被刪除，現用的不刪。

### 13.3 Frontend（Vitest／VTU）

- Avatar 元件：src fallback、`@error` 回退為首字。
- Dialog：檔案檢查、上傳中鎖定、錯誤碼對應文案、429 倒數、移除頭像。
- service：`FormData` 與 timeout。
- user store：`setAvatar`。

### 13.4 驗收指令

```sh
pnpm build:contracts
pnpm --filter backend exec prisma validate
pnpm --filter backend exec prisma generate
pnpm test:backend
pnpm test:backend:e2e
pnpm --filter frontend test:unit --run
pnpm --filter frontend type-check
pnpm build
```

### 13.5 Definition of Done

- 上傳後同一個 response 就拿到 128px，當前頁面立即顯示。
- 背景產生 64／256px；被取代或刪除時不會寫回舊資料。
- ~~入列失敗或 job 遺失可由排程補回；孤兒檔在寬限期後被回收。~~（2026-10-19：排程延後）換頭像與刪除頭像時移除舊檔，被取代的 job 不留下資料夾。
- 前端可以裁切、上傳、移除，錯誤有明確文案，手機可操作。
- 上列指令實際執行並記錄結果到 `docs/progress.md`。

### 13.6 Nginx 頭像上傳驗收

2026-12-08 使用本機 Docker `nginx:1.31.6-alpine` 與模擬後端驗證代理層。

- `nginx -t` 通過。含 5 MiB 檔案的 multipart body 共 5,243,045 bytes，送到 `/v1/api/user/avatar` 或尾端帶 `/` 的路徑都會完整轉送。模擬後端也收到檔案略超過 5 MiB、但整個 body 低於 6 MiB 的請求。
- 頭像請求 body 超過 6 MiB 時由 Nginx 回 `413`。一般 API 路徑的請求 body 超過 1 MiB 時同樣由 Nginx 回 `413`。
- **正式環境待部署與驗收。** 部署新版 frontend image 後，以登入的測試帳號透過正式 API 上傳一張大於 1 MiB、低於 5 MiB 的有效頭像。另確認檔案超過 5 MiB、但請求 body 低於 6 MiB 時由後端回 `413`，請求 body 超過 6 MiB 時由 Nginx 回 `413`。

## 14. 實作順序

> **2026-10-19：本節已被 §0.2 的實作步驟取代**，下表保留作為原始規劃紀錄。

| 階段 | 內容 | 完成門檻 |
| --- | --- | --- |
| 1 | schema／migration、contracts、修正所有 `avatarUrl` 使用處 | `prisma generate` 後前後端 type-check 通過 |
| 2 | Redis 連線 ownership 修正、移除 job log | Email E2E 仍通過 |
| 3 | Storage、ImageProcessing | 真實 Sharp fixture tests |
| 4 | POST／DELETE、rate limit、`/media` serving | 同步路徑 E2E |
| 5 | Avatar worker、維護排程 | §13.2 全部案例 |
| 6 | 前端 Avatar 元件、Dialog、cropper | Vitest、手動 320px 與鍵盤檢查 |
| 7 | 文件同步 | `http-api`、`database-schema`、`progress` 更新 |

## 15. 參考

- [NestJS File upload](https://docs.nestjs.com/techniques/file-upload)
- [BullMQ Job IDs](https://docs.bullmq.io/guide/jobs/job-ids)、[Retry](https://docs.bullmq.io/guide/retrying-failing-jobs)、[Stop retrying](https://docs.bullmq.io/patterns/stop-retrying-jobs)
- [Sharp Constructor](https://sharp.pixelplumbing.com/api-constructor/)、[Resize](https://sharp.pixelplumbing.com/api-resize/)、[Output](https://sharp.pixelplumbing.com/api-output/)
- [vue-advanced-cropper](https://advanced-cropper.github.io/vue-advanced-cropper/)
