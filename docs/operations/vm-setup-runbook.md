# Production VM 初始化 Runbook

最後更新：2026-11-27。依第一台 VM（e2-micro、asia-east1、Ubuntu 26.04，已刪除）實際操作整理；2026-11-27 起依[部署計畫 §0.1](deployment.md) 重建（e2-medium、靜態 IP、`kanban-app`、部署帳號 `deploy`）。新建 production VM 時依序執行本文件；部署架構與 CD 流程見[部署現況](deployment.md#0-目前實作現況cicd-mvp)。

本文件不得放入真實密碼、Token 或私鑰。

## 1. VM 上的目錄與資源

```text
/app/                         擁有者為部署帳號，部署不需 sudo
├── compose.prod.yml          CD 以 scp 傳入，與 repo 同步
├── compose.yml               CD 以 cp 從 compose.prod.yml 複製，docker compose 預設讀取此檔
├── .env                      CD 寫入 IMAGE_TAG=<commit SHA>，只供 compose 變數替換
├── .env.seq                  手動建立，chmod 600；只注入 Seq 容器
├── tls/                      Cloudflare Origin CA 憑證與私鑰，唯讀掛入 frontend
└── backend/
    └── .env.prod             手動建立，chmod 600；注入 backend／worker／postgres 容器
```

| Docker 資源 | 名稱 | 內容 |
| --- | --- | --- |
| Volume | `kanban-prod_kanban-postgres` | PostgreSQL 資料 |
| Volume | `kanban-prod_kanban-redis` | Redis 資料（Session、BullMQ） |
| Volume | `kanban-prod_kanban-seq` | Seq 設定與日誌 |
| Network | `kanban-prod_default` | 正式環境容器的內部網路 |

`/app/backend/.env.prod`、`/app/.env.seq` 和 `/app/tls/` 由部署者維護。Compose 檔案和 `/app/.env` 由 CD 產生或覆蓋。

## 2. 建立 VM

GCP Console → Compute Engine → 建立 VM 執行個體。

| 設定 | 建議值 | 說明 |
| --- | --- | --- |
| 區域 | `asia-east1`（台灣） | 延遲最低。此區域不在 e2-micro 免費額度內 |
| 機型 | **`e2-medium`**（2 vCPU 共用核心、4 GB；部署計畫 Q1）。負載上升後再升級 `e2-standard-2`（2 vCPU、8 GB） | 同一台 VM 執行 Postgres、Redis、backend、worker 與 Nginx，e2-small（2 GB、無 swap）容易被 OOM。機型可在 VM 停止後直接變更，磁碟、資料與靜態 IP 皆保留，依 `docker stats` 的實際用量調整 |
| 作業系統 | Ubuntu LTS（前一台為 26.04） | Docker 官方 apt repository 支援 |
| 開機磁碟 | 30 GB 以上 | 每次部署會下載新 image，舊版由 `docker image prune -af` 清除 |
| 防火牆 | 勾選「允許 HTTP 流量」與「允許 HTTPS 流量」 | 未勾選時外部連不到 80／443 |
| 外部 IP | **建立時即保留靜態 IP**：網路介面 → 外部 IPv4 位址 → 保留靜態外部 IP 位址（區域與 VM 相同，`asia-east1`） | 臨時 IP 在 VM 停止再啟動後會改變，連帶需要更新 `SSH_HOST` Secret 與 `FRONTEND_URL` |
| 安全殼層金鑰 | 貼上 `~/.ssh/kanban_deploy.pub` 整行（§3） | 公鑰註解 `deploy` 會成為 VM 登入帳號 |
| 服務帳號 | `kanban-app`（先依 §10.1 建立） | 頭像存取 GCS 用；不使用預設的 Compute 服務帳號。變更服務帳號必須先停機，建立時就要選好 |
| 存取範圍（scope） | `cloud-platform`（完整存取所有 Cloud API） | 預設 scope 的 storage 只有唯讀，即使 IAM 已授權仍無法上傳；實際權限由 IAM 控制 |

靜態 IP 未綁定執行中的 VM 時仍會計費；刪除 VM 時一併釋放。

## 3. 設定 SSH 金鑰

2026-11-27 起部署金鑰改在 Mac 產生（部署計畫 Q4）；Windows 上的舊金鑰隨舊 VM 作廢。passphrase 兩次直接 Enter（CD 使用，不能有 passphrase）：

```bash
ssh-keygen -t ed25519 -C "deploy" -f ~/.ssh/kanban_deploy
```

`-C` 的值會被 GCP 當作 VM 登入帳號（部署計畫 Q11：`deploy`），也是 GitHub Secret `SSH_USER` 的值。私鑰 `~/.ssh/kanban_deploy` 的完整內容貼到 GitHub Secret `SSH_PRIVATE_KEY`；私鑰不放進 repo、不傳給他人。

加入公鑰：建立 VM 時在「安全殼層金鑰」貼上 `~/.ssh/kanban_deploy.pub` 整行；VM 已建立時改從 VM 詳細資料 → 編輯 → 安全殼層金鑰 → 新增項目。

驗證：

```bash
ssh -i ~/.ssh/kanban_deploy deploy@<靜態 IP>
```

中繼資料中的金鑰不會過期。只用 GCP 網頁 SSH 時，臨時金鑰過期後 guest agent 可能把帳號移出 `google-sudoers`，出現 `sudo: I'm sorry ... I'm afraid I can't do that`；`getent group google-sudoers` 看不到帳號時，關閉 SSH 視窗重新連線即可。

## 4. 安裝 Docker

依 [Docker 官方文件](https://docs.docker.com/engine/install/ubuntu/)：

```bash
sudo apt update
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
```

加入 `docker` 群組後**必須重新登入 SSH** 才會生效。不要使用 `chmod 666 /var/run/docker.sock`。

驗證：

```bash
docker run --rm hello-world
docker compose version
```

建議同時套用系統更新：`sudo apt upgrade -y`，有 kernel 更新時 `sudo reboot`。

## 5. 建立 /app

```bash
sudo mkdir -p /app/backend
sudo chown -R $USER:$USER /app
ls -ld /app
```

`ls -ld` 應顯示擁有者為部署帳號。之後 CD 以同一帳號登入寫入 `/app`，不需 sudo。

## 6. 建立 /app/backend/.env.prod

先產生資料庫密碼。使用 hex 避免 `@`、`/`、`#` 破壞 `DATABASE_URL`：

```bash
openssl rand -hex 24
```

建立檔案：

```bash
nano /app/backend/.env.prod
chmod 600 /app/backend/.env.prod
```

範本為 repo 的 [`backend/.env.prod.example`](../../backend/.env.prod.example)：VM 上沒有 repo，把範本內容貼進 `nano` 後填入留空的值。第一階段（部署計畫 §0.1）的值：

| 變數 | 第一階段的值 |
| --- | --- |
| `FRONTEND_URL` | `http://<靜態 IP>`（Q8；第二階段改為 `https://nagareboard.com`） |
| `POSTGRES_PASSWORD`／`DATABASE_URL` | `openssl rand -hex 24` 產生的同一組密碼 |
| `SMTP_USER`／`MAIL_FROM` | 專用寄信 Gmail 帳號（Q9），兩者相同 |
| `SMTP_PASSWORD` | 該帳號的應用程式密碼（需先開啟兩步驟驗證） |
| `AVATAR_*` | 照範本：`gcs`、`flowboard-prod-avatar-media`、`flowboard-prod-avatar-temp`、`https://media.nagareboard.com`（Q2） |
| `TRUST_PROXY_HOPS` | `1`（只有 Nginx 一層；第二階段加上 Cloudflare 後改為 `2`） |

| 變數 | 注意事項 |
| --- | --- |
| `PORT` | 必填 `4001`。未設定時預設 3000，Nginx 會連不到 backend |
| `FRONTEND_URL` | 瀏覽器實際開啟的網址，用於 CORS、Socket.IO origin 與驗證信連結；不可有結尾 `/` |
| `DATABASE_URL`／`REDIS_URL` | host 使用 compose service 名稱 `postgres`、`redis`，不可用 `localhost` |
| `POSTGRES_*` | 只在 postgres volume 第一次初始化時生效，之後修改不會變更資料庫密碼。第一次部署前就要決定 |
| `SMTP_PORT` | 必須 `465`。`email.service.ts` 寫死 `secure: true`，587 會 TLS 握手失敗 |
| `SMTP_PASSWORD` | Gmail 應用程式密碼，不是登入密碼 |
| `GCS_CLIENT_EMAIL`／`GCS_PRIVATE_KEY` | **不可設定**：正式環境以 VM 附加的 `kanban-app` 存取 GCS，設定了會啟動失敗（`env.ts` 規則 4） |
| `AVATAR_STORAGE_DRIVER` | 必須是 `gcs`；`local` 在 `NODE_ENV=production` 會啟動失敗（`env.ts` 規則 1） |
| 格式 | `=` 前後不可有空格，行首不可有空白，值不加 `<>` |

`.env.prod` 不進 git、不進 image，請另存於密碼管理工具，刪除 VM 前先備份。

### 6.1 初始化 Seq

第一次部署包含 Seq 的版本前，以 `deploy` 登入 VM，執行下列指令。輸入 Seq 專用的管理員密碼後，指令會將雜湊寫入權限為 `600` 的 `/app/.env.seq`。既有檔案會保留。

```bash
(
  set -eC -o pipefail
  umask 077
  read -rs -p 'Seq admin password: ' seq_admin_password
  printf '\n'
  test -n "$seq_admin_password"
  seq_admin_hash=$(printf '%s\n' "$seq_admin_password" | docker run --rm -i datalust/seq:2026.1 config hash)
  test -n "$seq_admin_hash"
  printf 'SEQ_FIRSTRUN_ADMINPASSWORDHASH=%s\n' "$seq_admin_hash" > /app/.env.seq
)
```

Seq 啟動後，在 Mac 本機開啟 SSH tunnel，將 `VM_STATIC_IP` 換成 VM 的靜態 IP。

```bash
ssh -N -L 15341:127.0.0.1:5341 -i ~/.ssh/kanban_deploy deploy@VM_STATIC_IP
```

瀏覽器開啟 `http://127.0.0.1:15341`，用 `admin` 和剛才設定的密碼登入。觸發一個 API 請求，再到 Seq 確認能查到 `service = 'api'` 與 `service = 'worker'` 的日誌。Seq 以獨立 volume 保存日誌，與應用程式共用 VM，記憶體上限為 1 GiB。

### 6.2 安裝原站 HTTPS 憑證

部署啟用 HTTPS 的版本前，將 `nagareboard.com` 的 Cloudflare Origin CA 憑證和配對的私鑰以 PEM 格式放在 VM 的 `/app/tls/`，分別命名為 `nagareboard.com.crt` 和 `nagareboard.com.key`。私鑰設為 `600` 並留在 VM。正式 Compose 將目錄唯讀掛入 Nginx，同時開放 `80` 和 `443`。

先保留根網域 A 記錄的「僅 DNS」狀態。待新版本部署且原站 `443` 可以提供對應憑證後，將 `FRONTEND_URL` 改為 `https://nagareboard.com`，依 §9 重建 backend 和 worker。接著在 Cloudflare 選擇 **Full (strict)**，再啟用根網域的 Proxy。確認 HTTPS 可用後啟用 **Always Use HTTPS**，並驗證登入和 Socket.IO。[Cloudflare Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

## 7. 接上 CD

1. GitHub repo → Settings → Secrets and variables → Actions，更新三個 Secret：`SSH_HOST`＝靜態 IP、`SSH_USER`＝`deploy`、`SSH_PRIVATE_KEY`＝`~/.ssh/kanban_deploy` 私鑰全文（§3）。
2. 若先前停用了 cd workflow：Actions → cd → 右上角「⋯」→ Enable workflow。
3. 觸發部署：push 到 `main`，或在 Actions 找到最近一次成功的 cd 執行紀錄，按 Re-run all jobs（部署同一個 commit）。

第一次部署時 backend 會在啟動前執行 `prisma migrate deploy`，於空資料庫建立全部資料表。`compose.prod.yml` 由 CD 自動傳入，不需手動複製。

## 8. 驗證

VM 上：

```bash
cd /app
docker compose ps        # 含 Seq 時六個容器皆為 Up，postgres／redis 為 healthy
cat .env                 # IMAGE_TAG 等於本次部署的 commit SHA
docker compose images    # frontend／backend／worker 的 TAG 皆為同一個 SHA
docker compose logs backend --tail 50
docker compose logs worker --tail 50
```

外部：

| 請求 | 預期 |
| --- | --- |
| `GET /` | 200，前端頁面 |
| `GET /v1/api/user/userInfo` | 401，`Unauthenticated` envelope（代表 Nginx → backend → DB／Redis 正常） |
| `GET /socket.io/?EIO=4&transport=polling` | 200，回傳含 `sid` 的 handshake |
| 註冊新帳號 | 收到驗證信；收不到時先看垃圾郵件匣，再看 worker log |

Worker log 會印出 job 資料（含驗證 token），分享 log 前先移除 token。

## 9. 修改設定後

| 情境 | 指令 |
| --- | --- |
| 修改 `.env.prod` | `docker compose up -d --force-recreate backend worker`（`restart` 不會重新讀取 `env_file`） |
| 退回指定版本 | `echo "IMAGE_TAG=<舊 SHA>" > .env && docker compose pull && docker compose up -d`；migration 不會倒退 |

## 10. 尚未完成、建立新 VM 時一併處理

- 網域與 HTTPS：規劃使用 Cloudflare（Proxy、SSL 模式 Full (strict)、Origin Certificate 裝在 Nginx），compose 開放 443，`FRONTEND_URL` 改為 `https://`。未完成前，以 `http://IP` 存取時 secure Cookie 不會被儲存，無法登入。
- ~~`compose.prod.yml` 加入 `restart: unless-stopped`~~：2026-11-27 已加入五個服務（部署計畫 Q6）；驗收時以 `sudo reboot` 確認。
- Avatar 上線前（見 [avatar 規格 §0.4](../features/avatar.md) 步驟 11–12）：正式環境使用 GCP Cloud Storage，backend 與 worker 都直接存取 GCS，**不需共用 volume**，Nginx 也不需 `/media`。GCS 設定見 §10.1；Cloudflare `media.<網域>` 以 Worker 代理到 media bucket，需在網域與 HTTPS 完成後進行，細節待定。

### 10.1 Avatar 的 GCS 設定清單（Console 手動建立）

規則與理由見 [avatar 規格 §0.4.4](../features/avatar.md)。全部 bucket 位置為 `asia-east1` 單一區域。Bucket 名稱全球唯一，已被使用時在名稱後加上 GCP 專案 ID，並同步修改此表與 avatar 規格。

**Bucket**

| Bucket | 存取控管 | 公開存取 | 生命週期 | Soft delete |
| --- | --- | --- | --- | --- |
| `flowboard-prod-avatar-media` | Uniform | 不強制 public access prevention，`allUsers` 授予 `roles/storage.legacyObjectReader`，可用完整網址讀取物件 | 無 | 預設 7 天 |
| `flowboard-prod-avatar-temp` | Uniform | 強制 public access prevention | Delete，`age: 1` | 關閉 |
| `flowboard-dev-avatar-media` | Uniform | 不強制 public access prevention，`allUsers` 授予 `roles/storage.objectViewer` | 無 | 關閉 |
| `flowboard-dev-avatar-temp` | Uniform | 同 prod temp | Delete，`age: 1` | 關閉 |

生命週期規則修改後最多 24 小時才生效，刪除時間不保證。

**服務帳號**

| 服務帳號 | 授權（在 bucket 上設定，不在專案層級） | 用途 |
| --- | --- | --- |
| `kanban-app` | 兩個 prod bucket：`roles/storage.objectUser` | 正式 VM（§2：建立 VM 時選擇，scope `cloud-platform`） |
| `kanban-dev` | 兩個 dev bucket：`roles/storage.objectUser` | 本機開發。組織政策禁止建立金鑰，改以 gcloud ADC 模擬：啟用 IAM Service Account Credentials API；在 `kanban-dev` 上授予開發者帳號「服務帳戶憑證建立者」；`gcloud auth application-default login --impersonate-service-account kanban-dev@<專案 ID>.iam.gserviceaccount.com`。`backend/.env` 不設定 `GCS_*`（見 avatar 規格 §0.4.4） |

**`.env.prod` 新增（步驟 12 部署時）**

```env
AVATAR_STORAGE_DRIVER=gcs
AVATAR_MEDIA_BUCKET=flowboard-prod-avatar-media
AVATAR_TEMP_BUCKET=flowboard-prod-avatar-temp
AVATAR_PUBLIC_BASE_URL=https://media.<網域>
```

修改後依 §9 重新建立 backend 與 worker 容器。

## 11. 下線 VM

1. 備份 `/app/backend/.env.prod` 到密碼管理工具。
2. GitHub Actions 停用 cd workflow，避免合併到 main 時 deploy 因 SSH 逾時失敗。
3. 刪除 VM（磁碟、volume 中的資料庫資料一併刪除）。
4. 釋放靜態 IP。

GHCR image 與 GitHub Secrets 保留。若部署金鑰只存在於下線的那台開發機或已無法取得，依 §3 重新產生並更新 `SSH_PRIVATE_KEY`（2026-11-27 即是如此）。
