# 忘記密碼與全裝置登出

規格確認於 2026-12-02（第一版適用於單一 API instance；2026-12-09 已升級支援多 API instance，見 [Multi-Instance 規格](../architecture/multi-instance.md)）。沿用 [Redis Session](../architecture/session.md)、[Socket.IO 驗證](../architecture/socketio-auth.md)、[登入與註冊限流](rate-limit.md) 以及 [BullMQ 寄信 Worker](email-verification-worker.md)。

## 1. 申請與寄信

- 只有已驗證 Email 的 `LOCAL` 帳號能重設密碼。申請使用正規化後的 Email。符合資格、資格不符、帳號不存在及 Email 冷卻中，均回傳一致的公開受理結果。處理流程也應避免透過回應時間暴露帳號狀態。
- 同一 Email 每 60 秒最多排入一次重設工作。每個 IP 每小時最多提交 20 次申請，超過回 `429`。IP 計數與登入、註冊分開，Email 冷卻中的申請也計入 IP 上限。Email 冷卻對所有正規化後的 Email 使用同一規則。
- 使用現有 `email` queue、Worker 和 SMTP transporter，新增重設信與密碼變更通知各自的 job。受理表示收到申請，實際寄送由 Worker 執行。
- 重設信 job 以正規化後的 Email 摘要做 BullMQ Simple Mode 去重。同一 Email 的 job 在排隊、執行或等待自動重試時，後續申請沿用既有 job 並回 `202`。job 完成或用完重試次數後，符合限流條件的新申請可以建立新 job。每個 job 最多執行兩次，第一次失敗後由 BullMQ 延遲 1 秒重試。

## 2. Redis Token 與最新連結

- 重設 token 使用安全的隨機值，與驗證信 token 分開。Redis 保存可用於驗證的 token hash、帳號、密碼指紋、請求順序及到期時間。密碼指紋為簽發時 `passwordHash` 的 SHA-256 摘要，只在重設流程使用。
- 到期時間從 token 建立起算，預設 15 分鐘，由 `PASSWORD_RESET_EXPIRE_MINUTE` 設定。Worker 重試沿用同一 token、簽發時的密碼指紋與原到期時間。已到期的工作不得再啟用連結。
- Worker 在準備寄信時原子啟用新連結，舊連結此時失效。新工作排隊期間，原本最新且未過期的連結仍可使用。舊 job 晚到或重試時不得覆蓋較新的啟用紀錄。新連結啟用後若 SMTP 最終失敗，舊連結仍維持失效。
- 提交重設時，API 在取得帳號鎖後確認連結當下仍是最新、尚未到期，且與目前密碼指紋相符。這個檢查是並行時的判定點。新連結若先啟用，舊連結被拒絕。舊連結若先通過檢查，這次重設可以完成。密碼成功更新後，任何綁定舊密碼指紋的連結均失效。

## 3. 帳號鎖與全裝置撤銷

登入簽發與密碼重設共用依帳號分開的分散式 Redis 帳號鎖（`RedisLockService.withLock`，key `lock:auth:account:{userId}`，10 秒 TTL，2026-12-09 由單機進程內鎖升級）。等待只發生在取得鎖時，上限為 2 秒（每 50ms 重試）。鎖在操作結束後釋放。bcrypt 計算安排在取得鎖前，避免拉長等待。

1. **登入簽發。** 完成 bcrypt 比對後，取得帳號鎖並重查當前 `passwordHash`。只有當它仍是最初用於驗證的 hash，才能建立 Redis Session。這能阻止已驗過舊密碼的並行登入在重設後補發 Session。
2. **重設前檢查。** 取得帳號鎖後重查帳號資格與目前密碼指紋，再用同一次 Redis 檢查確認 token 是最新、尚未到期，且指紋相符。檢查通過才開始撤銷。
3. **批次刪除 Session。** 用一支 Redis Lua 從 `user:sessions:{userId}` 取得所有 Current，連同每筆 Current 的 `previousSessionIdHash` 指向的 Grace 與 ZSET 索引一起清除。這項操作和既有輪轉 Lua 在同一 Redis instance 上依序執行。HTTP 驗證與輪轉沿用既有 Session 資料格式。
4. **主動斷開 Socket。** 在帳號鎖內斷開該帳號已登記在撤銷範圍內的所有連線。握手通過第一階段驗證後，先登記到可供撤銷的伺服器端範圍，再重新核對 Redis Session。二次驗證通過後才加入通知等業務 room、啟用業務事件。已登記的連線會被掃描斷開，晚登記的舊連線會在二次驗證被拒絕。新登入的 Session 簽發會等到此次重設釋放帳號鎖。
5. **提交新密碼。** Redis 撤銷與 Socket 斷線完成後，沿用 `updateMany()`，依帳號 ID、帳號資格與舊 `passwordHash` 更新密碼。更新筆數為 1 才視為成功。確認提交成功後釋放帳號鎖，再清理本次使用的 token。清理時須確認仍在操作同一 token，避免誤刪後續啟用的連結。最後排入密碼變更通知，引導使用者以新密碼手動登入。

已通過 HTTP Guard 的請求可能在重設後完成。全裝置撤銷涵蓋新的 HTTP 驗證、建立中的 Socket 握手與已建立的 Socket。2026-12-09 已透過 Redis 帳號鎖與 Socket.IO Redis Adapter `serverSideEmitWithAck` 完成跨多 API instance 協調與撤銷（見 [Multi-Instance 規格](../architecture/multi-instance.md) 與 `test/multiInstance.e2e.spec.ts`）。

## 4. 失敗與重試

| 情況 | 處理 |
| --- | --- |
| 等待帳號鎖超時 | 結束本次請求，給可重試的回饋。尚未取得鎖的請求不進入撤銷或密碼更新。 |
| Redis 撤銷未確認成功 | 停止重設，保留舊密碼。Redis 回應逾時時，使用者可能已被登出。 |
| Redis 撤銷成功，PostgreSQL 確認回滾 | 所有舊裝置可能已登出，舊密碼仍有效。原連結若仍是最新、尚未到期，可以重試。 |
| PostgreSQL 已提交，Redis token 清理失敗 | 舊 token 帶的密碼指紋已不符，再次提交會在撤銷 Session 前被拒絕。 |
| 密碼變更通知入列或寄送失敗 | 依既有寄信流程記錄與處理。密碼已更新，使用者仍可用新密碼登入。 |

## 5. 實作順序

| 步驟 | 交付 | 狀態 |
| --- | --- | --- |
| 1 | `POST /auth/forgot-password`、共用 contracts、Email 冷卻與獨立 IP 限流。一般受理回 `202`。 | 完成。公開回應一致、正規化 Email 去重及 IP 限流 E2E 通過，已量測不同帳號資格的回應時間。 |
| 2 | 重設信 job、Redis token 與 TTL、Worker 啟用最新連結及寄送重試。 | 完成。實際重設信已收到，BullMQ 重試、舊工作晚到、最新連結與過期行為 E2E 通過。 |
| 3 | 帳號鎖、等待上限、登入簽發前重查 hash、重設後端流程。`POST /auth/reset-password` 接收 `{ token, password }`。 | 完成。並行重設、登入與重設交錯、鎖逾時、新舊連結交錯及故障恢復 E2E 通過。 |
| 4 | Redis Lua 全裝置撤銷、Socket 握手二次驗證及主動斷線。此步與步驟 3 一起交付，驗收登入、輪轉及握手的併發行為。 | 完成。雙裝置 HTTP Session 撤銷、輪轉與撤銷交錯、Socket 斷線與重連 E2E 通過。 |
| 5 | 前端申請與重設頁、成功後手動前往登入，以及密碼變更通知。 | 完成。8 張 SVG 已在 Figma v18 生成，兩個 Vue 頁面已完成，使用者實測重設頁可用。通知成功、入列失敗與 SMTP 重試耗盡 E2E 通過。 |

重設信連結沿用 `/resetPassword/<token>`。重設 API 的 request 與回應見 [HTTP API](../reference/http-api.md#post-authreset-password)。

前端從登入頁的「忘記密碼？」進入 `/forgotPassword`。`202` 顯示一致的受理提示，`429` 依 `retryAfterSeconds` 停用送出並顯示倒數。公開重設頁從連結讀取 token，送出後依回應切換至失效或成功畫面。使用者可重新申請或選擇「前往登入」。[SVG 清單](../../design/README.md#source-of-truth) · [Figma 對照](../../figma-plugin/README.md#v18-password-recovery-source-to-output-manifest)

## 6. 驗收案例

2026-12-04，第一版單一 API instance 的忘記密碼功能完成驗收。使用者確認收到實際重設信，並回報重設頁可用。前端 Vitest 與 Chrome 模擬 API 已涵蓋申請受理、限流倒數、重設成功、連結失效與 `503` 重試。

忘記密碼驗收當次的後端回歸以隔離 PostgreSQL、Redis 與 SMTP mock 執行。E2E 共 7 個 suites、81 個案例通過，其中 Auth 28 個、Socket 20 個。後端單元測試 602 個通過、2 個略過，`tsc --noEmit` 通過。

| 範圍 | 驗收 | 實測結果 |
| --- | --- | --- |
| 申請與限流 | 已驗證 Email 的 `LOCAL` 帳號、未驗證帳號、非 `LOCAL` 帳號與不存在的 Email 收到一致的公開受理結果。對同一正規化 Email 併行申請只排入一封信。同一 IP 第 21 次回 `429`，且獨立於登入、註冊計數。 | 四種帳號資格與 Email 冷卻的公開回應一致，均為 `202`，只有符合資格者收到重設信。並行申請及冷卻結束後重送都維持單一工作。同一 IP 的第 21 次申請回 `429`，冷卻中的申請也計數，登入與註冊仍可用。 |
| 有效期與寄信重試 | 新信排隊期間舊連結仍可用。新連結啟用後舊連結失效，即使該封信最後寄送失敗。舊 job 晚到或重試不得重新啟用舊連結，重試不得延長原到期時間。已過期工作不再啟用或寄送連結。 | 驗證 Redis token hash 與 TTL、BullMQ 自動重試沿用同一 token 及絕對到期時間，以及重試等待期間的去重。新信寄送重試耗盡後，舊 job 仍無法啟用舊連結。過期 job 未啟用 token 或寄信，提交過期連結回 `400` 且原 Session 可用。 |
| 並行重設 | 同一連結並行提交只有一次成功。控制 Worker 啟用新連結與 API 鎖內檢查的先後順序，驗證新連結先啟用時舊連結被拒絕，以及舊連結先通過時可以完成。 | 兩個請求都先從 Redis 讀到同一個有效 token，結果為一個 `200` 和一個 `400`（`PasswordResetTokenInvalid`），只有成功請求提交的密碼能登入。循序重送回 `400`。Worker 先啟用新連結時舊請求回 `400`，API 先驗證舊連結時重設回 `200`，綁定舊密碼指紋的新連結隨後失效。 |
| 全裝置 Session | 同一帳號至少兩個裝置，其中一個已輪轉。重設後舊 Current 和 Previous Grace 都被拒絕，Redis 不殘留相應的索引或 Hash。另一帳號的 Session 可繼續使用。 | 兩個裝置的 Current 及輪轉前 Grace 都回 `401`，Redis Hash 與帳號 ZSET 已清除，另一帳號仍回 `200`。輪轉先完成時，新的 Current 和舊 Grace 一起撤銷。撤銷先完成時，進行中的輪轉回 `401`，未產生新 Session。 |
| Socket 握手與斷線 | 舊裝置已連線的 Socket 被斷開。令另一個舊 Socket 在初次驗證後、登記前暫停，等重設掃描完成才繼續，驗證它無法加入業務 room。使用新密碼登入後可建立新的 Socket 連線。 | 兩個 Socket E2E 通過。重設 API 斷開同帳號的兩個已連線裝置，另一帳號保持連線。初次驗證後暫停的舊握手在重設完成後被拒絕，未加入使用者 room。使用新密碼登入後可建立新連線並加入使用者 room。 |
| 登入與重設競態 | 讓舊密碼登入在 bcrypt 通過後暫停，等重設完成再繼續，確認無法簽發 Session。同帳號等待鎖達上限時回可重試結果，其他帳號仍可登入。 | 通過 bcrypt 的舊密碼登入在重設後回 `401`，未簽發 Session。同帳號登入等待帳號鎖至少 2 秒後回 `503`，Redis 無新 Session 索引。另一帳號在鎖釋放前已登入並讀取使用者資料。 |
| 失敗與恢復 | 驗證 Redis 撤銷失敗時密碼未更新、DB 明確回滾時原連結可以重試，以及 DB 成功但 token 清理失敗時，重送舊連結不會影響新 Session。 | Redis 撤銷指令未執行時重設回 `500`，舊密碼與 Session 仍有效。PostgreSQL 寫入明確回滾時重設回 `500`，舊密碼與原連結仍可使用。token 清理失敗時仍寄通知，重送舊連結回 `400`，新 Session 仍有效。 |
| 使用者回饋與通知 | 成功畫面引導手動登入，變更通知送出。通知失敗時新密碼仍可用。 | 使用者已實測重設頁。變更通知入列失敗時重設仍回 `200`，SMTP 三次寄送皆失敗後新密碼仍可登入。DTO 錯誤回應已驗證會遮蔽欄位原值。 |

驗收依據見 [Auth E2E](../../backend/test/auth.e2e.spec.ts)、[Socket E2E](../../backend/test/socket.e2e.spec.ts)、[Worker 單測](../../backend/src/worker/emailWorker.service.spec.ts)、[忘記密碼前端測試](../../frontend/src/views/forgotPasswordView/forgot-password.spec.ts) 與 [重設密碼前端測試](../../frontend/src/views/resetPasswordView/reset-password.spec.ts)。

### 申請回應時間實測

2026-12-04，在本機隔離環境直接呼叫 API，交錯送出五種狀態的請求。每輪每組先暖機 20 筆，再量測 120 筆，共兩輪。量測期間提高隔離 API 的 IP 限流上限，保留 Email 冷卻規則，Worker 於量測結束後啟動。所有樣本都回 `202`，公開回應內容一致。

| 帳號狀態 | 第一輪中位數 | 第二輪中位數 |
| --- | ---: | ---: |
| 已驗證 Email 的 `LOCAL` 帳號 | 3.035 ms | 3.202 ms |
| 未驗證的 `LOCAL` 帳號 | 3.007 ms | 3.212 ms |
| `GOOGLE` 帳號 | 3.064 ms | 3.246 ms |
| 帳號不存在 | 3.054 ms | 3.349 ms |
| Email 冷卻中 | 2.110 ms | 2.348 ms |

四種帳號資格的組間中位數差距每輪最多 0.15 ms，本機樣本未觀察到明顯的資格差異。冷卻中請求的中位數約快 0.9–1.0 ms。這些數據來自本機隔離環境。
