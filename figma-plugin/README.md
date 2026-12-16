# Flowboard Figma Development Plugin

這個 Plugin 會把 `../design/*.svg` 與 `../frontend/src/styles/index.css` 已定義的視覺規則，重建為 Figma 原生的 Variables、Styles、Components、Auto Layout 與 Screens。它不會將 SVG 匯入 Canvas。

## Build

```sh
cd "/Volumes/Crucial X9/practice/websocket/kanban/figma-plugin"
npm install
npm run build
```

開發時可改用：

```sh
npm run watch
```

每次完成 build 或 watch 更新後，在 Figma 的 Development Plugin 視窗按 `Reload`。

> 本機 Development Plugin 必須使用 Figma Desktop App。網頁版無法讀取本機 `manifest.json` 與 `dist`；一般 Community Plugin 搜尋也不會列出此 Plugin。

## Import and run

1. 使用 Figma Desktop 開啟既有的 `Flowboard — Native Design System`。
2. 在 Canvas 按右鍵，選擇 `Plugins` → `Development` → `Import plugin from manifest…`。
3. 選取 `/Volumes/Crucial X9/practice/websocket/kanban/figma-plugin/manifest.json`。
4. 選擇 `Plugins` → `Development` → `Flowboard Native Design Generator`。
5. 欄位管理按 `Board · 編輯與封存管理（8 張）`。Board 階段 A+ 的類別與標籤畫面按 `Board Phase A+ · category, labels`；它只更新階段 A+ 區塊。Board 階段 A 的卡片畫面按 `Board Phase A · card dialogs, states`；它只更新階段 A 卡片區塊。頭像設定畫面按 `Avatar Settings · dialog, states, entry`；它只更新頭像區塊。驗證信畫面按 `Email Verification · 4 desktop screens`。`Generate All` 會重建全部 Generator 畫面，僅在要同步整個設計系統時使用。

目前 UI 版本標記為 `v20`。欄位管理的專用按鈕會更新[八張畫面與六組元件](#v20-欄位編輯與封存管理)。

v19 新增 `Board · 新增欄位`。在既有 Flowboard 檔案中按 `Board · 新增欄位`，即可生成桌面與手機設計稿。專用指令沿用文件裡的 Button 元件和色彩變數，重跑時依 Plugin 標記替換新增欄位的元件與畫面。`Generate All` 也包含這兩張畫面。

v18 新增 `Password Recovery · 8 screens`。此指令沿用共用 Button、Input 和既有色彩變數，將品牌元件與狀態圖示 variants 放在 `02 · Components`，並在 `03 · Screens` 的 `Auth / Password Recovery` 建立八張畫面。同一區塊重跑時依 Plugin 的標記替換。`Generate All` 也包含這些畫面。

v17 曾新增 `Board Phase A+ · category, labels` 按鈕：更新 `01 · Foundations` 的共用 tokens／styles，並只替換 `02 · Components` 的 `Board Phase A+ components` 區塊與 `03 · Screens` 的 `Board / Phase A+ Category & Labels` 區塊；需要既有的 Button、Task Card 與 v16 的 `Card Form Field`（先執行過 `Board Phase A` 或 `Generate All` 即可）。`Generate All` 也包含這些畫面。

v16 曾新增 `Board Phase A · card dialogs, states` 按鈕：更新 `01 · Foundations` 的共用 tokens／styles，並只替換 `02 · Components` 的 `Board Phase A components` 區塊與 `03 · Screens` 的 `Board / Phase A Cards` 區塊；需要既有的 Button、Task Card、Notification Trigger、Avatar components（先前執行過 `Generate All` 即可）。`Generate All` 也包含這些畫面。

v15 曾新增 `Avatar Settings · dialog, states, entry` 按鈕：更新 `01 · Foundations` 的共用 tokens／styles，並只替換 `02 · Components` 的 `Avatar Settings components` 區塊與 `03 · Screens` 的 `Account / Avatar Settings` 區塊；需要既有的 Button 與 Project Card components（先前執行過 `Generate All` 即可）。`Generate All` 也包含這些畫面。

v14 曾新增驗證信畫面。新增 `Email Verification · 4 desktop screens` 按鈕，更新 `01 · Foundations` 的共用 tokens／styles，並只替換 `02 · Components`、`03 · Screens` 裡的驗證信區塊；不重建登入、註冊或其他功能畫面。`Generate All` 也包含這四個狀態。

v13 曾新增其他既有畫面。Workspace 與 Project Overview 已整併為唯一的 `Workspace Project Overview`：Desktop 使用 `Default`／`Selected` master-detail；Tablet／Mobile 使用 `Default`／`Expanded` accordion。未展開卡片只使用 Project list API 資料，展開後才載入成員詳情，並提供「管理成員」與「進入專案」；前端對應 route 為 `/projects/:projectId`，Board 內容目前仍由 `ProjectView` 內的本機假資料呈現。

2026-09-21 新增的 Project pin 已在程式端完成，但尚未加入 v13 的 `Project Card` variants 或 Workspace overview screens；目前以前端行為與 API contract 為真相來源，下次更新 Generator 時再補 Default／Pinned 狀態。

v13 新增 `Project Member Added Notification Detail Dialog` 原生 Component Set，以及 Desktop／Mobile 通知詳情畫面。畫面以 `notificationId` 載入專案、Workspace、邀請者、角色與加入時間，並提供關閉及前往專案操作。

v12 新增 `Project Member Candidate`、`Project Role Option`、`Project Add Member Dialog` 原生 Component Sets，以及 Desktop／Mobile 與 Loading／Empty／Error／Processing 畫面。候選人以 `workspaceMemberId` 送出，已加入專案者顯示 disabled，可指派角色僅有 `EDITOR`／`VIEWER`。

2026-09-12 已在 Figma Desktop 的既有 `Flowboard — Native Design System` 連續執行兩次修正後的 v7 `Generate All`：兩次皆完成 Foundations、Components 與 Screens，未累積重複 generated roots。已確認 Dialog Component Set 有 12 個分開排列的 variants，Screen 使用 Instances，並完成 Dialog states 與 Notification Item interaction contract 的 runtime／visual check。

2026-09-18 已在 Figma Desktop 的既有 `Flowboard — Native Design System` 連續執行兩次 v9 `Generate All`；兩次皆完成 Foundations、Components 與 Screens，未累積重複 generated roots。Workspace Overview 的 Desktop／Tablet／Mobile 畫面亦已完成 runtime／visual check。

2026-09-20 已在 Figma Desktop 的既有 `Flowboard — Native Design System` 連續執行兩次 v13 `Generate All`；兩次皆完成 Foundations、Components 與 Screens，`Flowboard Screens` 未累積重複 generated roots。已確認 `Project Member Added Notification Detail Dialog` 有 Desktop／Mobile 兩個 variants，兩個 Screen 均使用 Instances，並完成 runtime／visual check。


## v20 欄位編輯與封存管理

在既有 Flowboard 檔案執行 `Board · 編輯與封存管理（8 張）`，會選取 `03 · Screens` → `Flowboard Screens` → `Section / Board / Column Management`。四組畫面依序排列，每組左側是桌面版，右側是手機版。兩個封存管理分頁各有自己的畫面，桌面使用 496px 右側面板，手機使用全螢幕。

| 畫面 | Desktop 1440 × 900 | Mobile 390 × 844 | 呈現狀態 |
| --- | --- | --- | --- |
| `Board / Edit Column` | [board-edit-column-dialog.svg](../design/board-edit-column-dialog.svg) | [board-edit-column-dialog-mobile.svg](../design/board-edit-column-dialog-mobile.svg) | 帶入「等待檢視」，選取琥珀黃色票，僅顯示色點、外框與勾號 |
| `Board / Archive Column` | [board-archive-column-dialog.svg](../design/board-archive-column-dialog.svg) | [board-archive-column-dialog-mobile.svg](../design/board-archive-column-dialog-mobile.svg) | 確認封存「等待檢視」與其中 3 張卡片，說明還原方式 |
| `Board / Archived Columns` | [board-archive-columns.svg](../design/board-archive-columns.svg) | [board-archive-columns-mobile.svg](../design/board-archive-columns-mobile.svg) | 搜尋欄位名稱、卡片數、封存時間和還原動作 |
| `Board / Archived Cards` | [board-archive-cards.svg](../design/board-archive-cards.svg) | [board-archive-cards-mobile.svg](../design/board-archive-cards-mobile.svg) | 搜尋卡片標題、原欄色票和名稱、封存時間及原欄封存時的停用提示 |

`02 · Components` → `Board Management components` 包含六組 Component Set。

- `Board Edit Column Dialog` 與 `Board Archive Column Dialog` 各有 Desktop、Mobile 兩種尺寸。編輯表單沿用 `Board Column Swatch` 和 `Button`。
- `Board Archive Action` 分為 Archive、Restore、Blocked。`Board Archive Row` 分為 Column、Card、Blocked。各狀態都有兩種尺寸。
- `Board Archive Sheet` 依 Viewport、Tab 切換欄位或卡片清單。`Board Management Context` 提供封存前的桌面和手機背景，以及封存後的桌面背景。

專用指令先讀取既有 Button、色票和變數，產生並檢查新畫面後才替換帶有 `board-management` 標記的兩個區塊。要保留手動修改，請先把畫面複製到生成區塊外。`Generate All` 與 `Screens` 也已接入此組畫面。

2026-12-13 在 Figma Desktop 的既有 Flowboard 檔案連續執行兩次專用指令。兩次均通過 8/8 畫面尺寸檢查，畫布保留一組欄位管理畫面及原本的新增欄位區塊。抽查手機版封存清單，原欄位名稱可選取為 Noto Sans TC 文字圖層。

## v19 新增欄位

設計稿位於 `03 · Screens` → `Board / Add Column`。

| SVG | Figma 畫面 | 表單狀態 |
| --- | --- | --- |
| [board-add-column-dialog.svg](../design/board-add-column-dialog.svg) | Desktop 1440 × 900 | 名稱已輸入，四個色票排成一列，新增按鈕可用 |
| [board-add-column-dialog-mobile.svg](../design/board-add-column-dialog-mobile.svg) | Mobile 390 × 844 | 名稱為空，色票排成兩列，新增按鈕停用 |

`02 · Components` → `Board Add Column components` 包含 `Board Column Swatch` 與 `Board Add Column Dialog`。色票有桌面和手機尺寸、四種顏色與選取狀態。畫布上的選項只顯示色點，選取時加上勾號與外框。對話框使用 Auto Layout、色票實例及共用 Button 實例。

2026-12-07 在既有 `Flowboard — Native Design System` 中連續執行兩次 v19 的 `Board · 新增欄位`。尺寸檢查通過，畫布上確認兩個對話框的按鈕和色票完整顯示，圖層清單保留一個新增欄位區塊。

## v18 Password Recovery source-to-output manifest

所有畫面位於 `03 · Screens` → `Auth / Password Recovery`，並沿用 [忘記密碼規格](../docs/features/forgot-password.md) 的 `/resetPassword/:token`。

| SVG | Viewport | Figma 畫面狀態 |
| --- | --- | --- |
| [`auth-forgot-password.svg`](../design/auth-forgot-password.svg) | Desktop 1440 × 900 | Request |
| [`auth-forgot-password-accepted.svg`](../design/auth-forgot-password-accepted.svg) | Desktop 1440 × 900 | Accepted |
| [`auth-forgot-password-rate-limited.svg`](../design/auth-forgot-password-rate-limited.svg) | Desktop 1440 × 900 | Rate limited |
| [`auth-reset-password.svg`](../design/auth-reset-password.svg) | Desktop 1440 × 900 | Reset |
| [`auth-reset-password-invalid.svg`](../design/auth-reset-password-invalid.svg) | Desktop 1440 × 900 | Invalid link |
| [`auth-reset-password-success.svg`](../design/auth-reset-password-success.svg) | Desktop 1440 × 900 | Success |
| [`auth-forgot-password-mobile.svg`](../design/auth-forgot-password-mobile.svg) | Mobile 390 × 844 | Request |
| [`auth-reset-password-mobile.svg`](../design/auth-reset-password-mobile.svg) | Mobile 390 × 844 | Reset |

2026-12-04 在既有 `Flowboard — Native Design System` 執行 v18 的專用指令。Plugin 驗證六個桌面 Frame 與兩個手機 Frame 的名稱和尺寸，畫布上也已確認八張畫面齊全。

## v17 Board Phase A+ Category & Labels source-to-output manifest

Board 階段 A+ 的類別與標籤（`docs/features/board.md` §4.5）：一張卡片最多一個類別（14 色），最多 5 個標籤（沒有顏色）。在卡片 Dialog 內直接選取或建立，不做管理頁面。

| Source | Viewport／state | Figma output |
| --- | --- | --- |
| `../design/card-dialog-phase-a-plus.svg` | Desktop `1440 × 900` | `03 · Screens` → `Board / Phase A+ Category & Labels` → `Card Dialog · Phase A+ / Desktop / 1440×900`（看板 backdrop 使用 `Board Card A+` Instances + scrim + `Card Dialog A+` `Mode=Create, State=Default` Instance） |
| `../design/card-taxonomy-states-phase-a-plus.svg` | 規格頁，6 states | 同上 → `Card Category + Label States · Phase A+ / Spec`：看板卡片 4 種組合、類別選單、建立類別與色票、標籤建議、標籤上限與名稱錯誤、VIEWER 唯讀 |

`02 · Components` → `Board Phase A+ components` 新增：

- `Category Chip`：`Color=` 14 色（順序與 contracts `CARD_CATEGORY_COLOR_KEYS` 相同）。
- `Label Chip`：純文字＋移除按鈕。
- `Card Taxonomy Field`：`Kind=Category` × `State=Default|Focused`、`Kind=Labels` × `State=Default|Focused|Limit|Error`。
- `Category Menu`：`State=List`（含「不設定類別」與打勾）、`State=Create`（14 色色票、預覽、7002 上限錯誤）。
- `Label Suggestions`：既有標籤與「建立」選項。
- `Board Card A+`：`Content=Full|CategoryOnly|LabelsOnly|TitleOnly`。
- `Card Dialog A+`：`Mode=Create, State=Default`（加上類別與標籤欄位）、`Mode=Detail, State=ReadOnly`（VIEWER）。

2026-11-03：v17 通過 TypeScript typecheck 與 production build；使用者在 Figma Desktop 執行並確認畫面。修正過一次：在 Hug 寬度的 Auto Layout 列裡放會延展的 spacer，Figma 會把列固定在收縮後的寬度並裁掉後面的內容；選單列改為固定寬度＋`SPACE_BETWEEN`。

## v16 Board Phase A Cards source-to-output manifest

Board 階段 A 的卡片只有標題與描述（`docs/features/board.md` §2）。卡片詳情以對話框呈現，取代完整的 `card-detail.svg` 頁面；完整版設計保留給之後的階段。手機由 Vue 響應式處理，沒有另建手機版。

| Source | Viewport／state | Figma output |
| --- | --- | --- |
| `../design/card-create-dialog-phase-a.svg` | Desktop `1440 × 900` | `03 · Screens` → `Board / Phase A Cards` → `Create Card · Phase A / Desktop / 1440×900`（標題列只有標題的看板 backdrop + scrim + `Card Dialog` `Mode=Create, State=Default` Instance） |
| `../design/card-detail-dialog-phase-a.svg` | Desktop `1440 × 900` | 同上 → `Card Detail · Phase A / Desktop / 1440×900`（被開啟的卡片有選取外框 + `Mode=Detail, State=Default`） |
| `../design/card-states-phase-a.svg` | 規格頁，4 states | 同上 → `Card States · Phase A / Spec`：TitleError、Conflict、ReadOnly 三個 `Card Dialog` Instances，以及 `Archive Card Confirm` Instance |

`02 · Components` → `Board Phase A components` 新增：

- `Card Form Field`：`Kind=Title` × `State=Default|Focused|Error`，以及 `Kind=Description, State=Default`。標題有字數 `/ 200` 與錯誤文字；描述為多行、`/ 5000`。
- `Card Dialog`：`Mode=Create` × `State=Default|TitleError`、`Mode=Detail` × `State=Default|Conflict|ReadOnly`。Conflict 停用「儲存」並提供「重新載入」；ReadOnly 為純文字、只有「關閉」。
- `Archive Card Confirm`：AlertDialog，封存目前無法還原。

2026-11-03：v16 通過 TypeScript typecheck 與 production build；尚待使用者在 Figma Desktop 執行並確認畫面。

## v15 Avatar Settings source-to-output manifest

| Source | Viewport／state | Figma output |
| --- | --- | --- |
| `../design/avatar-settings-dialog.svg` | Desktop `1440 × 900`，Crop | `03 · Screens` → `Account / Avatar Settings` → `Avatar Settings / Desktop / 1440×900`（Workspace backdrop + scrim + `Avatar Settings Dialog` Instance） |
| `../design/avatar-settings-dialog-mobile.svg` | Mobile `390 × 844`，Crop | 同上 → `Avatar Settings / Mobile / 390×844` |
| `../design/avatar-settings-dialog-states.svg` | Desktop 規格頁，6 states | 同上 → `Avatar Settings / States`，使用 `Viewport=Desktop` 的 IdleWithAvatar／IdleEmpty／Uploading／Error／RateLimited／Removing Instances |
| `../design/account-avatar-entry.svg` | 規格頁 | 同上 → `Account / Avatar Entry & Shared Avatar / 1440×900`，使用 `User Menu` 與 `Shared Avatar` Instances |

`02 · Components` → `Avatar Settings components` 新增：

- `Shared Avatar`：`Size=32|40|64|128` × `Content=Image|Initial`。尺寸以像素命名，避免與圖片檔 `sm`／`md`／`lg` 混淆。
- `Avatar Cropper`：`Viewport=Desktop|Mobile`（456×320／326×300），圓形 stencil、框外 scrim、四個 handle。
- `Avatar Zoom Control`：`Viewport=Desktop|Mobile`，`−`／`+` 與滑桿。
- `Avatar Settings Dialog`：`Viewport=Desktop` × 7 states（Crop、IdleWithAvatar、IdleEmpty、Uploading、Error、RateLimited、Removing）與 `Viewport=Mobile, State=Crop`。
- `User Menu`：新增可用的「更換頭像」，「帳號設定」維持 disabled。

範例照片以原生 Vector 呈現，代表使用者上傳的圖片，不是產品插圖。

2026-10-19：v15 通過 TypeScript typecheck 與 production build，並由使用者在 Figma Desktop 執行。首次執行時 Dialog、States 頁與 User Menu 因 `resize()` 將 Auto Layout 改為固定高度而被裁切；修正為 resize 後恢復 Hug 並重新執行後，使用者確認畫面正確。

## v14 Email Verification source-to-output manifest

| Source | Viewport／state | Figma output |
| --- | --- | --- |
| `../design/auth-email-notice-verification-required.svg` | Desktop `1440 × 900`，Ready | `02 · Components` → `Email Verification Brand`／`Email Verification Notice`; `03 · Screens` → `Auth / Email Verification` → Ready |
| `../design/auth-email-notice-verification-required-cooldown.svg` | Desktop `1440 × 900`，Cooldown | 同上 → Cooldown |
| `../design/auth-email-verify-loading.svg` | Desktop `1440 × 900`，Loading | `02 · Components` → `Email Verification Brand`／`Email Verification Result`; 同上 → Loading |
| `../design/auth-email-verify-success.svg` | Desktop `1440 × 900`，Success | 同上 → Success |

四個 Screen 使用原生 Auto Layout、上述 Component Set 的 Instances 與既有 `Button` Instances。驗證成功 API 的 `data` 為 null，結果頁不展示信箱。手機 SVG 尚未核准，v14 只產生 Desktop。

2026-09-28 已在既有 `Flowboard — Native Design System` 執行 v14 專用動作兩次，兩次均完成；`03 · Screens` 保持單一 `Auth / Email Verification` 區塊與四張 Desktop Frame，`02 · Components` 有 Brand、Notice、Result 三個 Component Sets。已放大檢查 Ready 畫面與 Screen Instances。登入、註冊等原有區塊未重建。

## v13 source-to-output manifest

| Source | Viewport／state | Figma output |
| --- | --- | --- |
| `../design/workspace-overview.svg` | Desktop `1440 × 900` | `02 · Components` → `Project Card`／`Selected Project Members`; `03 · Screens` → `Workspace Project Overview` → Desktop |
| `../design/workspace-overview-tablet.svg` | Tablet `768 × 1024` | `02 · Components` → `Project Card`; 同上 → Tablet |
| `../design/workspace-overview-mobile.svg` | Mobile `390 × 844` | `02 · Components` → `Project Card`; 同上 → Mobile |
| `../design/project-add-member-dialog.svg` | Desktop `1440 × 900`，Default／Loading／Empty／Error／Processing | `02 · Components` → `Project Member Candidate`／`Project Role Option`／`Project Add Member Dialog`; `03 · Screens` → `Project Add Member` → Desktop／Runtime States |
| `../design/project-add-member-dialog-mobile.svg` | Mobile `390 × 844`，Default | 同上 → Mobile |
| `../design/notification-dropdown.svg` | Desktop `1440 × 900` | `02 · Components` → `Notification Item`／`Notification Dropdown`; `03 · Screens` → `Notifications` → Desktop |
| `../design/notification-dropdown-mobile.svg` | Mobile `390 × 844` | 同上 → Mobile |
| `../design/notification-dropdown-states.svg` | Loading／Empty／Error | `02 · Components` → `Notification Dropdown`; `03 · Screens` → Runtime States |
| `../design/notification-item-interactions.svg` | Desktop／Mobile hit targets、Type routing、focus return | `03 · Screens` → `Notifications` → Interaction Contract |
| `../design/workspace-invitation-response.svg` | Desktop `1440 × 900`，Dialog `520 × 456` | `03 · Screens` → `Workspace Invitation Detail Dialog` → Desktop |
| `../design/workspace-invitation-response-mobile.svg` | Mobile `390 × 844`，Dialog `358 × 570` | 同上 → Mobile |
| `../design/workspace-invitation-response-states.svg` | Loading／Pending／Responding／Accepted／Declined／Unavailable | `02 · Components` → `Workspace Invitation Detail Dialog`; `03 · Screens` → States |
| `../design/project-member-added-notification-detail.svg` | Desktop `1440 × 900`，Dialog `520 × 544` | `02 · Components` → `Project Member Added Notification Detail Dialog`; `03 · Screens` → `Project Member Added Notification Detail` → Desktop |
| `../design/project-member-added-notification-detail-mobile.svg` | Mobile `390 × 844`，Dialog `358 × 648` | 同上 → Mobile |
| `../design/notification-read-actions-states.svg` | Single／All × Default／Processing／Complete／Error | `02 · Components` → `Notification Read Action`; `03 · Screens` → `Notifications` → Read Actions / States |

共用 Button、Notification Item、Notification Dropdown、Avatar、色彩、圓角與字型均沿用既有 Components／Variables。SVG 只作視覺依據，不會匯入 Canvas。

## Idempotency

Plugin 只會刪除有 `flowboard-generator` pluginData 的根節點。Variables 與 Styles 會依名稱更新，Components／Screens 則會安全地替換該 Plugin 上次生成的 root，手動加入到頁面的內容不會被清除。
