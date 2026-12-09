# Multi-Instance 架構與 Socket.IO Redis Adapter 規格

日期：2026-12-08。規則由使用者以 grill 逐項確認（Q1–Q13，2026-12-08）。

狀態：**Step 1–Step 7 已完成**（2026-12-09），整體進度與驗證摘要已同步至 [進度](../progress.md)。

---

## 1. 目標與現況盤點

讓 Flowboard 後端 API 脫離單一進程記憶體假設，可安全橫向擴展為多個 API instance，同時完整保留既有的 Session、Board 即時同步、卡片拖曳鎖與忘記密碼全裝置撤銷保證。

### 1.1 已具備跨實例安全的既有基礎

- **Session 與 Rate Limit**：全數保存於 Redis 並採 Lua 原子操作（[Session](session.md)、[Rate Limit](../features/rate-limit.md)）。
- **Board 寫入一致性**：透過 PostgreSQL `projects` row lock 序列化單一專案異動並遞增連續 `boardRevision`（[Board 規格](../features/board.md)）。
- **卡片拖曳鎖互斥**：鎖保存於 Redis（`lock:cardDrag:{projectId}:{cardId}`）。
- **背景排程與 Worker**：邀請過期排程已套用 `RedisLockService.withLock`；Email／Avatar Worker 為獨立 process，透過 BullMQ 共享佇列。
- **頭像儲存與日誌識別**：正式環境頭像走 GCS；Pino `base` 已包含 `hostname()`，Docker 容器環境下天然區分各 API instance（[Logging](logging.md)）。

### 1.2 本次要消除的單機假設

1. Socket.IO 預設 in-memory adapter 無法跨實例廣播或斷線。
2. `SocketService.disconnectUser()` 依賴單機記憶體 `socketsByUser`，重設密碼無法踢掉其他實例上的既有連線與握手進行中連線。
3. `AuthService.withAccountLock()` 依賴單機記憶體 `Set<string>`，無法跨實例互斥登入簽發與重設密碼。
4. 前端 Socket.IO 預設先走 HTTP long-polling，在無 Sticky Session 的多實例負載平衡下會產生 `400 Session ID unknown`。
5. `backend/Dockerfile` 在容器啟動 `CMD` 內執行 `prisma migrate deploy`，多實例同時啟動會搶跑 migration。

---

## 2. 範圍與部署拓撲（Q1、Q4）

- **（Q1）完整多實例範圍**：
  1. Socket.IO `@socket.io/redis-adapter`（跨實例廣播、拖曳鎖提示與登出斷線）。
  2. 跨實例 `disconnectUser`（保留忘記密碼的握手競態保護）。
  3. `AuthService` 帳號鎖切換為既有的 `RedisLockService`。
  4. 前端 Socket.IO 改為純 WebSocket 傳輸。
  5. Prisma migration 與容器啟動 `CMD` 解耦。
  6. 雙 NestJS 實例自動化 E2E（`multiInstance.e2e.spec.ts`）。
  7. 本機雙實例 Docker Compose 驗證環境。
- **（Q4）正式環境拓撲**：
  - 本機以單台機器跑 **2 個 API Container + Nginx upstream** 完成實機驗證，不另開第 2 台 VM。
  - 正式環境 [compose.prod.yml](../../compose.prod.yml) 維持 **1 個 API Container**（節省單台 VM 記憶體），但具備隨時擴展為多台的相容基礎（migration 解耦、Redis Adapter、Redis 帳號鎖）。

---

## 3. Socket.IO Redis Adapter 設計（Q2、Q6）

### 3.1 Adapter 選型（Q2）

- 採用 **`@socket.io/redis-adapter`（標準 Redis Pub/Sub）**，搭配專案既有的 `redis`（node-redis v6）。
- 不採用 `@socket.io/redis-streams-adapter`：前端 [boardSync.ts](../../frontend/src/views/projectView/boardSync.ts) 已有完整的 `boardRevision` 跳號偵測與重連重載 snapshot，無需透過 Redis Streams 重複維護離線事件重播與 stream 裁剪。
- 不採用 Sharded Pub/Sub：目前為單一 Redis 實例，標準 Pub/Sub 才能完整支援 `serverSideEmitWithAck` 等跨節點指令。

### 3.2 獨立 Pub/Sub 連線與生命週期（Q6）

- Redis 連線進入 `SUBSCRIBE` 模式後無法執行一般指令，且 `RedisService.getClient()` 掛載了自訂 `REDIS_SCRIPTS`，因此 **不得共用既有 client**。
- 由 `RedisService` 提供建立 Adapter 專用連線對的方法：建立獨立 `pubClient`（`createClient({ url })`）並以 `pubClient.duplicate()` 建立 `subClient`，兩者各自註冊 `error` listener（使用 `LOG_EVENTS.redisClientError`）。
- `SocketService.initialize(httpServer)` 改為 **`async`**：
  1. `await Promise.all([pubClient.connect(), subClient.connect()])`。
  2. 連線失敗直接拋錯 **fail-fast**，不降級回單機 in-memory adapter（避免節點靜默孤立）。
  3. 建立 Socket.IO `Server` 並掛載 `createAdapter(pubClient, subClient)`。
- **優雅關機順序**（`SocketService.onModuleDestroy`）：
  1. 先 `await this.io.close()`（停止收發事件並關閉連線）。
  2. 再 `await Promise.all([pubClient.quit(), subClient.quit()])`（防止關機時殘留 Redis open handle 或觸發已關閉連線錯誤）。

---

## 4. 跨實例 Socket 撤銷與握手零競態（Q7、Q10）

### 4.1 登出單一裝置（`disconnectFamily`）

- 維持 `this.io?.in(this.getFamilyRoom(familyId)).disconnectSockets(true)`。
- 掛載 `@socket.io/redis-adapter` 後，room 層級的 `disconnectSockets(true)` 會自動透過 Redis 廣播到所有 API instance 生效。

### 4.2 重設密碼全裝置撤銷（`disconnectUser`）

依 [忘記密碼規格 §3.4](../features/forgot-password.md#3-帳號鎖與全裝置撤銷)，握手通過初次驗證後、進入 `connection` 加入 `user:{userId}` room 前存在競態視窗，僅靠 `io.in('user:xxx').disconnectSockets(true)` 無法掃到握手進行中的連線。

多實例設計：

1. **各實例保留本機 `socketsByUser` 追蹤**（在 `authenticateAndTrackSocket` 中先登記，再執行二次驗證）。
2. **定義強型別 `InterServerEvents`**（取代 `DefaultEventsMap`）：
   ```ts
   interface InterServerEvents {
     'auth:disconnectUser': (userId: string, ack: (ok: true) => void) => void;
   }
   ```
3. **監聽跨實例指令**：`SocketService.initialize` 註冊 `this.io.on('auth:disconnectUser', (userId, ack) => { this.disconnectUserLocal(userId); ack(true); })`。
4. **`async disconnectUser(userId: string): Promise<void>` 執行流程**：
   - 先執行本機 `this.disconnectUserLocal(userId)`（涵蓋本機已連線與握手中的 socket）。
   - 若已掛載 `this.io`，以 `this.io.serverSideEmitWithAck('auth:disconnectUser', userId)` 通知其他所有實例各自執行 `disconnectUserLocal(userId)` 並等待 ack；逾時上限於 `createAdapter(pubClient, subClient, { requestsTimeout: 1_000 })` 設定（單一實例執行時，Redis Adapter 透過 `PUBSUB NUMSUB` 得知無其他節點會立即回傳空陣列，不阻塞）。
5. **跨實例零競態保證**：
   - `AuthService.resetPassword` 在跨實例帳號鎖內**先**完成 Redis `revokeAllForUser(userId)`，**再**呼叫 `await this.socketService.disconnectUser(userId)`。
   - 若其他實例上正在握手的連線 `S` 的二次驗證發生在撤銷後 → 直接被拒絕；若發生在撤銷前 → `S` 必然已在該實例的 `socketsByUser` 中，廣播到達時必定被斷開。
6. **容錯邊界（Q10）**：
   - 跨實例 ack 等待上限為 **1000ms**。
   - 無論是 1000ms 逾時，或發送跨實例廣播時發生 Redis 錯誤，一律以專用 `LOG_EVENTS.socketDisconnectUserBroadcastFailed` 記錄 `warn` log，**不中止密碼更新**（此時 Redis Session 已全數清除，舊裝置已無法通過任何新驗證）。

---

## 5. 跨實例帳號鎖（Q8）

將 [auth.service.ts](../../backend/src/modules/auth/auth.service.ts) 原本的進程內 `Set<string>` 替換為既有的 `RedisLockService.withLock`：

- **Key**：沿用已預留的 `redisKeys.authAccountLock(userId)`（`lock:auth:account:${userId}`）。
- **參數**：
  - `ttlMs = 10_000`（10 秒；bcrypt 仍在取鎖前計算，鎖內僅包含 Redis 撤銷、最多 1 秒的跨台斷線與單筆 SQL，10 秒留足餘裕且 crash 時影響可控）。
  - `retry = { waitMs: 2_000, retryIntervalMs: 50 }`（沿用原規格 2 秒等待上限）。
- **失敗語意**：
  - 等待逾時未取得鎖（`acquired === false`）→ 維持回傳 `503`（`帳號處理中，請稍後再試`）。
  - Redis 故障拋錯 → **fail-closed**，不跳過鎖繼續簽發 Session 或更新密碼。

---

## 6. 前端傳輸策略與多實例事件順序（Q3）

### 6.1 純 WebSocket 連線（Q3）

- 前端 [frontend/src/services/socket.ts](../../frontend/src/services/socket.ts) 建立 Socket.IO client 時明確設定 `transports: ['websocket']`。
- **理由**：跳過 Engine.IO 預設的 HTTP long-polling 握手階段，單一 TCP 連線升級為 WebSocket 後即固定黏在同一台 API instance，Nginx 可直接使用標準 round-robin，避免 polling 階段跨台出現 `400 Session ID unknown`，也不需在 Cloudflare 後方維護 Sticky Session。

### 6.2 多實例下 Board 事件順序說明

- 在 [Board 規格 §8.2](../features/board.md#82-卡片拖曳鎖) 中，單實例下 `board:cardMoved` 一定早於 `board:cardDragEnded` 送達其他連線。
- 多實例下，HTTP `PATCH /board/moveCard` 可能落在 Instance 2（經 Redis Pub/Sub 廣播 `board:cardMoved`），而拖曳者的 `card:dragEnd` 直接送往其 WebSocket 所在的 Instance 1，兩則廣播到達其他瀏覽器的順序可能相差數毫秒反轉。
- **影響評估**：不影響資料一致性（前端仍依 `boardRevision` 套用 `board:cardMoved`），僅可能讓其他人的卡片把手提早數毫秒恢復可用。

---

## 7. Migration 解耦與本機多實例驗證環境（Q9、Q11）

### 7.1 Prisma Migration 解耦（Q9）

- [backend/Dockerfile](../../backend/Dockerfile) 的 `CMD` 改為純粹啟動 Node API（`CMD ["node", "backend/dist/src/main.js"]`），不再於每次容器啟動時執行 `prisma migrate deploy`。
- [.github/workflows/cd.yml](../../.github/workflows/cd.yml) 部署流程改為：
  1. `docker compose pull`
  2. 先以一次性容器執行 migration：`docker compose run --rm --no-deps backend sh -c "cd backend && npx --no prisma migrate deploy"`（確保 postgres healthy）
  3. 再執行 `docker compose up -d` 啟動服務。

### 7.2 本機雙實例 Docker Compose（Q11）

- 新增獨立的 **`compose.multi.yml`** 與 **`frontend/nginx.multi.conf`**，不影響既有的 `compose.yml`（本機開發）與 `compose.prod.yml`（正式部署）。
- 拓撲：`nginx`（`frontend` image 掛載 `nginx.multi.conf`）→ `upstream backend_pool`（`backend-1:4001`、`backend-2:4001`）+ `worker` + `migrate`（一次性 migration 服務，`backend-1`／`backend-2` 以 `condition: service_completed_successfully` 等待）+ `postgres` + `redis`。
- `nginx.multi.conf` 額外加上 `add_header X-Upstream-Addr $upstream_addr always;` 供開發者於瀏覽器 DevTools Network 直接觀測負載平衡落點。

---

## 8. 驗證策略與測試矩陣（Q13）

### 8.1 既有測試同步

- 更新 `socket.service.spec.ts`（涵蓋 Redis Adapter 掛載、fail-fast、優雅關閉順序、`disconnectUser` 跨台 ack 與逾時／失敗容錯）。
- 更新 `auth.service.spec.ts`（涵蓋 `RedisLockService.withLock` 參數、逾時 503 與 fail-closed）。
- 更新 `socket.e2e.spec.ts`（配合 `await socketService.initialize(...)`）。
- 確認前端 `socket.spec.ts` 與 `vue-tsc` 通過。

### 8.2 新增雙實例自動化 E2E（`backend/test/multiInstance.e2e.spec.ts`）

在同一測試檔內啟動兩個獨立 NestJS 實例 **`appA`**（`listen(0)`）與 **`appB`**（`listen(0)`），共用隔離 PostgreSQL 與 Redis，驗證以下 5 組跨台場景：

1. **Board 跨台廣播**：Client 連 `appA`，HTTP `updateCard`／`moveCard` 打 `appB` → `appA` 收到即時事件且 `boardRevision` 連續。
2. **卡片拖曳鎖跨台互斥與廣播**：`appA` 取鎖 → `appB` 收到 `board:cardDragStarted` 且同卡搶鎖回 `locked`；`appA` 斷線 → `appB` 收到 `board:cardDragEnded`。
3. **Notification & Workspace 異動跨台推播**：邀請與接受邀請打在 `appB`，連在 `appA` 的受邀者與既有成員皆收到事件。
4. **輪轉後登出跨台斷線（§7.2）**：Socket 連在 `appA`，HTTP 輪轉與 `POST /auth/logout` 打到 `appB` → `appA` 上的連線被斷開，且另一組登入家族不受影響。
5. **忘記密碼跨台全裝置撤銷 + 跨台帳號鎖**：
   - Socket 連在 `appA`（含 1 條停在初次驗證後的握手連線），`POST /auth/reset-password` 打到 `appB` → `appA` 既有連線被斷開、進行中握手被二次驗證拒絕。
   - `appA` 登入通過 bcrypt 後等待帳號鎖，同時 `appB` 持鎖重設密碼 → `appA` 拿到鎖後重查 hash 不符回 `401`；另驗證另一台持鎖超過 2 秒時等待方回 `503`。

---

## 9. 實作步驟與驗收紀錄

| 步驟 | 內容 | 狀態 |
| --- | --- | --- |
| Step 1 | 安裝 `@socket.io/redis-adapter`，於 `RedisService` 新增 Adapter 專用 `pubClient`／`subClient` 建立方法（[redis.service.ts](../../backend/src/infrastructure/redis/redis.service.ts)） | ✅ |
| Step 2 | `SocketService` 掛載 Redis Adapter、實作跨實例 `disconnectUser`（`InterServerEvents` + `serverSideEmitWithAck` + `requestsTimeout: 1_000` 與 `LOG_EVENTS.socketDisconnectUserBroadcastFailed`）、更新 `main.ts`、`auth.service.ts` 與 `socket.service.spec.ts`（+6 測試） | ✅ |
| Step 3 | `AuthService.withAccountLock` 改用 `RedisLockService.withLock`（10s TTL / 2s 等待 / 50ms 重試）並更新 `auth.service.spec.ts`（+3 測試） | ✅ |
| Step 4 | 前端 [socket.ts](../../frontend/src/services/socket.ts) 固定 `transports: ['websocket']`，並於 `socket.spec.ts` 補上驗證（22/22 通過、`vue-tsc --build` 與 ESLint 通過） | ✅ |
| Step 5 | 更新 `socket.e2e.spec.ts` 並新增雙實例 [multiInstance.e2e.spec.ts](../../backend/test/multiInstance.e2e.spec.ts)（8 個案例覆蓋 5 大跨台場景） | ✅ |
| Step 6 | `backend/Dockerfile` 與 `.github/workflows/cd.yml` 解耦 migration；新增 [compose.multi.yml](../../compose.multi.yml) 與 [nginx.multi.conf](../../frontend/nginx.multi.conf) 並於本機雙容器實測啟動 | ✅ |
| Step 7 | 回填本文件實作與驗收紀錄，同步更新 `socketio-auth.md`、`forgot-password.md`、`board.md` 與 `progress.md` | ✅ |

### 9.1 驗證紀錄（2026-12-09）

- **後端完整單元測試**（`backend/` Jest）：50 suites 通過、2 skipped；617 tests 通過、2 skipped（含 `socket.service.spec.ts` 新增 6 案、`auth.service.spec.ts` 新增 3 案）；`tsc --noEmit` 與相關檔案 ESLint 通過。
- **後端完整隔離 E2E**（`node scripts/runBackend.e2e.mjs`）：12 / 12 suites、117 / 117 tests 通過，無 open handle 警告；其中 `multiInstance.e2e.spec.ts` 8 個案例完整覆蓋 5 組雙實例場景（Board 跨台更新／搬移與連續 `boardRevision`、跨台卡片拖曳鎖與斷線釋放、跨台邀請通知與工作區成員異動、跨台輪轉後登出 §7.2、跨台忘記密碼斷線與握手競態、跨台帳號鎖互斥與 503 逾時）。
- **前端驗證**：`socket.spec.ts` 22 / 22 通過、`vue-tsc --build` 與 ESLint 通過。
- **本機雙容器 Docker Compose 驗證**（`compose.multi.yml`）：7 個服務（`migrate` Exited 0，`frontend`、`backend-1`、`backend-2`、`worker`、`postgres`、`redis` 皆正常啟動）；Chrome DevTools Network 確認兩次 WebSocket 連線（`ws://localhost:8080/socket.io/?EIO=4&transport=websocket`，`101 Switching Protocols`）分別經 Nginx 路由至兩個不同後端容器（`x-upstream-addr: 192.168.16.4:4001` 與 `192.168.16.6:4001`）。
