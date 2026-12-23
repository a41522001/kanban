# Socket.IO 驗證與事件契約計畫

## 1. 目標

- Socket.IO 與 HTTP API 共用同一套 Session 身分來源。
- 伺服器不得信任 client 傳入的 userId、角色或資源擁有者資訊。
- 每個事件都有清楚的 payload、ack、權限檢查與錯誤格式。
- 支援斷線重連、Session 過期與狀態恢復。

## 2. 連線驗證流程

1. 前端建立 Socket.IO connection，瀏覽器自動帶上 Session Cookie。
2. Socket.IO middleware 讀取 handshake headers 中的 Cookie。
3. 解析 Session ID，透過不執行輪轉的 `SessionService.authenticateSocketSession()` 驗證 Redis Session。
4. 驗證成功後，把 userId 與握手時的原始 Session ID 寫入 socket.data，並加入對應的 user 與 Session room。
5. 驗證失敗時拒絕連線；穩定的 error code 與前端 `connect_error` 處理仍待補。

建議型別：

```ts
type SocketData = {
  userId: string;
  session: string;
};
```

禁止從事件 payload 接受 userId 作為操作身分。事件內一律使用 socket.data.userId。

2026-09-25 核對：`SocketService` 已改用 `authenticateSocketSession()`，握手不會觸發輪轉，也不會產生無法回寫瀏覽器的 Session ID。連線依驗證結果加入 `user:{userId}` 與 `family:{familyId}` room；登出斷開後者（2026-11-06 起，見 7.2）。Client 不提供 userId，也不能自行選擇 user room。Workspace View 另以 `workspace:into`／`workspace:leave` 管理 Workspace room，加入前由 server 驗證 membership 與 archivedAt。前端 `connect_error`、Origin 的真實驗證與完整 lifecycle tests 也尚未完成。

## 3. Cookie、CORS 與 Origin

- 前端 Socket.IO client 啟用 withCredentials。
- Backend Socket.IO CORS 只允許設定檔內的 frontend origin。
- Production Cookie 使用 HttpOnly、Secure，以及符合部署方式的 SameSite。
- 若 frontend 與 API 跨站，必須重新評估 SameSite=None、Secure 與 CSRF 防護。
- 不允許使用星號 origin 搭配 credentials。

## 4. 事件與 Ack 契約

每個會修改資料的事件都應回傳 ack，讓前端知道操作是否已提交，而不是只等待 broadcast。

```ts
type SocketAck<T> =
  | { success: true; data: T }
  | {
      success: false;
      error: {
        code: string;
        message: string;
        fields?: Record<string, unknown>;
      };
    };
```

建議 error code：

- SOCKET_UNAUTHORIZED
- SESSION_EXPIRED
- VALIDATION_FAILED
- RESOURCE_NOT_FOUND
- FORBIDDEN
- VERSION_CONFLICT
- INTERNAL_ERROR

前端邏輯只依賴 code，不應解析 message。

### 4.1 欄位管理與封存還原（規劃）

沿用 [Board §7](../features/board.md) 的同步流程。修改走 [HTTP](../reference/http-api.md#board-欄位管理與封存還原規劃)，成功提交交易後才向 `project:{projectId}` 廣播，包含發起分頁。每次實際異動只發一個事件，共同帶 `projectId` 和字串 `boardRevision`。交易失敗或沒有實際異動時不廣播。編輯欄位的 `changed` 只供後端判斷是否廣播，HTTP 回應和事件都不帶這個欄位。

| 事件 | 交付 | 看板套用方式 |
| --- | --- | --- |
| `board:columnCreated` | 沿用，F-1 已補欄位版本 | 追加新欄。僅發起 HTTP 的分頁捲到新欄，不能用使用者 ID 判斷。 |
| `board:columnUpdated` | F-4 已接上 | 依 ID 合併名稱、色票和版本，保留原位置與卡片。找不到該欄時背景重載。 |
| `board:columnArchived` | G-3 已接上廣播與接收 | 帶 `projectId`、`columnId`、`changed: true` 和字串 `boardRevision`。依 ID 移除整欄，不傳卡片清單，也不逐張發卡片封存事件。 |
| `board:cardArchived` | I 已驗收 | 帶 `projectId`、`cardId`、`columnId`、`changed: true` 和字串 `boardRevision`。重複封存不廣播。 |
| `board:columnRestored` | H-3 已接上廣播與接收 | 帶 `projectId`、`changed: true`、`boardRevision` 和完整 `column`，含版本與可見卡片。追加到最右側，不逐張廣播卡片。 |
| `board:cardRestored` | H-3 已接上廣播與接收 | 帶 `projectId`、`changed: true`、`boardRevision` 和完整 `card`。依 `columnId`、`position` 放回原欄最下方，找不到原欄時背景重載。 |

- HTTP 與事件共用 `boardSync`。同一 revision 只套用一次，漏號時背景重載。載入或拖曳期間先排隊，結束後按 revision 處理。重複請求回傳的目前 revision 不能當作新事件跳過中間異動。
- Project room 包含 VIEWER，只傳看板更新所需資料。封存清單由有權限的分頁另走 HTTP 查詢。Sheet 開啟時，相關異動觸發背景更新，涵蓋目前已載入範圍並保留搜尋與捲動位置。關閉時等下次開啟再查。
- 斷線期間保留 HTTP 操作，重連後重新加入 room，背景更新看板與已開啟的封存清單。事件與重新載入都要依 [Board §10.4](../features/board.md#104-多人操作與草稿) 保護未儲存的內容。
- 收到 `project:roleChanged` 降為 VIEWER 時停止編輯、關閉 Sheet 並重載唯讀看板。收到 `project:memberRemoved` 時離開專案、提示並返回工作區。權限變更前送出的清單回應不得重新顯示封存資料。

## 5. Room 與權限

- 通知使用 `user:{userId}` room；room 名稱只在 server 端由已驗證的 `socket.data.userId` 組成。
- 每條連線另加入 `family:{familyId}` room。`familyId` 代表一次裝置登入，輪轉前後不變，登出時用它斷開這次登入的所有 Socket（含輪轉前建立的連線），不影響同一使用者的其他裝置。room 名稱不含原始 Session ID 或其 hash。
- Workspace 使用 `workspace:{workspaceId}` room。Client 只能提出 `workspace:into`／`workspace:leave`，Server 在加入前透過 `WorkspacesService.findMembership()` 驗證 userId 對應的有效 WorkspaceMember 與 archivedAt；client 不可自行選擇 user room。
- 加入前的成員資格查詢是非同步的，期間可能收到 leave 或下一個 into（快速切換）。Server 以 `socket.data.targetWorkspaceId` 記錄這條連線目前要進入的 Workspace：`workspace:into` 在查詢**前**寫入；`workspace:leave` 只在 id 相同時清除；查詢完成後只有 `targetWorkspaceId` 仍等於這次的 id 才 join，否則放棄（2026-11-06，`socket.service.spec.ts` 以手動控制查詢完成順序驗證）。project room 沿用同一做法。
- `workspace:memberChanged` 只傳 `{ workspaceId }` 作為 invalidation signal；目前 Workspace View 收到後重新呼叫成員清單 API。
- Project Board room 命名統一為 `project:{projectId}`；Project 是 Board aggregate root，沒有 Board ID。
- 加入 project room 前，以 `projectId` 確認使用者是該 Project 的有效成員（含 VIEWER），Project 與 Workspace 皆未封存。
- 不能只依賴已加入 room 來授權修改。依 [Board 規格](../features/board.md) §7.2（2026-11-06 確認），Board 的修改走 HTTP，由 HTTP 端點逐次檢查權限，Socket 只負責廣播；若日後改用 Socket 指令，每一個指令都必須再次確認資源權限。
- 離開 `/projects/:projectId` 的 `ProjectView` 時主動 leave 目前 Project room；disconnect 時由 Socket.IO 自動清除連線 room。project room 已於 Board 階段 C 實作（2026-11-06）。
- 成功寫入 DB 並 commit 後，才向 room broadcast domain event。

## 6. 重連與資料恢復

Socket.IO 自動重連只代表傳輸層恢復，不代表 client 狀態一定完整。

建議流程：

1. reconnect 後重新驗證 Session。
2. 重新授權並加入目前 `project:{projectId}` room。
3. 前端比對 `boardRevision`：發現跳號或剛重連，就重新載入整個看板（[Board 規格](../features/board.md) §7）。

第一版可採簡化方案：任何重連成功都重新查詢目前 Board snapshot；資料量變大後再導入 event replay。

目前實作（2026-11-06，Workspace room）：

- `services/socket.ts` 記住目前的 `currentWorkspaceId`，每次 `connect` 事件（含自動重連）補送 `workspace:into`。
- `onReconnected`／`offReconnected`：只在第二次以後的 `connect` 呼叫，供頁面重新載入錯過的資料；WorkspaceView 用它重新載入成員清單。
- `disconnect()`（登出、Session 過期）清除 `currentWorkspaceId` 並重設「是否連過」，下一個帳號的第一次連線不會被當成重連。
- `project:{projectId}` room（2026-11-06，Board C-1）沿用同一套做法：`currentProjectId` 重連補送，`ProjectView` 以 `onReconnected` 背景重新載入看板；看板事件的處理見 [Board 規格](../features/board.md) §7.3。

## 7. Session 過期與登出

- Session 過期：目前只在握手時拒絕新連線；已建立的連線不會因 Redis TTL 到期而自動斷開或重新驗證。
- 使用者登出：`SessionService.revokeSession()` 撤銷 Cookie 指向的 Session 與其 Previous Grace，回傳 `familyId`；`AuthService.logout()` 再以 `SocketService.disconnectFamily(familyId)` 斷開同一次登入的所有 Socket（詳見 7.2）。
- 若暫時無法維護 Session 到 socketId 的索引，至少讓後續事件重新檢查 Session；安全性較高但 Redis 查詢較多。
- HTTP Session 輪轉後，舊 Session 會保留固定 20 秒 Grace，供已送出的並行請求完成；不能描述成「立即失效」。
- 已建立的 Socket 不會因瀏覽器 Cookie 更新而自動改變 `socket.data`，也不會在每個 event 自動重新握手。敏感 command 是否重新驗證 Session、何時要求 reconnect，必須明確實作。

### 7.1 Socket handshake 不輪轉（已實作）

Socket middleware 使用 `authenticateSocketSession()` 查詢 Current 或 Grace Session，只回傳 `userId` 與 `familyId`，不呼叫輪轉；正常 HTTP request 仍由 Guard 執行輪轉並透過 `Set-Cookie` 回傳新 Session ID。這解決了「Socket 握手輪轉成功，卻無法把新 Cookie 傳給瀏覽器」的問題。SessionService 已有對應 unit tests；真實 Socket.IO lifecycle 仍待測。

### 7.2 輪轉後登出漏斷既有 Socket（2026-09-25 發現，2026-11-06 修正 1、2）

**已修正（2026-11-06）**

- 修復步驟 1：Socket 改加入 `family:{familyId}` room；`revokeSession()` 回傳 `familyId`，`logout()` 呼叫 `disconnectFamily(familyId)`。輪轉前後建立的 Socket 都在同一個 room。
- 修復步驟 2：`REVOKE_SESSION_SCRIPT` 先 `HGET previousSessionIdHash`，再於同一個 Lua script 內刪除 Current、Previous Grace 與 ZSET member。
- 驗證：socket／session／auth 單元測試；revoke script 以暫時 spec 對本機 Redis 驗證「建立 A → 輪轉成 B → 以 B 登出，A、B 皆刪除；未輪轉的另一台裝置不受影響」（該 spec 未保留，因 `pnpm test` 不依賴 Redis）。

**尚未處理**

- 修復步驟 3（握手驗證與加入 room 之間的競態）。步驟 4 已由 `test/socket.e2e.spec.ts` 以真實 client 驗證（2026-11-09）。
- 若登出請求帶的是 Grace Session A（輪轉後 20 秒內，並行請求仍帶舊 Cookie）：A 沒有指向 B 的欄位，只會刪除 A，B 會保留到自然過期；Socket 仍會因相同 `familyId` 被斷開，回應也會清除 Cookie。
- 已建立的 Socket 不會因 Session 自然過期而斷開（見本節開頭）。

以下為原始問題描述（修正前）：

修正前 Socket room 以握手時的原始 Session ID 命名，HTTP 輪轉會改變 Cookie，卻不會搬移已連線的 Socket：

1. Socket 帶 Session **A** 連線並加入 `session:A`。
2. HTTP Guard 將 A 輪轉成 **B**，以 `Set-Cookie` 更新瀏覽器；Socket 仍在 `session:A`。
3. 瀏覽器帶 B 登出；`AuthService.logout()` 撤銷 B，`SocketService.disconnectSession(B)` 只斷開 `session:B`。
4. 後端的 `disconnectSession(B)` 不會命中原有 Socket；若前端沒有主動斷線，它可能繼續連線。A 的 Grace Session 在 Redis 到期後，已連線的 Socket 仍不會自動重新驗證。

現行 `session.revokeSession.lua` 只刪除傳入的 Current Session key，沒有一併刪除它記錄的 `previousSessionIdHash`。因此若在輪轉後 20 秒 Grace 期間登出 B，持有 A 的 client 在剩餘 Grace 時間內仍可能通過 HTTP 或 Socket 握手驗證；到期後新握手會失敗，既有 Socket 則可能繼續連線。

目前既有 Socket 可繼續收到 `notification:created`、`workspace:memberChanged`，也可處理 `demo:echo`；`workspace:into` 會檢查 Workspace membership，但不重新檢查 Session。現階段沒有透過 Socket 寫入 Board 的事件。受 SessionGuard 保護、使用已撤銷 B 的 HTTP 請求會被拒絕；若拖曳寫入走這類 HTTP API，此 Socket room 問題不阻擋開發。註冊驗證信與此流程無關。若未來讓 Socket event 直接修改 Board，必須先處理 Session 失效與逐事件授權。

修復步驟（1、2 已完成）：

1. 以同一登入家族穩定不變的 `familyId` 定位 room；`authenticateSocketSession()` 提供 familyId，登出撤銷後斷開同一 family 的 Socket。不要用 `userId` room 斷線，以免影響其他裝置。
2. 撤銷 Current Session 時，以 Redis 原子操作同步刪除其 previous Grace Session，避免 A 在 Grace 期間重新通過驗證。
3. 處理握手驗證與加入 room 之間的競態：加入 room 後重新確認 Session 仍有效，初始化失敗時斷線並處理錯誤。
4. 用真實 Socket.IO client 驗證「A 連線 → HTTP 輪轉成 B → B 登出 → A 的連線斷開且 A/B 都不能重新連線」，並確認同一使用者的另一個登入家族不受影響。

2026-12-09 已導入 `@socket.io/redis-adapter`（[Multi-Instance 規格](multi-instance.md)）：room 廣播與 `disconnectFamily` 自動跨實例生效，重設密碼的 `disconnectUser` 另透過 `serverSideEmitWithAck('auth:disconnectUser')` 通知所有實例斷開各自記憶體中的 `socketsByUser`（含握手進行中的連線）。

## 8. Logging

應記錄：

- socket connected、disconnected、join room、leave room
- event name、requestId 或 commandId、projectId、duration、result code
- authentication 或 authorization failure

不得記錄：

- Cookie、Session ID、password、完整 access token
- 完整事件 payload 中的敏感文字

## 9. 測試矩陣

### Connection middleware

- 無 Cookie 時拒絕連線。
- Session 不存在或過期時拒絕連線。
- Session 正常時寫入 socket.data.userId。
- 非允許的 Origin 無法連線。

### Room 與權限

- Project member 可加入該 Project 的 `project:{projectId}` room。
- 非 Project member 無法加入 room。
- Workspace member 可加入未封存 Workspace room；非成員或已封存 Workspace 不可加入。
- 查詢成員資格期間 leave 或切換到其他 Workspace，查詢完成後不加入舊的 room（單元測試涵蓋兩種完成順序；E2E 以真實 client 驗證最終只在 B，但無法保證每次都觸發競速）。
- Viewer 無法修改卡片。
- 已被移除的成員，即使仍在 room，也無法執行下一個 mutation。

### Event 行為

- 成功時 ack 後產生正確 broadcast。
- validation、forbidden、conflict 回傳穩定 code。
- DB transaction 失敗時不得 broadcast。
- 重複 commandId 不會重複寫入。

### Lifecycle

- 重連後重新加入 room 並取得最新 snapshot。
- 登出後原連線無法繼續操作。
- Session 過期後前端導向登入流程。
- Handshake 遇到已到輪轉時間的 Current Session 時，不會造成「Redis 已輪轉但瀏覽器未取得新 Cookie」。
- A 連線後 HTTP 輪轉為 B，再以 B 登出時，A 的既有連線被斷開，A/B 都無法重新連線；另一個登入家族保持連線。

## 10. 完成條件

- [x] 建立 Socket authentication middleware。
- [x] socket.data 有明確型別。
- [x] Socket handshake 使用不輪轉的 Session 驗證，避免產生無法回寫的 Cookie。
- [x] HTTP 輪轉後登出可斷開同一登入家族的舊 Socket，並同步撤銷 Previous Grace Session（7.2，2026-11-06；2026-11-09 真實 client E2E 驗證）。
- [x] 定義目前 client/server event map（echo、notification、Workspace room into／leave／memberChanged）；mutation ack 型別仍待 Board command 階段補上。
- [x] Workspace room subscribe 前驗證 membership 與 archivedAt，接受邀請 commit 後 broadcast `workspace:memberChanged`。
- [ ] join room 與每個 mutation 都有 authorization。
- [ ] 統一 Socket error code 與前端 `connect_error` 處理。
- [ ] 建立 reconnect recovery 流程。
- [ ] connection、permission、event、reconnect 測試通過。2026-11-09 `test/socket.e2e.spec.ts`（14 tests，真實 `socket.io-client`）涵蓋：handshake（無／無效 Cookie 拒絕、user／family room、room 名稱不含原始 Session ID）、project／workspace room 權限、快速切換、看板事件廣播（含發送者、跨專案隔離、leave 後不收、409 不廣播）、7.2 輪轉後登出。2026-12-09 新增 `test/multiInstance.e2e.spec.ts`（8 tests，雙 NestJS 實例 + 真實 Redis Adapter）補齊多 instance 驗證。尚缺：reconnect（目前由前端 unit test 與 Chrome 手動驗證）、Origin。
