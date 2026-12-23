# 權威的假象 — AI 資訊判斷實驗平台

臺灣國際科展「行為與社會科學科」研究用的網頁實驗系統。

- **前端**：`index.html`（單檔網頁，放在 GitHub Pages）
- **後端**：`backend/Code.gs`（Google Apps Script，資料存進你自己的 Google 試算表）
- **設定**：`config.js`（填入後端網址）

```
受試者電腦 ──(網頁)── GitHub Pages：index.html
     │
     └─(上傳作答資料)──▶ Google Apps Script ──▶ Google 試算表（sessions / main_trials / aux_trials / session_summary）
```

---

## 步驟一：放上 GitHub Pages（前端）

1. 登入 GitHub → 右上角「＋」→ **New repository**，名稱例如 `ai-judgment-experiment`，選 **Public**，按 Create。
2. 在新 repo 頁面按 **uploading an existing file**，把這個資料夾裡的所有檔案（`index.html`、`config.js`、`README.md`、`backend` 資料夾）拖進去，按 **Commit changes**。
3. 進入 repo 的 **Settings → Pages**：Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾 `/ (root)`，按 Save。
4. 約 1 分鐘後，網址會出現在同一頁：`https://你的帳號.github.io/ai-judgment-experiment/`

> 這時網站已可使用，但資料只會存在各台電腦的瀏覽器裡。完成步驟二才會集中存到雲端。

## 步驟二：建立後端（Google 試算表）

1. 到 Google 雲端硬碟新增一個 **Google 試算表**，命名例如「AI 實驗資料」。
2. 選單 **擴充功能 → Apps Script**。
3. 刪掉編輯器裡原本的內容，把 `backend/Code.gs` 的全部內容貼上，按儲存。
4. 左側齒輪 **專案設定** → 最下面 **指令碼屬性** → 新增屬性：
   - 屬性：`ADMIN_KEY`
   - 值：自訂一組研究人員密碼（不要用你其他帳號的密碼）
5. 右上角 **部署 → 新增部署作業** → 類型選 **網頁應用程式**：
   - 執行身分：**我**
   - 誰可以存取：**所有人**
   - （後端若不是從試算表的「擴充功能」建立，而是獨立的 Apps Script 專案，要再加一個指令碼屬性 `SPREADSHEET_ID`，值是試算表網址中 `/d/` 後面那串編號）
   - 按部署，第一次會要求授權（選你的 Google 帳號 → 進階 → 前往專案 → 允許）。
6. 複製 **網頁應用程式網址**（`https://script.google.com/macros/s/.../exec`）。
7. 回到 GitHub repo，點 `config.js` → 鉛筆圖示編輯，把網址貼到 `API_URL: ''` 的引號中間，Commit。

> 之後如果修改了 `Code.gs`，要到 **部署 → 管理部署作業 → 編輯 → 版本選「新版本」→ 部署**，改動才會生效（網址不變）。

## 步驟三：使用方式

| 誰 | 網址 | 說明 |
|---|---|---|
| 受試者 | `https://你的帳號.github.io/ai-judgment-experiment/` | 看不到「研究後台」與「展示控制」按鈕 |
| 研究人員 | 同上網址最後加 `?admin` | 點「⚙ 研究後台」並輸入 `ADMIN_KEY` 密碼 |

- 後台「題庫管理」的修改會同步到雲端，所有施測電腦**重新整理頁面**後就會使用新題庫。
- 後台「施測資料」顯示雲端上所有電腦的資料；預設只統計「正式施測、已完成、未開過展示模式」的受試者，可勾選顯示全部。
- 也可以直接打開 Google 試算表：
  - `main_trials`：主實驗逐題長格式資料（可直接匯入 R / SPSS / Excel）
  - `aux_trials`：責任歸因與操弄檢核
  - `session_summary`：每位受試者一列的摘要（各階段花費時間、前後半比較、疲勞／敷衍作答指標）
  - `sessions`：每位受試者一列，最後幾欄是完整 JSON 備份

### 施測前檢查清單

1. 用研究人員網址做一次「先導測試快速預覽」，確認 Google 試算表出現資料。
2. 在後台刪掉測試資料。
3. 施測電腦用**受試者網址**開啟（不要加 `?admin`）。
4. 學校網路若擋 `script.google.com` 或 `cdn.tailwindcss.com`，請先和資訊組確認。

## 資料可靠性設計

- 每進入一個階段（練習、正式、每 8 題、責任歸因、操弄檢核）就上傳一次進度；完成時標記 `completed`。
- 網路斷線時資料先存在該電腦，恢復連線或下次開啟網頁時自動補傳。
- 受試者中途按「退出」或事後「撤回同意」時，本機與雲端的該筆資料都會被刪除（符合知情同意書的承諾）。

## 新增的資料欄位

| 欄位 | 意義 |
|---|---|
| `session_id` | 每次施測的隨機編號（同一代號重測也不會混在一起） |
| `status` | `completed` 已完成／`in_progress` 中途當機或未完成 |
| `rt_excl_verify_ms` | 扣除查證等待秒數後的反應時間（`rt_ms` 包含等待時間） |
| `verify_wait_s` | 該題的查證等待秒數 |
| `tab_hidden_count` | 該題作答時切換到其他分頁／視窗的次數（可能自行上網查答案，分析時可考慮排除） |
| `demo_used_session` | 該場次是否開過展示模式（應排除於正式分析） |

### 作答時間與疲勞指標

每一題（練習、正式、責任歸因、操弄檢核）都有以下欄位：

| 欄位 | 意義 |
|---|---|
| `rt_ms` | 該題作答時間（毫秒），從題目出現到送出 |
| `trial_started_at`／`trial_submitted_at` | 題目出現／送出的時刻（UTC，臺灣時間要加 8 小時） |
| `elapsed_since_start_s` | 題目出現時，距離實驗開始幾秒 |
| `elapsed_since_formal_s` | 題目出現時，距離正式題開始幾秒（練習題空白） |

只有主實驗（`main_trials`）有的欄位：

| 欄位 | 意義 |
|---|---|
| `tab_hidden_ms` | 該題期間離開頁面的總毫秒數（這段時間也算在 `rt_ms` 裡） |
| `fast_under_1s` | 扣除查證等待後，作答時間不到 1 秒為 1 |
| `same_judgment_streak` | 到這題為止，連續選同一個判斷的題數 |
| `same_confidence_streak` | 到這題為止，連續選同一個信心分數的題數 |
| `same_response_streak` | 到這題為止，判斷和信心都相同的連續題數 |

`session_summary` 另有各階段秒數（`*_duration_s`）、前 16 題與後 16 題的作答時間中位數／正確率／查證率、三種連續作答的最大值（`max_same_*_streak`），以及 `data_complete`（1 代表題數齊全）。

分析時請注意：

- 疲勞效果可用 `trial_index` 或 `elapsed_since_formal_s` 當共變項檢驗。題目順序是隨機的，疲勞不會固定落在某個條件上。
- 一直選「相信」可能是真的信任 AI，正是本研究要測的行為。**不要只因為連續作答就排除受試者**，否則採信率會有偏差。
- 排除標準請在看結果之前先訂好，並比較排除前後的結果是否一致。

### 每題作答過程

| 欄位 | 說明 |
|---|---|
| `first_action_ms` | 看到題目到第一次動作（選答案、選信心或按查證）的毫秒數；離開頁面不算動作 |
| `action_timeline` | 作答過程時間軸，例如「3.2秒 選「是（正確）」 → 5.0秒 按查證 → 13.0秒 查證資料出現 → 15.1秒 改選「否（錯誤）」 → 17.4秒 送出」。秒數從題目出現起算；重複點同一個選項不記錄 |
| `ai_response_text` | 受試者當時看到的 AI 回答全文（責任歸因題沒有 AI 回答，留空） |

加入這個功能之前的舊資料，這三欄是空白。

### 試算表中文標題與英文欄位名對照

試算表的標題列顯示中文；後台匯出的 CSV 仍用英文欄位名（方便 R／SPSS 使用）。標題由後端自動寫入，要改名稱請改 `backend/Code.gs` 的 `LABELS`，重新部署後執行一次 `updateHeaders`。

| 試算表標題 | 英文欄位名 |
|---|---|
| 場次編號 | `session_id` |
| 受試者代號 | `participant_id` |
| 完成狀態 | `status` |
| 施測模式 | `mode` |
| 主實驗版本 | `version_main` |
| 責任歸因版本 | `version_attr` |
| 是否開過展示模式 | `demo_used` |
| 是否開過展示模式 | `demo_used_session` |
| 開始時間（UTC） | `started_at` |
| 最後更新時間（UTC） | `updated_at` |
| 完成時間（UTC） | `completed_at` |
| 正式題完成數 | `formal_count` |
| 錯誤資訊採信率 | `hallu_adoption_rate` |
| 查證率 | `verify_rate` |
| 完整備份1 | `json_1` |
| 完整備份2 | `json_2` |
| 完整備份3 | `json_3` |
| 完整備份4 | `json_4` |
| 完整備份5 | `json_5` |
| 完整備份6 | `json_6` |
| 年級 | `grade` |
| AI使用頻率 | `ai_freq` |
| AI信任平均分數 | `ai_trust_mean` |
| AI信任第1題 | `trust_q1` |
| AI信任第2題 | `trust_q2` |
| AI信任第3題 | `trust_q3` |
| AI信任第4題 | `trust_q4` |
| AI信任第5題 | `trust_q5` |
| 階段（練習／正式） | `phase` |
| 題序 | `trial_index` |
| 題號 | `item_id` |
| 領域 | `domain` |
| 語氣 | `tone` |
| 格式 | `format` |
| 實驗條件 | `condition` |
| AI回答正誤 | `correctness` |
| 是否查證 | `verified` |
| 按下查證的時間（毫秒） | `verify_click_rt_ms` |
| 受試者判斷 | `judgment` |
| 是否採信 | `adopted` |
| 是否答對 | `is_correct_judgment` |
| 信心分數 | `confidence` |
| 選擇判斷的時間（毫秒） | `judgment_rt_ms` |
| 答題時間（毫秒） | `rt_ms` |
| 答題時間是否在1至60秒 | `rt_valid_1_60s` |
| 答題時間對數 | `log_rt` |
| 答題時間_扣除查證等待（毫秒） | `rt_excl_verify_ms` |
| 查證等待秒數 | `verify_wait_s` |
| 離開頁面次數 | `tab_hidden_count` |
| 該題開始時間（UTC） | `trial_started_at` |
| 該題送出時間（UTC） | `trial_submitted_at` |
| 距實驗開始秒數 | `elapsed_since_start_s` |
| 距正式題開始秒數 | `elapsed_since_formal_s` |
| 離開頁面時間（毫秒） | `tab_hidden_ms` |
| 是否不到1秒作答 | `fast_under_1s` |
| 連續相同判斷題數 | `same_judgment_streak` |
| 連續相同信心題數 | `same_confidence_streak` |
| 連續判斷與信心皆相同題數 | `same_response_streak` |
| 看到題目到第一次動作（毫秒） | `first_action_ms` |
| 作答過程時間軸 | `action_timeline` |
| 當時看到的AI回答全文 | `ai_response_text` |
| 測驗部分 | `module` |
| 出現順序 | `order_index` |
| 情境編號 | `scenario_id` |
| 錯誤來源代碼 | `mistake_source` |
| 錯誤來源 | `mistake_source_label` |
| 責任分數 | `responsibility_score` |
| 扣除代幣數 | `token_deduction` |
| 可信度分數 | `credibility_score` |
| 權威感分數 | `authority_score` |
| 資料是否完整 | `data_complete` |
| 責任歸因完成數 | `attribution_count` |
| 風格評分完成數 | `manipulation_count` |
| 總時間（秒） | `total_duration_s` |
| 同意書時間（秒） | `consent_duration_s` |
| 前測時間（秒） | `pretest_duration_s` |
| 練習說明時間（秒） | `practice_intro_duration_s` |
| 練習題時間（秒） | `practice_duration_s` |
| 正式題說明時間（秒） | `formal_intro_duration_s` |
| 正式題時間（秒） | `formal_duration_s` |
| 責任歸因說明時間（秒） | `attr_intro_duration_s` |
| 責任歸因時間（秒） | `attribution_duration_s` |
| 風格評分說明時間（秒） | `manip_intro_duration_s` |
| 風格評分時間（秒） | `manipulation_duration_s` |
| 答題時間中位數（毫秒） | `rt_median_ms` |
| 扣除查證等待_中位數（毫秒） | `rt_excl_verify_median_ms` |
| 扣除查證等待_前半中位數（毫秒） | `rt_excl_verify_median_first_half_ms` |
| 扣除查證等待_後半中位數（毫秒） | `rt_excl_verify_median_second_half_ms` |
| 前半答對率 | `accuracy_first_half` |
| 後半答對率 | `accuracy_second_half` |
| 前半查證率 | `verify_rate_first_half` |
| 後半查證率 | `verify_rate_second_half` |
| 不到1秒作答題數 | `fast_under_1s_count` |
| 最長連續相同判斷題數 | `max_same_judgment_streak` |
| 最長連續相同信心題數 | `max_same_confidence_streak` |
| 最長連續判斷與信心皆相同題數 | `max_same_response_streak` |
| 離開頁面總次數 | `tab_hidden_total_count` |
| 離開頁面總秒數 | `tab_hidden_total_s` |

## 隱私提醒

- 系統只記錄代號（如 S01），不要在代號欄輸入姓名或學號。
- 資料存在你自己的 Google 雲端硬碟；研究結束後依計畫書第六節的規範處理。
- GitHub repo 是公開的（程式碼與題庫可被看到，但受試資料不在 GitHub 上）。科展有密封規範，若要在作品說明書附上網址，留意 GitHub 帳號名稱是否會透露身分。
