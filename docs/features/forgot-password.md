# 忘記密碼與全裝置登出

規格確認於 2026-12-02。第一版適用於單一 API instance。沿用 [Redis Session](../architecture/session.md)、[Socket.IO 驗證](../architecture/socketio-auth.md)、[登入與註冊限流](rate-limit.md) 以及 [BullMQ 寄信 Worker](email-verification-worker.md)。

## 1. 申請與寄信

- 只有已驗證 Email 的 `LOCAL` 帳號能重設密碼。申請使用正規化後的 Email。符合資格、資格不符、帳號不存在及 Email 冷卻中，均回傳一致的公開受理結果。處理流程也應避免透過回應時間暴露帳號狀態。
- 同一 Email 每 60 秒最多排入一次重設工作。每個 IP 每小時最多提交 20 次申請，超過回 `429`。IP 計數與登入、註冊分開，Email 冷卻中的申請也計入 IP 上限。Email 冷卻對所有正規化後的 Email 使用同一規則。
- 使用現有 `email` queue、Worker 和 SMTP transporter，新增重設信與密碼變更通知各自的 job。受理表示收到申請，實際寄送由 Worker 執行。
- 重設信 job 以正規化後的 Email 摘要做 BullMQ Simple Mode 去重。同一 Email 的 job 在排隊、執行或等待自動重試時，後續申請沿用既有 job 並回 `202`。job 完成或用完重試次數後，符合限流條件的新申請可以建立新 job。每個 job 最多執行兩次，第一次失敗後由 BullMQ 延遲 1 秒重試。

## 2. Redis Token 與最新連結

- 重設 token 使用安全的隨機值，與驗證信 token 分開。Redis 保存可用於驗證的 token hash、帳號、密碼指紋、請求順序及到期時間。密碼指紋為簽發時 `passwordHash` 的 SHA-256 摘要，只在重設流程使用。
- 到期時間從 token 建立起算，預設 15 分鐘，由 `PASSWORD_RESET_EXPIRE_MINUTE` 設定。Worker 重試沿用同一 token、簽發時的密碼指紋與原到期時間。已到期的工作不得再啟用連結。原始 token 只在寄送及提交所需的範圍內使用，API、Worker 與反向代理的 log 均不得記錄原始 token。
- Worker 在準備寄信時原子啟用新連結，舊連結此時失效。新工作排隊期間，原本最新且未過期的連結仍可使用。舊 job 晚到或重試時不得覆蓋較新的啟用紀錄。新連結啟用後若 SMTP 最終失敗，舊連結仍維持失效。
- 提交重設時，API 在取得帳號鎖後確認連結當下仍是最新、尚未到期，且與目前密碼指紋相符。這個檢查是並行時的判定點。新連結若先啟用，舊連結被拒絕。舊連結若先通過檢查，這次重設可以完成。密碼成功更新後，任何綁定舊密碼指紋的連結均失效。

## 3. 帳號鎖與全裝置撤銷

登入簽發與密碼重設共用單一 API 程序內、依帳號分開的鎖。等待只發生在取得鎖時，初版建議設為 2 秒上限。鎖在操作結束後釋放。bcrypt 計算安排在取得鎖前，避免拉長等待。

1. **登入簽發。** 完成 bcrypt 比對後，取得帳號鎖並重查當前 `passwordHash`。只有當它仍是最初用於驗證的 hash，才能建立 Redis Session。這能阻止已驗過舊密碼的並行登入在重設後補發 Session。
2. **重設前檢查。** 取得帳號鎖後重查帳號資格與目前密碼指紋，再用同一次 Redis 檢查確認 token 是最新、尚未到期，且指紋相符。檢查通過才開始撤銷。
3. **批次刪除 Session。** 用一支 Redis Lua 從 `user:sessions:{userId}` 取得所有 Current，連同每筆 Current 的 `previousSessionIdHash` 指向的 Grace 與 ZSET 索引一起清除。這項操作和既有輪轉 Lua 在同一 Redis instance 上依序執行。HTTP 驗證與輪轉沿用既有 Session 資料格式。
4. **主動斷開 Socket。** 在帳號鎖內斷開該帳號已登記在撤銷範圍內的所有連線。握手通過第一階段驗證後，先登記到可供撤銷的伺服器端範圍，再重新核對 Redis Session。二次驗證通過後才加入通知等業務 room、啟用業務事件。已登記的連線會被掃描斷開，晚登記的舊連線會在二次驗證被拒絕。新登入的 Session 簽發會等到此次重設釋放帳號鎖。
5. **提交新密碼。** Redis 撤銷與 Socket 斷線完成後，在 PostgreSQL 更新 `passwordHash`。確認提交成功後釋放帳號鎖，再清理本次使用的 token。清理時須確認仍在操作同一 token，避免誤刪後續啟用的連結。最後排入密碼變更通知，引導使用者以新密碼手動登入。

已通過 HTTP Guard 的請求可能在重設後完成。全裝置撤銷涵蓋新的 HTTP 驗證、建立中的 Socket 握手與已建立的 Socket。擴成多 API instance 前，需要跨程序的帳號操作協調與 Socket.IO 跨 instance 撤銷。

## 4. 失敗與重試

| 情況 | 處理 |
| --- | --- |
| 等待帳號鎖超時 | 結束本次請求，給可重試的回饋。尚未取得鎖的請求不進入撤銷或密碼更新。 |
| Redis 撤銷未確認成功 | 停止重設，保留舊密碼。Redis 回應逾時時，使用者可能已被登出。 |
| Redis 撤銷成功，PostgreSQL 確認回滾 | 所有舊裝置可能已登出，舊密碼仍有效。原連結若仍是最新、尚未到期，可以重試。 |
| PostgreSQL 提交結果不明 | 在允許該帳號簽發新 Session 前，確認前一筆 DB 寫入已結束。避免自動重跑整個重設流程。畫面引導使用者先試新密碼，必要時重新申請。第一版以密碼指紋防止重複使用，不保存重設操作收據。 |
| PostgreSQL 已提交，Redis token 清理失敗 | 舊 token 帶的密碼指紋已不符，再次提交會在撤銷 Session 前被拒絕。 |
| 密碼變更通知入列或寄送失敗 | 依既有寄信流程記錄與處理。密碼已更新，使用者仍可用新密碼登入。 |

## 5. 實作順序

| 步驟 | 交付 | 狀態 |
| --- | --- | --- |
| 1 | 申請 endpoint、共用 contracts、Email 冷卻與獨立 IP 限流。路由提案為 `POST /auth/forgot-password`，一般受理回 `202`。 | 待實作 |
| 2 | 重設信 job、Redis token 與 TTL、Worker 啟用最新連結、寄送重試及 token 遮蔽。先用既有 E2E 的 SMTP 測試替身驗證。 | QueueService 去重與 BullMQ 重試已驗證，Worker token 待實作 |
| 3 | 帳號鎖、等待上限、登入簽發前重查 hash、重設後端流程。`POST /auth/reset-password` 接收 `{ token, password }`。 | API 與密碼更新已接線。提交後清理與 DB 提交結果不明的查核待補。 |
| 4 | Redis Lua 全裝置撤銷、Socket 握手二次驗證及主動斷線。此步與步驟 3 一起交付，驗收登入、輪轉及握手的併發行為。 | 待實作 |
| 5 | 前端申請與重設頁、成功後前往登入、其他裝置確認 Session 失效，以及密碼變更通知。 | 待實作 |

重設 API 的 request 與回應見 [HTTP API](../reference/http-api.md#post-authreset-password)。Decision pending 保留 DB 提交結果不明的查核機制與前端連結的 token 傳遞格式。

## 6. 驗收案例

| 範圍 | 驗收 |
| --- | --- |
| 申請與限流 | 已驗證 `LOCAL`、未驗證、非 `LOCAL` 與不存在的 Email 收到一致的公開受理結果。對同一正規化 Email 併行申請只排入一封信。同一 IP 第 21 次回 `429`，且獨立於登入、註冊計數。 |
| 有效期與寄信重試 | 新信排隊期間舊連結仍可用。新連結啟用後舊連結失效。舊 job 晚到或重試不得重新啟用舊連結，重試不得延長原到期時間。已過期工作不再啟用或寄送連結。 |
| 並行重設 | 同一連結並行提交只有一次成功。控制 Worker 啟用新連結與 API 鎖內檢查的先後順序，驗證新連結先啟用時舊連結被拒絕，以及舊連結先通過時可以完成。 |
| 全裝置 Session | 同一帳號至少兩個裝置，其中一個已輪轉。重設後舊 Current 和 Previous Grace 都被拒絕，Redis 不殘留相應的索引或 Hash。另一帳號的 Session 可繼續使用。 |
| Socket 握手與斷線 | 舊裝置已連線的 Socket 被斷開。令另一個舊 Socket 在初次驗證後、登記前暫停，等重設掃描完成才繼續，驗證它無法加入業務 room。使用新密碼登入後可建立新的 Socket 連線。 |
| 登入與重設競態 | 讓舊密碼登入在 bcrypt 通過後暫停，等重設完成再繼續，確認無法簽發 Session。同帳號等待鎖達上限時回可重試結果，其他帳號仍可登入。 |
| 失敗與恢復 | 驗證 Redis 撤銷失敗時密碼未更新、DB 明確回滾時原連結可以重試、DB 結果不明時不會補發舊 Session，以及 DB 成功但 token 清理失敗時，重送舊連結不會影響新 Session。 |
| 使用者回饋與 log | 成功畫面引導手動登入，變更通知送出。通知失敗時新密碼仍可用。API、Worker 與反向代理 log 都不含原始 token 或密碼。 |
