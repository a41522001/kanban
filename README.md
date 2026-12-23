<h1 align="center">Flowboard · 多人協作看板</h1>

<p align="center">
  隊友把卡片移到下一欄，你正在寫的描述還在。兩人同時改寫描述時，看板會先提醒你。
</p>

<p align="center">
  <code>TypeScript</code> <code>Vue 3</code> <code>shadcn-vue</code> <code>NestJS</code> <code>PostgreSQL</code> <code>Redis</code> <code>Socket.IO</code> <code>Docker</code> <code>GCP</code>
</p>

<p align="center">
  <strong>正式環境 · <a href="https://nagareboard.com/">nagareboard.com ↗</a></strong>
  &nbsp; · &nbsp; 部署於 Google Cloud Compute Engine
</p>

<p align="center">
  <a href="#技術棧">技術棧</a>
  &nbsp; · &nbsp; <a href="#協作設計">協作設計</a>
  &nbsp; · &nbsp; <a href="#系統架構">系統架構</a>
  &nbsp; · &nbsp; <a href="#測試與驗證">測試與驗證</a>
  &nbsp; · &nbsp; <a href="#本機啟動">本機啟動</a>
</p>

![城市散步指南示範看板，四個欄位依序為準備開始、正在進行、等待檢視、已完成。正在進行的卡片上顯示「有人正在移動」。](docs/images/board.png)

<sub>本機前端截圖，使用虛構的「城市散步指南」專案與模擬協作事件。</sub>

在 Flowboard，團隊可以建立工作區、邀請成員，並在各專案分別設定擁有者、編輯者與檢視者。看板支援拖曳卡片與欄位，也可以從卡片詳情選擇「移動至…」。

## 技術棧

前後端都使用 **TypeScript**，透過 pnpm workspace 管理。HTTP 回應、Socket 事件和錯誤碼定義在 [`@kanban/contracts`](packages/contracts)，讓前後端共用同一份型別。

| 領域                                   | 主要技術                                                  | 在 Flowboard 的用途                                                                     |
| -------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [前端](frontend/src)                   | Vue 3、Pinia、Vite                                        | 管理工作區狀態、同步看板資料與處理拖曳操作                                              |
| [UI 元件](frontend/src/components/ui)  | [shadcn-vue](https://www.shadcn-vue.com/)、Tailwind CSS 4 | 使用 Dialog、DropdownMenu 等元件組成卡片編輯介面，底層由 Reka UI 處理焦點管理與鍵盤操作 |
| [後端](backend/src/modules)            | Node.js 24、NestJS 11、class-validator、Swagger           | 提供 REST API、驗證請求與檢查專案權限                                                   |
| [資料庫](backend/prisma/schema.prisma) | PostgreSQL 18、Prisma 7                                   | 透過交易、資料列鎖與部分唯一索引維護資料一致性                                          |
| [即時協作](backend/src/modules/socket) | Socket.IO、Redis Adapter                                  | 跨 API 實例同步看板、成員異動與通知                                                     |
| [身分驗證](backend/src/modules/auth)   | Google OAuth、Redis 8、Lua                                | 支援第三方登入，管理 Session 輪轉、裝置上限與登入限流                                   |
| [背景任務](backend/src/worker)         | BullMQ、Nodemailer、Sharp                                 | 非同步寄信與產生頭像縮圖                                                                |
| [雲端基礎設施](compose.prod.yml)       | Google Cloud Platform（GCP）                              | Compute Engine 執行容器，Cloud Storage 供 API 與 Worker 共用頭像檔案                    |
| [自動化測試](#測試與驗證)              | Jest、Supertest、Vitest、Playwright                       | 驗證前後端行為、雙實例協作與瀏覽器操作                                                  |
| [部署與日誌](.github/workflows/cd.yml) | GitHub Actions、Docker Compose、Nginx、Pino、Seq          | 自動部署、代理 HTTP 與 WebSocket、集中查詢結構化日誌                                    |

## 用兩個分頁試試看

登入後建立工作區和專案，新增一張卡片，再把同一個看板開在兩個分頁。只需要一個帳號就能試這兩種情境。

| 操作                                                   | 你會看到什麼                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 在 A 修改卡片描述，先不儲存。在 B 將同一張卡拖到下一欄 | A 的卡片位置跟著改變，描述草稿仍在，這時可以繼續儲存                         |
| 在 A 和 B 為同一張卡填入不同的描述，先在 B 儲存        | A 保留尚未儲存的文字，顯示衝突提示並停用儲存。按「重新載入」才會換成最新內容 |

<details>
<summary><strong>查看編輯衝突與成員管理畫面</strong></summary>

|                                                      編輯衝突                                                       |                                       專案成員管理                                        |
| :-----------------------------------------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------: |
| [![卡片詳情保留本地草稿，提示其他成員已修改這張卡片](docs/images/edit-conflict.png)](docs/images/edit-conflict.png) | [![專案擁有者可調整成員角色或移除成員](docs/images/members.png)](docs/images/members.png) |

</details>

## 協作設計

### 把「內容改了」和「看板動了」分開

如果每次移動都改變卡片的內容版本，隊友整理看板時，正在撰寫描述的人就會遇到不必要的衝突。Flowboard 用兩個版本欄位，分別回答不同的問題。

| 判斷依據     | `Card.version`                                      | `Project.boardRevision`                                                         |
| ------------ | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| 要回答的問題 | 我編輯的內容還是最新版嗎？                          | 我的畫面有漏掉看板異動嗎？                                                      |
| 何時遞增     | 編輯內容或封存卡片。移動時維持原值                  | 新增、修改、封存、移動卡片，以及欄位或類別異動                                  |
| 如何處理     | 更新時比對 `expectedVersion`，版本不符回傳 HTTP 409 | HTTP 回應與 Socket 事件走同一條處理流程，重複就忽略、連號就套用、跳號就重抓快照 |

每次寫入在同一筆 PostgreSQL 交易內更新專案序號和看板資料，提交後才廣播。這讓同一專案的寫入依序進行，代價是熱門專案的寫入會等待同一筆 Project 資料列。前端在載入或拖曳期間先暫存事件，結束後依序套用，斷線重連時重新取得快照。

[卡片寫入](backend/src/modules/board/card/card.service.ts) · [前端同步](frontend/src/views/projectView/boardSync.ts) · [同步測試](frontend/src/views/projectView/boardSync.spec.ts) · [看板規格](docs/features/board.md)

### 其他併發情境

| 情境                     | 設計與取捨                                                                                           | 驗證                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 兩位成員同時拖曳同一張卡 | Redis 短效鎖讓其他分頁顯示「有人正在移動」。鎖服務暫時不可用時仍可嘗試儲存，最終位置由資料庫交易決定 | [拖曳鎖測試](backend/test/socket.e2e.spec.ts)            |
| 兩位擁有者同時移除對方   | 先鎖住專案資料列，再檢查操作者權限與擁有者人數，避免專案失去最後一位擁有者                           | [專案成員測試](backend/test/project.e2e.spec.ts)         |
| 同時送出多封相同邀請     | PostgreSQL 部分唯一索引只限制 `PENDING` 邀請，保留已回覆的歷史紀錄                                   | [邀請測試](backend/test/workspaceInvitation.e2e.spec.ts) |
| 使用者連到不同 API 實例  | Socket.IO Redis Adapter 跨實例廣播。移除專案成員時，通知其他實例將該成員移出專案 room                | [雙實例測試](backend/test/multiInstance.e2e.spec.ts)     |

## 系統架構

```mermaid
flowchart TD
    UI["瀏覽器 · Vue 3 + Pinia"] <-->|HTTPS / WebSocket| N
    subgraph VM["Google Compute Engine · Docker Compose"]
        N["Nginx · nagareboard.com"] <--> API["NestJS API · Socket.IO"]
        API -->|Prisma| DB[(PostgreSQL)]
        API <-->|Session、鎖、廣播與佇列| R[(Redis)]
        R -->|背景任務| W["BullMQ Worker"]
        W --> DB
    end
    W --> Mail["SMTP"]
    API --> Storage["Google Cloud Storage · 頭像"]
    W --> Storage
```

- **登入與連線**　支援 [Google OAuth](docs/features/google-oauth.md) 與 Email 登入。Redis 管理 [Session 輪轉](docs/architecture/session.md)，同一次登入的歷代 Session 共用 `familyId`，登出時可定位輪轉前建立的 Socket 連線。
- **背景工作**　API 先產生可立即顯示的中尺寸頭像，Worker 再產生其餘尺寸。寫回時比對 `uploadId`，避免舊任務覆蓋新頭像。[頭像處理流程](docs/features/avatar.md)

### 正式環境部署

[nagareboard.com](https://nagareboard.com/) 部署在 **Google Compute Engine**。Nginx 提供前端靜態檔案，並將 REST API 和 WebSocket 連線轉送到 NestJS。正式環境的頭像儲存設定使用 **Google Cloud Storage**，讓 API 和 Worker 不必共用本機磁碟。

程式碼推送到 `main` 後，GitHub Actions 先執行測試，再將前後端 Docker 映像以 commit SHA 標記並推送至 GitHub Container Registry。VM 拉取指定版本後，先執行 Prisma migration，再用 Docker Compose 更新服務。

[部署流程](.github/workflows/cd.yml) · [正式環境 Compose](compose.prod.yml) · [Nginx 設定](frontend/nginx.conf) · [雙實例架構與驗證](docs/architecture/multi-instance.md)

## 測試與驗證

> 2026-12-12 本機驗證（`7f02eb1`）共 **1,051 項通過**，包含後端單元測試 642 項、後端 E2E 124 項、前端單元測試 277 項與 Chromium 8 項。另有 2 項後端單元測試跳過。

後端 E2E 啟動隔離的 PostgreSQL 與 Redis，套用 migration 後執行測試。其中一組會啟動兩個 NestJS 實例，讓 Socket.IO 測試客戶端連到 A，透過 B 修改卡片，驗證 A 收到連續的看板序號。

前端 Playwright 使用 Chromium 搭配 [模擬 HTTP 回應](frontend/e2e/fixtures.ts)，測試登入、工作區切換、卡片、成員管理與通知。這組測試會關閉 WebSocket，跨實例推播由後端 E2E 驗證。

| 在根目錄執行             | 用途                                              |
| ------------------------ | ------------------------------------------------- |
| `pnpm test:backend`      | Jest 後端單元測試                                 |
| `pnpm test:frontend`     | Vitest 前端邏輯與元件測試                         |
| `pnpm test:backend:e2e`  | Docker 隔離整合測試，結束後清除測試容器與 volumes |
| `pnpm test:frontend:e2e` | Playwright 前端測試，模擬 API 與 Socket 事件       |
| `pnpm test:board:e2e`    | Chromium 雙帳號看板測試，使用真實 API 與 Socket.IO |
| `pnpm build`             | 建置共用 contracts、前端與後端，包含前端型別檢查  |

<details>
<summary>首次執行 E2E</summary>

先依下方本機啟動步驟安裝依賴並產生 Prisma Client。後端 E2E 需要 Docker，以及可用的本機連接埠 `5433` 和 `6380`。若已有 `backend/.env.e2e`，確認指向隔離測試環境。

```powershell
if (!(Test-Path backend/.env.e2e)) { Copy-Item backend/.env.e2e.example backend/.env.e2e }
pnpm --filter frontend exec playwright install chromium
```

**看板整合測試**使用 Docker 和 `backend/.env.e2e.example`。指令會先啟動臨時 PostgreSQL / Redis，再建置後端、套用 migrations 並啟動 NestJS 與 Vite。測試 API 和資料建立腳本共用獨立的 `backend/test/board/dist`，避免一般 Nest 建置清除測試中的 Prisma Client。請保留連接埠 `5433`、`6380`、`41839`、`41840`，避免與後端 E2E 或另一輪看板 E2E 同時執行。每個案例建立獨立的擁有者與編輯者，使用兩個瀏覽器環境登入。測試結束會移除本次容器。

```sh
pnpm test:board:e2e
pnpm test:board:e2e --headed -g "封存"
pnpm --filter frontend exec playwright show-report playwright-report/board
```

[看板案例](frontend/e2e/real/board.spec.ts)涵蓋編輯衝突、封存快照過期、手機還原順序、重複封存與權限變更。CI 以獨立的 `test-board-e2e` job 執行。在 GitHub Actions 的 Artifacts 可下載 `playwright-report-board-chromium`，保留 7 天。HTML 報告附有關鍵截圖，失敗時另保留 trace。

[CI 設定](.github/workflows/ci.yml) · [後端 E2E runner](scripts/runBackend.e2e.mjs) · [前端測試案例](frontend/e2e)

</details>

`pnpm lint` 會自動修正原始碼，執行後請檢查差異。

## 本機啟動

需要 [Node.js 24.13.0](.nvmrc)、[pnpm 11.25.0](package.json) 與 Docker Compose。以下指令都在專案根目錄執行。

### 1. 設定環境變數

首次執行時，使用 PowerShell 複製範例檔。已有的設定檔會保留。

```powershell
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

在 `backend/.env` 設定 `POSTGRES_PASSWORD`，同步更新 `DATABASE_URL` 中的帳密，並填入 `SEQ_FIRSTRUN_ADMINPASSWORD`。本機 Redis 和前端網址可沿用範例值。開發環境註冊會自動驗證 Email，可直接用新帳號登入。

<details>
<summary>選用設定與本機服務網址</summary>

- 要測試寄信，請填寫 SMTP 帳密與 `MAIL_FROM`。Google 登入另依 [OAuth 設定](docs/features/google-oauth.md) 建立憑證。
- 在 `backend/.env` 啟用 `SEQ_URL=http://localhost:5341` 才會將 API 與 Worker 日誌送往 Seq。
- [前端](http://localhost:5173/) · [Swagger](http://localhost:4001/api/docs) · [Seq](http://localhost:5341)
- REST API 前綴為 `http://localhost:4001/v1/api`，Socket.IO 使用 `http://localhost:4001`。開發環境另提供 `/media/` 頭像路徑。
- PostgreSQL 使用 `localhost:5432`，Redis 使用 `localhost:6379`。若更改連接埠，請同步修改 [Compose](compose.yml) 和後端連線設定。
- 使用 [Bruno](bruno) 時，選擇 `Local` 環境並先執行 `Auth/Login`。

</details>

### 2. 安裝依賴與初始化資料庫

Compose 會啟動 PostgreSQL、Redis 與 Seq。請等 PostgreSQL 就緒後再執行 `pnpm prisma:deploy`。

```sh
pnpm install --frozen-lockfile
pnpm build:contracts
docker compose up -d
pnpm prisma:generate
pnpm prisma:deploy
```

### 3. 分別開啟三個終端機

| 指令                | 用途                                                                 |
| ------------------- | -------------------------------------------------------------------- |
| `pnpm dev:backend`  | NestJS API 與 Socket.IO                                              |
| `pnpm dev:worker`   | 處理寄信和頭像縮圖，未啟動時任務會留在佇列                           |
| `pnpm dev:frontend` | Vite 開發伺服器，啟動後開啟 [localhost:5173](http://localhost:5173/) |

## 專案導覽

| 目錄                                            | 內容                                                                                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [frontend](frontend/src)                        | [頁面](frontend/src/views) · [共用元件](frontend/src/components) · [狀態管理](frontend/src/stores) · [API 與 Socket](frontend/src/services) |
| [backend](backend/src)                          | [業務模組](backend/src/modules) · [基礎設施](backend/src/infrastructure) · [背景任務](backend/src/worker) · [整合測試](backend/test)        |
| [packages/contracts](packages/contracts)        | [HTTP 回應與錯誤碼](packages/contracts/api.ts) · [看板資料](packages/contracts/board.ts) · [Socket 事件](packages/contracts/socket.ts)      |
| [design](design) · [figma-plugin](figma-plugin) | 介面設計稿與 Figma 開發外掛                                                                                                                 |
| [docs](docs/README.md)                          | [HTTP API](docs/reference/http-api.md) · [資料庫結構](backend/prisma/schema.prisma) · [功能進度與已知限制](docs/progress.md)                |
