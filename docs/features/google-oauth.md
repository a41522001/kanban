# Google OAuth 與顯示名稱

規格確認於 2026-12-05。第一版涵蓋 Google 登入、首次註冊確認，以及 `LOCAL` 與 `GOOGLE` 使用者修改自己的顯示名稱。2026-12-07 已完成 Google 首次註冊及回訪登入的本機與正式環境實測。狀態與剩餘工作見 [驗收紀錄](#6-驗收紀錄與待辦)。本功能沿用 [Auth 前端](auth-frontend.md)、[Redis Session](../architecture/session.md) 和 [登入與註冊限流](rate-limit.md)。

## 1. 登入與帳號規則

- 登入頁和註冊頁的 Google 按鈕共用同一個後端入口。後端走 Authorization Code flow，搭配 PKCE `S256` 與一次性 `state`，要求 `openid email profile`。後端交換 authorization code 並驗證 Google ID token 的簽章、發行者、接收者、有效期及 `sub`。[Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) · [OAuth 安全實務](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1)
- 以 Google `sub` 查找既有的 `GOOGLE` 帳號。找到就以該帳號簽發現有 `sessionId` Cookie，導向 `/workspace`。回訪登入沿用專案內已儲存的 Email 和 `displayName`。
- 首次註冊要求有效的 Email、`email_verified` 為 `true`，以及 Gmail 信箱或 Google ID token 帶有 `hd` 的 Workspace 帳號。Email 沿用現有 trim 並轉小寫的規則。[Google 信箱所有權判斷](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token#verify-the-id-token)
- 初次註冊查到同 Email 的 `LOCAL` 帳號時，導回登入頁並提示使用密碼。Email 若已屬於另一個 Google `sub`，同樣拒絕建立，提示使用原本的登入方式。
- 符合資格且 Email 可用時，進到公開路由 `/signup/google`。確認頁顯示唯讀 Email、可編輯的顯示名稱及既有條款勾選。Google 名稱可供預填，名稱缺少時由使用者填寫。使用者確認後才以 `authProvider=GOOGLE`、`googleSub`、`passwordHash=null` 及 `emailVerifiedAt` 建立帳號、簽發 Session。
- 帳號建立以現有 `email`、`googleSub` 唯一索引處理並行衝突。確認時若發現 Email 已被占用或相同 `sub` 已建立，回衝突結果並引導使用原登入方式或重新走 Google 登入。[User schema](../../backend/prisma/schema.prisma)

## 2. Redis 與 Cookie

| Redis key | 內容與有效期 | 讀取時機 |
| --- | --- | --- |
| `auth:google:state:{state}` | 隨機 `state` 對應的 PKCE `code_verifier`，有效 5 分鐘。 | callback 先比對 query 的 `state` 與瀏覽器的 state Cookie，再用 `GETDEL` 原子取出並刪除，接著與 Google 交換 code。 |
| `auth:google:signup:{draftId}` | Redis Hash 保存 `googleSub`、正規化的 `email` 和建議的 `displayName`。使用 transaction 寫入並設定 10 分鐘 TTL。 | 確認頁用 `HGETALL` 讀取。送出時先驗證名稱與條款，再以同一個 transaction 執行 `HGETALL` 和 `DEL`，確認刪除一筆後才建立帳號。 |
| `rateLimit:googleOAuth:ip:{ip}` | Google 授權入口獨立的 IP 計數，每 10 分鐘最多 20 次。 | 只在啟動授權時檢查，並在建立 `state` 前計數。 |

- `state` 與註冊草稿各使用一顆短效 HttpOnly Cookie，採 `SameSite=Lax`，正式環境加 `Secure`。Cookie 只帶隨機識別值，到期時間與 Redis 一致。成功消耗後清除對應 Cookie。
- state 過期、Cookie 比對失敗或已使用時，callback 導回登入頁。新的授權可重新開始。確認頁在草稿有效期間可重新整理。欄位錯誤時保留草稿，取出後遇到系統錯誤則引導重新走 Google。若帳號已建立但 Session 簽發失敗，重新授權會進入既有帳號的登入流程。
- 使用現有 `SessionService.saveCurrentSession()` 與 Session Cookie 設定。登入成功後，前端走現有 Workspace 路由初始化，HTTP 與 Socket 共用該 Session。[SessionService](../../backend/src/modules/session/session.service.ts) · [Socket.IO 驗證](../architecture/socketio-auth.md)

## 3. API 與前端行為

API 路徑沿用現有文件慣例，公開部署時加 `/v1/api`。Google Console 登記的 redirect URI 使用完整的 `/v1/api/auth/google/callback` 對外 URL。後端環境變數提供 Google client ID、client secret 及 redirect URI。[部署方式](../operations/deployment.md)

Google 帳號選擇與授權同意畫面由 Google 提供。Flowboard 的登入與註冊頁會整頁開啟後端 `/auth/google/start`，後端再以 `302` 導向 `accounts.google.com`。授權同意畫面使用 Google Auth Platform 的品牌設定。Vue 負責 Google 導回後的 `/signup/google` 註冊確認頁、登入頁提示和工作區導頁。 [Google Web Server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)

| 方法與路徑 | 輸入 | 預期結果 |
| --- | --- | --- |
| `GET /auth/google/start` | 從登入或註冊頁整頁導向。 | 建立 state 和 Cookie，`302` 導向 Google。超限時導回 `/login` 顯示提示。 |
| `GET /auth/google/callback` | Google 回傳的 `state`、`code` 或取消結果，以及 state Cookie。 | 既有 Google 帳號登入後 `302` 至 `/workspace`，首次註冊建草稿後 `302` 至 `/signup/google`。取消、無效、衝突或系統錯誤導回 `/login`，前端依固定狀態值顯示提示。 |
| `GET /auth/google/signup` | 註冊草稿 Cookie。 | `200` 回 `{ email, displayName }` 供確認頁預填。無有效草稿回 `410` 並提示重新授權。 |
| `POST /auth/google/signup` | 註冊草稿 Cookie，body 為 `{ displayName, acceptedTerms }`。 | `acceptedTerms` 必須為 `true`。成功回 `201` 並設定 Session Cookie，前端前往 `/workspace`。欄位錯誤回 `400`，帳號衝突回 `409`，草稿無效或過期回 `410`。 |
| `PATCH /user/display-name` | 有效 Session，body 為 `{ displayName }`。 | 從 `SessionGuard` 取得目前帳號並更新，`200` 的 `data` 為 `{ displayName }`。未登入回 `401`，名稱無效或 body 包含額外的 `userId` 回 `400`。 |

Google 註冊確認和改名採用相同的名稱限制，trim 後非空且最多 100 字元。使用者選單提供「修改顯示名稱」，儲存成功後以 API 回傳名稱更新 Pinia，選單立即反映變更。[改名 DTO](../../backend/src/modules/user/dto/update-display-name.dto.ts) · [使用者選單](../../frontend/src/components/account/UserMenu/UserMenu.vue)

## 4. 實作順序

| 步驟 | 內容 | 驗收重點 | 狀態 |
| --- | --- | --- | --- |
| 1 | 對接 Google OAuth 設定、授權入口、獨立 IP 限流、state Cookie、Redis key 和 PKCE。 | 兩個按鈕共用入口，前 20 次可發起授權，第 21 次顯示限流提示。 | 已實作。授權入口限流門檻與三個流程的限流計數隔離 E2E 通過。 |
| 2 | 實作 callback 的 state 驗證、交換 code、驗證 ID token 及 `googleSub` 查詢。 | 回訪使用者完成登入。取消、state 無效、身分驗證失敗與帳號碰撞皆有明確回饋。 | 已實作。回訪登入於本機與正式環境通過，state 消耗、callback 拒絕及兩種同 Email 衝突的 E2E 通過。 |
| 3 | 接上首次註冊草稿與確認 API，建立 `GOOGLE` 帳號並接既有 Session。 | 確認後才建立帳號與登入。草稿逾時、重送與 DB 唯一索引衝突可驗證。 | 已實作。首次註冊於本機與正式環境通過，信箱資格、草稿生命週期、並行與唯一索引衝突、兩種失敗恢復 E2E 通過。 |
| 4 | 接登入與註冊按鈕、`/signup/google` 確認頁、固定導頁和錯誤提示。 | 讀取草稿、名稱編輯、條款驗證及進入 Workspace 的行為一致。 | 已實作，前端相關測試通過。 |
| 5 | 新增改名 API 和使用者選單入口，沿用 `UserRepository.updateUserName()`。 | `LOCAL` 與 `GOOGLE` 都可修改自己的名稱，選單立即更新，重新登入後維持。 | API 和前端已實作，後端 4 個 E2E 與前端 5 個案例通過。待正式環境實測。 |
| 6 | 跑後端 E2E、前端測試和型別檢查，再使用 Google 測試帳號走一次真實授權。 | 用隔離 PostgreSQL／Redis 和模擬 Google 回應驗證邊界，實測 callback 及 Cookie。 | OAuth 後端 E2E 24 個案例通過，正式環境首次註冊、回訪登入及同 Email 的 `LOCAL` 帳號衝突通過。剩餘項目見 [待完成](#待完成)。 |

## 5. 驗收案例

| 範圍 | 驗收條件 |
| --- | --- |
| 既有 Google 帳號 | 同一 `sub` 再次登入，取得既有使用者的 Session，導向 Workspace，保留專案內的名稱與 Email。 |
| 首次註冊 | 符合資格且 Email 可用時進確認頁。確認前查不到已建立的帳號或新 Session。可編輯名稱、Email 唯讀、條款必填。確認後只建立一個帳號，並可用 Cookie 取得 `userInfo`。 |
| 帳號衝突與信箱 | 相同正規化 Email 的 `LOCAL` 帳號維持密碼登入。已由不同 `sub` 使用的 Email 回衝突提示。未驗證信箱或第三方信箱無法建立 Google 帳號。 |
| callback | 使用者取消、Cookie 缺失或不符、`state` 過期或重送，以及 Google code 或 ID token 驗證失敗時，導回登入頁且未簽發 Session。相同 `state` 並行送回時，至多一個請求通過消耗。 |
| 草稿 | 重新整理可載入有效草稿。欄位錯誤後可修正重送。過期或已使用回 `410`。兩次確認共用一筆草稿時至多一次建立成功，不同草稿同時建立相同 Email 或 `sub` 時由唯一索引擋下重複帳號。 |
| 系統失敗 | 取出草稿後建帳號失敗，可重新授權與確認。若建帳號成功而 Session 寫入失敗，重新授權後可登入原帳號。 |
| 限流 | 同 IP 第 21 次開始 Google 授權被擋，且不建立 state。Google 授權的計數不影響密碼登入與註冊。 |
| 修改顯示名稱 | `LOCAL` 和 `GOOGLE` 均可改自己的名稱。未登入回 `401`，空白或超長回 `400`。儲存成功立即更新選單，重新登入仍保留。 |

## 6. 驗收紀錄與待辦

### 本機 Google 實測

2026-12-07 使用者回報以下三個案例通過。

| 案例 | 實測結果 |
| --- | --- |
| 首次 Google 註冊 | 完成 Google 授權後進入 `/signup/google`，確認資料並送出後完成註冊，進入 `/workspace`。 |
| 同一 Google 帳號回訪 | 登出後用同一 Google 帳號登入，進入既有帳號的 `/workspace`。 |
| 同 Email 已有 `LOCAL` 帳號 | callback 導回登入頁並顯示使用電子郵件與密碼登入的提示。 |

### 正式環境 Google 實測

2026-12-07 使用者回報以下案例在 `https://nagareboard.com` 通過。

| 案例 | 實測結果 |
| --- | --- |
| 首次 Google 註冊 | 完成 Google 授權後，成功建立帳號。 |
| 同一 Google 帳號回訪 | 登出後用同一個 Google 帳號再次登入成功。 |
| 同 Email 已有 `LOCAL` 帳號 | Google 授權後導回登入頁並提示使用電子郵件與密碼登入。 |

### 後端 E2E

2026-12-07 使用隔離的 PostgreSQL／Redis 並模擬 Google 回應，Google OAuth 共 3 個 suites、24 個案例通過。當次完整後端 E2E 共 10 個 suites、105 個案例通過。後端型別檢查與三份 OAuth 測試檔的 ESLint、Prettier 檢查通過。[授權入口 E2E](../../backend/test/googleOAuthStart.e2e.spec.ts) · [Callback 與失敗恢復 E2E](../../backend/test/googleOAuthCallback.e2e.spec.ts) · [註冊草稿與並行 E2E](../../backend/test/googleSignup.e2e.spec.ts)

| 範圍 | 通過結果 |
| --- | --- |
| 授權入口限流 | 同 IP 前 20 次回 `302` 導向 Google，各自建立 state 和 Cookie。第 21 次導回 `/login?googleError=rate_limited`，未建立 state 或設定 Cookie。 |
| 限流隔離 | 同 IP 的 Google 授權、密碼登入與一般註冊分別使用自己的 Redis 計數。登入與註冊各自達到門檻後回 `429`，Google 授權仍可發起。 |
| Callback 的 state | 同一個 state 並行只能消耗一次，只有成功的請求能交換 token 並取得 Session。state 到期、缺少 Cookie 或 Cookie 不符時，會導回 `/login?googleError=invalid_state`，不簽發 Session。缺少 Cookie 或 Cookie 不符時保留有效 state。 |
| Callback 的授權錯誤 | 取消授權以 `cancelled` 導回登入。換 token 失敗及 ID token 驗證失敗都以 `unavailable` 導回登入。這些請求均未簽發 Session。 |
| 同 Email 帳號衝突 | 首次授權查到相同正規化 Email 的 `LOCAL` 帳號時以 `use_password` 導回登入，查到另一個 Google `sub` 的帳號時以 `email_in_use` 導回登入。兩種情況均保留原帳號，未建立草稿或 Session。 |
| 首次註冊信箱資格 | 已驗證的 Gmail 和已驗證且帶有 `hd` 的 Workspace 信箱可進確認頁並讀取 Redis 草稿。未驗證 Gmail、未驗證 Workspace，以及已驗證但沒有 `hd` 的第三方信箱導回登入，未建立草稿、帳號或 Session。 |
| 草稿生命週期 | 有效草稿可重讀，確認前未建立帳號或 Session。Redis TTL 到期後讀取與送出均回 `410`。欄位錯誤回 `400` 時保留草稿與原到期時間，修正後可用同一份草稿完成註冊。 |
| 註冊並行 | 同一草稿並行回 `201`／`410`。不同草稿撞到相同 Email 或 `googleSub` 分別回 `201`／`409`。各案例只建立一筆帳號，只有成功的一方取得可用的 Session。 |
| 建帳號失敗恢復 | 草稿已消耗後建帳號失敗回 `500`，重送舊草稿回 `410`，未建立帳號或 Session。重新授權後用新草稿送出回 `201` 並取得 Session。 |
| Session 寫入失敗恢復 | 帳號已建立、首次 Session 寫入失敗時回 `500`。重新授權會以同一個 User ID 登入並導向 `/workspace`，PostgreSQL 仍只有一筆帳號。 |

### 修改顯示名稱驗證

2026-12-07 完成改名功能的前後端驗證。

- 後端新增 4 個 E2E，使用隔離的 PostgreSQL／Redis，Google 登入使用模擬身分回應。`LOCAL` 和 `GOOGLE` 都只更新自己的名稱，登出再登入仍保留新名稱。帶他人的 `userId` 回 `400`，兩個帳號的名稱維持原值。未登入回 `401`。完整後端 E2E 11 組、109 個案例及 `tsc --noEmit` 通過。[改名 API E2E](../../backend/test/userDisplayName.e2e.spec.ts)
- 前端新增 5 個測試，確認表單預填、送出 trim 後的名稱、以 API 回傳值即時更新選單，以及空白或超長驗證、後端欄位錯誤後可重送、儲存中防止重複提交。完整前端測試 38 組、264 個案例及 `vue-tsc --build` 通過。[使用者選單測試](../../frontend/src/components/account/UserMenu/UserMenu.spec.ts)
- Chrome 使用模擬 API，在桌面、手機直向與橫向驗證鍵盤開啟選單、表單儲存、Escape 關閉、焦點返回選單按鈕及新名稱即時顯示。

### 開發驗證

- Chrome 搭配隔離 PostgreSQL／Redis，從草稿確認頁實測 `201`、`409`、`410`。登入、註冊與 Google 確認頁共 28 個前端相關測試通過，前端 ESLint 與型別檢查、後端型別檢查通過。
- Google ID token 的簽章、`iss`、`aud`、`exp`、`sub` 已在開發期間以本機金鑰單次驗證拒絕分支。

### 待完成

#### 正式環境驗收

- 部署含改名功能的版本後，分別用 `LOCAL` 和 `GOOGLE` 帳號從使用者選單改名，確認儲存後選單立即更新，登出再登入仍保留。
- 用瀏覽器檢查 state、草稿與 Session Cookie 是否有 `Secure`，以及 state 和草稿 Cookie 是否在消耗後清除。
- 使用真實的 Google Workspace 帳號驗收授權與首次註冊。
