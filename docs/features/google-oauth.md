# Google OAuth 與顯示名稱

規格確認於 2026-12-05。第一版涵蓋 Google 登入、首次註冊確認，以及 `LOCAL` 與 `GOOGLE` 使用者修改自己的顯示名稱。本文記錄待實作的設計。沿用 [Auth 前端](auth-frontend.md)、[Redis Session](../architecture/session.md) 和 [登入與註冊限流](rate-limit.md)。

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
| `auth:google:signup:{draftId}` | 隨機草稿 ID 對應已驗證的 Google `sub`、正規化 Email 和建議名稱，有效 10 分鐘。 | 確認頁讀取草稿。送出時先驗證名稱與條款，再用 `GETDEL` 一次取出草稿以建立帳號。 |
| `rateLimit:googleOAuth:ip:{ip}` | Google 授權入口獨立的 IP 計數，每 10 分鐘最多 20 次。 | 只在啟動授權時檢查，並在建立 `state` 前計數。 |

- `state` 與註冊草稿各使用一顆短效 HttpOnly Cookie，採 `SameSite=Lax`，正式環境加 `Secure`。Cookie 只帶隨機識別值，到期時間與 Redis 一致。成功消耗後清除對應 Cookie。
- state 過期、Cookie 比對失敗或已使用時，callback 導回登入頁。新的授權可重新開始。確認頁在草稿有效期間可重新整理。欄位錯誤時保留草稿，取出後遇到系統錯誤則引導重新走 Google。若帳號已建立但 Session 簽發失敗，重新授權會進入既有帳號的登入流程。
- 使用現有 `SessionService.saveCurrentSession()` 與 Session Cookie 設定。登入成功後，前端走現有 Workspace 路由初始化，HTTP 與 Socket 共用該 Session。[SessionService](../../backend/src/modules/session/session.service.ts) · [Socket.IO 驗證](../architecture/socketio-auth.md)

## 3. API 與前端行為

API 路徑沿用現有文件慣例，公開部署時加 `/v1/api`。Google Console 登記的 redirect URI 使用完整的 `/v1/api/auth/google/callback` 對外 URL。後端環境變數提供 Google client ID、client secret 及 redirect URI。[部署方式](../operations/deployment.md)

| 方法與路徑 | 輸入 | 預期結果 |
| --- | --- | --- |
| `GET /auth/google/start` | 從登入或註冊頁整頁導向。 | 建立 state 和 Cookie，`302` 導向 Google。超限時導回 `/login` 顯示提示。 |
| `GET /auth/google/callback` | Google 回傳的 `state`、`code` 或取消結果，以及 state Cookie。 | 既有 Google 帳號登入後 `302` 至 `/workspace`，首次註冊建草稿後 `302` 至 `/signup/google`。取消、無效、衝突或系統錯誤導回 `/login`，前端依固定狀態值顯示提示。 |
| `GET /auth/google/signup` | 註冊草稿 Cookie。 | `200` 回 `{ email, displayName }` 供確認頁預填。無有效草稿回 `410` 並提示重新授權。 |
| `POST /auth/google/signup` | 註冊草稿 Cookie，body 為 `{ displayName, acceptedTerms }`。 | `acceptedTerms` 必須為 `true`。成功回 `201` 並設定 Session Cookie，前端前往 `/workspace`。欄位錯誤回 `400`，帳號衝突回 `409`，草稿無效或過期回 `410`。 |
| `PATCH /user/display-name` | 有效 Session，body 為 `{ displayName }`。 | 從 `SessionGuard` 取得目前帳號並更新，`200` 回 `{ displayName }`。無登入回 `401`，欄位錯誤回 `400`。 |

Google 註冊確認和改名共用現有名稱驗證規則，trim 後非空且最多 100 字元。使用者選單新增「修改顯示名稱」，儲存成功後以回傳名稱更新目前的使用者資料，讓選單立即反映變更。[註冊 DTO](../../backend/src/modules/auth/dto/signup.dto.ts) · [使用者選單](../../frontend/src/components/account/UserMenu/UserMenu.vue)

## 4. 實作順序

| 步驟 | 內容 | 驗收重點 |
| --- | --- | --- |
| 1 | 對接 Google OAuth 設定、授權入口、獨立 IP 限流、state Cookie、Redis key 和 PKCE。 | 兩個按鈕共用入口，前 20 次可發起授權，第 21 次顯示限流提示。 |
| 2 | 實作 callback 的 state 驗證、交換 code、驗證 ID token 及 `googleSub` 查詢。 | 回訪使用者完成登入。取消、state 無效、身分驗證失敗與帳號碰撞皆有明確回饋。 |
| 3 | 接上首次註冊草稿與確認 API，建立 `GOOGLE` 帳號並接既有 Session。 | 確認後才建立帳號與登入。草稿逾時、重送與 DB 唯一索引衝突可驗證。 |
| 4 | 接登入與註冊按鈕、`/signup/google` 確認頁、固定導頁和錯誤提示。 | 讀取草稿、名稱修改、條款驗證及進入 Workspace 的行為一致。 |
| 5 | 新增改名 API 和使用者選單入口，沿用 `UserRepository.updateUserName()`。 | `LOCAL` 與 `GOOGLE` 都可修改自己的名稱，選單立即更新，重新登入後維持。 |
| 6 | 跑後端 E2E、前端測試和型別檢查，再使用 Google 測試帳號走一次真實授權。 | 用隔離 PostgreSQL／Redis 和模擬 Google 回應驗證邊界，實測正式格式的 callback 及 Cookie。 |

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
