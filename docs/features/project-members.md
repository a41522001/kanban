# Project 成員管理（修改角色、移除成員、離開專案）

日期：2026-12-11。狀態：已完成（前後端與多實例 E2E 驗證通過）。

本規格涵蓋單一 Project 內的成員權限調整、移除其他成員、成員自行離開專案，以及對應的 Multi-Instance Socket.IO 驅逐與即時同步。Workspace 成員移除與 Workspace `OWNER` 跨權接管專案不在此階段範圍內（見 §1）。

---

## 1. 範圍與分工（Q1、Q4、Q6、Q11）

| 項目 | 本階段範圍 | 說明 |
| --- | --- | --- |
| 修改專案成員角色 | ✅ | `PATCH /project/updateMemberRole`，可調為 `OWNER`／`EDITOR`／`VIEWER` |
| 移除專案成員 | ✅ | `POST /project/removeMember`，由 Project `OWNER` 移除其他成員 |
| 自行離開專案 | ✅ | `POST /project/leave`，非最後一位 `OWNER` 的成員皆可主動離開 |
| 跨實例 Socket 驅逐與即時同步 | ✅ | 透過 `@socket.io/redis-adapter` 與 `serverSideEmitWithAck` 支援 Multi-Instance |
| 補齊既有權限與契約缺口 | ✅ | `ProjectListItemDto.currentUserRole`、`ProjectMemberDto.isCurrentUser`、`GET /project/:projectId/members` 補 `workspaceArchivedAt` 與 `ResourceNotFound (3001)`、`WorkspaceView` 改用 Project `OWNER` 判斷 |
| 資料庫通知（`Notification`） | ❌ 延後 | 本階段不動 Prisma schema／migration，僅透過 Socket 事件與前端 Toast 提示 |
| Workspace 成員移除／角色修改 | ❌ 延後 | 需連動處理跨 Project 清理與孤兒專案接管，另開批次處理 |
| Figma Plugin／`design/*.svg` 正式稿 | ❌ 延後 | 比照 Project pin 輕量流程，本階段不更動 `figma-plugin` |

---

## 2. 領域規則與不變量（Q2、Q7、Q12）

1. **多位 `OWNER` 平權模型**：
   - 一個活躍 Project 允許有 **1 至多位 `OWNER`**，所有 `OWNER` 權限相同（不對 `createdById` 設額外特權）。
   - **核心不變量**：任何修改角色、移除或離開操作完成後，該專案都必須滿足 `ownerCount >= 1`。不允許出現 0 位 `OWNER` 的專案，也不做「自動隨機／依加入時間繼承 `OWNER`」。
2. **新增成員維持最小權限**：
   - 既有 `POST /project/addMember` 維持只能指派 `EDITOR` 或 `VIEWER`；要提升為 `OWNER` 必須先加入專案，再由 `OWNER` 透過 `PATCH /project/updateMemberRole` 刻意提升。
3. **管理操作只管其他成員；退出統一走離開專案**：
   - `updateMemberRole` 與 `removeMember` **禁止對自己操作**（不能在管理清單改自己角色或移除自己），違規回 `400 / RequestError (4000)`。
   - 本人要退出專案（包含 `ownerCount >= 2` 的 `OWNER`），一律呼叫 `POST /project/leave`。
4. **操作者與 Workspace 有效性檢查**：
   - `updateMemberRole`、`removeMember`：操作者必須同時滿足「是未封存 Project 的 `OWNER`」且「仍是該未封存 Workspace 的有效成員」；否則回 `403 / RequestError (4000)`。
   - `leave`：操作者必須是該未封存 Project 且未封存 Workspace 的現任成員；否則回 `404 / ResourceNotFound (3001)`。
5. **只暴露 `memberId`，不暴露內部 `userId`**：
   - 所有公開 HTTP／Socket contract 與 DTO 皆以 `ProjectMember.id`（`memberId`）識別目標成員，絕不對外回傳或接收 `User.id`。

---

## 3. HTTP API 與契約（Q6、Q8、Q13）

### 3.1 既有契約與行為補強

| 項目 | 變更內容 |
| --- | --- |
| `ProjectListItemDto` | 新增 `currentUserRole: ProjectRole`（`GET /project/:workspaceId` 的 repository 查詢補 select `role`） |
| `ProjectMemberDto` | 新增 `isCurrentUser: boolean`（`GET /project/:projectId/members` 的 repository 查詢補 select `userId`，於 service 比對 `row.userId === userId` 轉換，不回傳 `userId`；依 `joinedAt ASC, id ASC` 穩定排序） |
| `GET /project/:projectId/members` | 補上 `workspaceArchivedAt !== null` 檢查；非成員、Project 或 Workspace 已封存一律拋出 `AppException(404, ApiCode.ResourceNotFound)`（不再拋一般 `NotFoundException`） |
| `ApiCode` | 新增 `ProjectLastOwnerConflict = 8001` |

### 3.2 新增端點（全部掛載 `@Controller('project')` 與 `@UseGuards(SessionGuard)`）

#### 1) 修改專案成員角色：`PATCH /project/updateMemberRole`

- **Request Body**（`UpdateProjectMemberRoleDto`）：
  ```ts
  { projectId: string (UUID v4); memberId: string (UUID v4); role: 'OWNER' | 'EDITOR' | 'VIEWER' }
  ```
- **Response（200 OK）**：`ApiResult<UpdateProjectMemberRoleResult>` → `data: { memberId: string; role: ProjectRole }`
- **規則與錯誤碼**：
  - 操作者非未封存 Project 之 `OWNER`，或已非未封存 Workspace 有效成員 → `403 / RequestError (4000)`
  - 目標 `memberId` 不存在或不屬於該 `projectId` → `404 / ResourceNotFound (3001)`
  - 目標是操作者本人（`target.userId === operatorId`）→ `400 / RequestError (4000)`
  - 目標目前角色與新角色相同 → **冪等成功**，直接回 `200` + `{ memberId, role }`，**不**推播 Socket 事件
  - 目標原為 `OWNER`、新角色為 `EDITOR`／`VIEWER`：於 Transaction 內鎖住 `projects` 列並檢查 `ownerCount > 1`；若只剩最後 1 位 `OWNER` → `409 / ProjectLastOwnerConflict (8001)`

#### 2) 移除專案成員：`POST /project/removeMember`

- **Request Body**（`RemoveProjectMemberDto`）：
  ```ts
  { projectId: string (UUID v4); memberId: string (UUID v4) }
  ```
- **Response（200 OK）**：`ApiResult<null>`（`@HttpCode(HttpStatus.OK)`）
- **規則與錯誤碼**：
  - 操作者非未封存 Project 之 `OWNER`，或已非未封存 Workspace 有效成員 → `403 / RequestError (4000)`
  - 目標 `memberId` 不存在或不屬於該 `projectId` → `404 / ResourceNotFound (3001)`
  - 目標是操作者本人（`target.userId === operatorId`）→ `400 / RequestError (4000)`
  - 目標為 `OWNER` 時於 Transaction 內鎖住 `projects` 列並檢查 `ownerCount > 1`；若只剩最後 1 位 `OWNER` → `409 / ProjectLastOwnerConflict (8001)`（防兩位 `OWNER` 併發互刪）

#### 3) 自行離開專案：`POST /project/leave`

- **Request Body**（`LeaveProjectDto`）：
  ```ts
  { projectId: string (UUID v4) }
  ```
- **Response（200 OK）**：`ApiResult<null>`（`@HttpCode(HttpStatus.OK)`）
- **規則與錯誤碼**：
  - 使用者非該 Project 成員，或 Project／Workspace 已封存 → `404 / ResourceNotFound (3001)`
  - 使用者為 `OWNER` 時於 Transaction 內鎖住 `projects` 列並檢查 `ownerCount > 1`；若只剩最後 1 位 `OWNER` → `409 / ProjectLastOwnerConflict (8001)`

---

## 4. 併發控制與資料庫 Transaction

為了擋住「兩位 `OWNER` 同時互相降級／移除」或「最後一位 `OWNER` 離開同時被降級」的競態，三個會影響 `ownerCount` 的操作都在同一個 `prisma.$transaction` 內以 **專案列悲觀鎖** 序列化：

```sql
SELECT id FROM projects WHERE id = $1::uuid AND archived_at IS NULL FOR UPDATE
```

Transaction 內步驟（以移除／離開／降級 `OWNER` 為例）：
1. 呼叫 `lockProjectRow(projectId, tx)` 取得該 Project 的行鎖（確認 Project 存在且未封存）。
2. 在鎖內重新查詢目標 `ProjectMember`（以及必要時確認操作者仍是 `OWNER`，防併發同時被對方先移除或降級）。
3. 若目標原本是 `OWNER` 且本次操作會減少 `OWNER` 數量（移除、離開、或由 `OWNER` 降為 `EDITOR`/`VIEWER`）：
   - 查詢目前 `countOwners(projectId, tx)`。
   - 若 `ownerCount <= 1` → 拋出 `AppException(409, ApiCode.ProjectLastOwnerConflict)`，Transaction 自動回滾。
4. 執行 `update` 或 `delete`。
5. **待 Transaction 成功 commit 後**，才執行跨實例 Socket 驅逐／釋放鎖與事件推播（絕不在 Transaction 內 emit Socket）。

---

## 5. Multi-Instance Socket.IO 驅逐與即時事件（Q3、Q9）

### 5.1 新增 Server → Client 事件（`packages/contracts/socket.ts`）

| 事件名稱 | Payload | 推播目標 Room | 用途 |
| --- | --- | --- | --- |
| `project:memberRemoved` | `{ projectId: string; reason: 'removed' \| 'left' }` | `user:{targetUserId}` | 通知當事人所有分頁／裝置已被移出或已離開該專案 |
| `project:roleChanged` | `{ projectId: string; role: ProjectRole }` | `user:{targetUserId}` | 通知當事人所有分頁／裝置其角色已變更 |
| `project:memberChanged` | `{ projectId: string }` | `project:{projectId}` 與 `workspace:{workspaceId}` | 通知正在檢視該專案成員清單的其他成員重新載入（`WorkspaceView` 未加入 `project:` room，需靠 `workspace:` room 觸達） |

> 既有 `POST /project/addMember` 也可順手補推 `project:memberChanged`（可選），讓同工作區正在看該專案面板的其他人立即看到新成員。

### 5.2 新增 Inter-Server 事件（`@socket.io/redis-adapter`）

比照既有 `auth:disconnectUser`（[socket.service.ts](file:///d:/Personal/kanban/backend/src/modules/socket/socket.service.ts#L34-L36)），新增兩個跨實例協調事件（同樣使用 `serverSideEmitWithAck` + `1_000 ms` timeout，失敗記 `warn` log 不中斷 HTTP 回應）：

1. **`project:evictUser`（`{ userId: string; projectId: string }`）**：
   - 本地與所有遠端實例遍歷 `socketsByUser.get(userId)`：
     - 若該 socket 在 `project:{projectId}` room 或 `socket.data.targetProjectId === projectId`：
       - 若 `socket.data.targetProjectId === projectId`，清為 `null`。
       - 執行 `await socket.leave(this.getProjectRoom(projectId))`。
     - 若 `socket.data.draggingCard?.projectId === projectId`：
       - 呼叫 `releaseDraggingCard(socket)`（釋放 Redis 拖曳鎖並廣播 `board:cardDragEnded`）。
2. **`project:releaseDragLock`（`{ userId: string; projectId: string }`）**：
   - 供角色降級為 `VIEWER` 時呼叫（不踢出 `project:{projectId}` room，`VIEWER` 仍可即時觀看看板）。
   - 本地與所有遠端實例遍歷 `socketsByUser.get(userId)`：
     - 若 `socket.data.draggingCard?.projectId === projectId`，呼叫 `releaseDraggingCard(socket)` 釋放拖曳鎖並廣播 `board:cardDragEnded`。

### 5.3 Commit 後執行順序（避免競態）

- **移除成員／離開專案**：
  1. `await socketService.evictUserFromProject(targetUserId, projectId)`（確保先離開 room、清掉 `targetProjectId` 與拖曳鎖）
  2. `socketService.emitProjectMemberRemoved(targetUserId, { projectId, reason })`
  3. `socketService.emitProjectMemberChanged(projectId, workspaceId)`
- **修改角色**：
  1. 若新角色為 `VIEWER`：`await socketService.releaseUserProjectDragLock(targetUserId, projectId)`
  2. `socketService.emitProjectRoleChanged(targetUserId, { projectId, role })`
  3. `socketService.emitProjectMemberChanged(projectId, workspaceId)`

### 5.4 新增 Log Events（`backend/src/common/constants/logEvents.ts`）

- `socketProjectEvictUserBroadcastFailed: 'socket.project_evict_user.broadcast_failed'`
- `socketProjectReleaseDragLockBroadcastFailed: 'socket.project_release_drag_lock.broadcast_failed'`

---

## 6. 前端 UI 與即時同步規則（Q5、Q10、Q14、Q15）

### 6.1 `WorkspaceView` 與 `ProjectMembers` 面板（方案 B）

- **`ProjectMembers` 右側面板（與手機版展開區）**：
  - 成員清單維持唯讀：顯示頭像、顯示名稱（本人旁加「你」標籤）與角色徽章（`OWNER`／`EDITOR`／`VIEWER`）。
  - 動作區：
    - 「**管理成員**」按鈕：僅當 `selectedProject.currentUserRole === 'OWNER'` 時顯示（修正原本誤用 Workspace `canInviteMembers` 的問題）。
    - 「**進入看板**」按鈕：所有成員可見。
    - 「**離開專案**」按鈕：所有成員可見且**維持可點擊**（不依前端計算 `disabled`）；點擊後開 `AlertDialog` 二次確認，按下確認呼叫 `POST /project/leave`；若後端回 `409 / ProjectLastOwnerConflict (8001)`，關閉確認視窗並顯示錯誤 Toast「你是此專案唯一的 OWNER，請先指派其他成員為 OWNER 後才能離開」。

- **整合「管理專案成員」彈窗（由原 `ProjectAddMemberDialog` 升級／重構）**：
  - 內含兩個分頁（Segmented Tabs）：
    1. **`既有成員 (N)`**（預設開啟）：
       - 自己那一列（`isCurrentUser === true`）：顯示「你」與「目前帳號」＋唯讀角色徽章（不可改自己角色、無移除按鈕）。
       - 其他成員列：右側提供角色選擇器（`OWNER`／`EDITOR`／`VIEWER`，選取後直接送出 `PATCH /project/updateMemberRole`，請求期間該列鎖定防重複點擊，成功跳 Toast）與「移除」按鈕（點擊開啟 `AlertDialog` 二次確認，確認後呼叫 `POST /project/removeMember`，送出期間鎖定按鈕且禁止關閉）。
    2. **`新增成員`**：
       - 保留既有候選搜尋與 `EDITOR`／`VIEWER` 單選流程；成功新增後**留在「新增成員」分頁**，即時刷新候選清單與既有成員清單（並更新上方分頁計數）。

### 6.2 `WorkspaceView` 即時 Socket 同步

- `project:memberRemoved`：從 `projectStore` 移除該專案與其成員快取；若管理彈窗正針對該專案開啟則自動關閉；若目前選中該專案則切換選取（桌面改選第一筆、手機清空）；顯示 Toast（`removed` →「你已被移出專案…」；`left` 且非本分頁主動送出時 →「你已離開專案…」）。
- `project:roleChanged`：即時更新 `projectStore` 內該專案的 `currentUserRole` 與 `membersByProjectId` 中自己的角色；若原為 `OWNER` 被降級且正開著管理彈窗，自動關閉彈窗並顯示 Toast。
- `project:memberChanged`：若該專案成員列表已在快取中、正被選中或正開啟管理彈窗，呼叫 `loadProjectMembers(projectId, true)` 重新整理。

### 6.3 `ProjectView`（看板頁）即時 Socket 同步

- `project:memberRemoved`（或看板任一 API 回 `404 / ResourceNotFound (3001)`）：
  - 立即關閉 `DialogAddCard` 與 `DialogCardDetail`，清空拖曳與遠端鎖狀態，從 `projectStore` 移除該專案，顯示 Toast（「你已被移出此專案」或「你已離開此專案」），並執行 `router.replace({ name: 'workspace' })`。
- `project:roleChanged`：
  - 即時更新 `currentUserRole.value = payload.role`。
  - 若降級為 `VIEWER`：關閉開啟中的 `DialogAddCard`、`DialogCardDetail` 立即切為唯讀、停用卡片與欄位拖曳，顯示 Toast（「你在此專案的角色已變更為檢視者」）。
  - 若變更為 `EDITOR` 或 `OWNER`：顯示對應角色變更 Toast，不重整頁面。

---

## 7. 實作步驟與驗收進度

| 步驟 | 負責人 | 內容 | 狀態 |
| --- | --- | --- | --- |
| P-1 | AI | 規格文件、`@kanban/contracts`（`api.ts`、`project.ts`、`socket.ts`）、後端 DTO（3 支） | ✅ |
| P-2 | 使用者（AI 引導） | `ProjectRepository`：補齊查詢欄位、`lockProjectRow`、`countOwners`、`findMemberById`、`updateMemberRole`、`deleteMember` | ✅ |
| P-3 | 使用者（AI 引導） | `SocketService` + `LOG_EVENTS`：跨實例 `evictUserFromProject`、`releaseUserProjectDragLock` 與 3 個新 emit | ✅ |
| P-4 | 使用者（AI 引導） | `ProjectService` + `ProjectController`：修正 `getSingleProjectMember`／`getProjectsByWorkspaceIdAndUserId`、實作 3 支新業務方法與路由 | ✅ |
| P-5 | AI | 後端單元測試 + 隔離 E2E（含雙 OWNER 併發互刪、最後 OWNER 離開 409、Multi-Instance 跨實例驅逐與拖曳鎖釋放） | ✅ |
| P-6 | AI | 前端 Store、Service、Socket 監聽、雙分頁「管理專案成員」彈窗、`ProjectMembers`、`ProjectView` 即時降權／驅逐 + Vitest 測試 | ✅ |
