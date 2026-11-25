# 字庫需求統計、按需索引與 CSV

## 使用流程

1. 在首頁選取精選短句，或完成 Translate & Preview／手動 Update preview。每次操作對每個不重複中文字記錄一次；同一句中的「我愛我」只對「我」加一。調整色彩、尺寸、字距或下載不新增次數。重新進站、切換文字來源或重新套用翻譯是新的預覽操作。
2. 登入 `/glyphs`，以「現有字」及「使用者字圖需求」兩個 Tab 切換。現有字保留搜尋、30／40／50 分頁、圖片操作與全部 CSV；需求保留獨立的搜尋、排序與頁碼。首次切換才載入需求，切換回來保留狀態並更新資料；隱藏頁籤不主動載入，離開時取消未完成請求。已移除 manager-stats 與精選短句缺字區塊。
3. 需求預設只列待補字，可切換已有字圖／全部需求，依次數或最近日期排序，依中文、Unicode 或檔名搜尋，並分頁顯示。
4. 上傳缺字後重新整理，需求即顯示已備齊；刪除後重新成為待補。歷史需求次數與曾缺字次數不歸零。不再顯示精選短句固定缺字清單，避免與實際使用者需求混淆。
5. Tab 列右側只顯示一個下載按鈕：「現有字」顯示「下載全部字庫 CSV」，「使用者字圖需求」顯示「下載缺字字庫 CSV」。缺字 CSV 匯出所有目前仍缺少且有需求紀錄的字，包含檔名、需求次數、曾缺字次數及最近日期，不受搜尋、狀態篩選或分頁影響；已備齊的字不匯出。點「下載全部字庫 CSV」。匯出當時 R2 全部字圖，包含 `_alt`、`_alt2`，每張圖片一列，不受搜尋及頁碼限制。包含中文字、Unicode、檔名、版本、R2 Key、網址、大小與更新時間；不下載圖片本身。

這是「字圖需求次數」，不是搜尋引擎紀錄或不重複使用者數。不收集原始輸入、整句譯文、IP 或使用者身分至 R2；API 的短期記憶體限流使用來源 IP 的雜湊，不將 IP 寫入統計物件。只從啟用後開始記錄，無法還原之前的使用紀錄。重複操作仍是新需求，不宣稱精確人數或防機器人統計。

## 必須手動設定

- 在 Cloudflare R2 建立獨立的**私有** bucket，例如 `chinese-handwriting-analytics`。不要開啟 r2.dev Public Development URL 或連接公開網域。不要使用目前公開字圖 bucket，也不要將統計存入字圖公開路徑。
- 讓既有 R2 API token 對新 bucket 具有 Object Read & Write 權限；若需重發 token，同步更新伺服器端金鑰。
- `.env.local` 及 Vercel 的 Development／Production（使用 Preview 才需該環境）設定 `R2_ANALYTICS_BUCKET_NAME=chinese-handwriting-analytics`，不加 `VITE_`。其他 R2 帳號與端點沿用現有設定。
- 原有 `ADMIN_ALLOWED_ORIGIN` 必須與網站完全一致；記錄 API 會檢查 Origin。後台統計與 CSV 需要既有管理員 cookie。
- 若執行 `yarn vercel pull --environment=development`，先確認遠端設定已保存。設定後重新啟動 `yarn dev`。
- 正式公開服務時，在平台評估對 `POST /api/glyphs?view=demand` 的限流；程式內每 IP 30/min、每 instance 合計 120/min 是補充，無法抵擋跨 instance 或偽造來源的流量。

缺少設定時，統計 API 明確回傳 503，管理頁顯示錯誤及重試。Generator 的字圖載入與下載不被統計失敗阻擋，也不顯示假的計數。未自動建立 bucket、修改 token、寫入環境變數、commit、push 或部署。

## API 與快取

- `GET /api/glyphs/manifest?chars=我愛你`：只回傳指定字的索引與全部替代版本，重複字去重，缺字不出現在 entries。上限 100 個 Unicode 字元。Generator 與圖片 resolver 已使用此模式；相同字集合合併請求、60 秒快取，上限 100 組。手動刷新或字庫變更清除快取；切回視窗不強制刷新。
- 字庫管理頁已移除短句統計與其額外索引請求；無 `chars` 的完整索引仍供 PSD 撞名比對使用，維持相容性。R2 清單仍在伺服器依既有 60 秒快取、revision 檢查與分頁掃描建立；按需回應減少的是傳給 Generator 的資料，不代表伺服器完全不用列舉字庫。
- `POST /api/glyphs?view=demand`：公開頁面以 `{ eventId, characters }` 記錄本次不重複中文字，最多 20 字；驗證 JSON、UUID v4、Origin、長度及限流。
- `GET /api/glyphs?view=demand`：管理員專用統計，支援 q、status=missing/completed/all、sort=count/recent、page、pageSize=30/40/50。
- `GET /api/glyphs?view=csv&scope=missing`：管理員專用全部待補需求字 CSV。
- `GET /api/glyphs?view=csv`：管理員專用全部字圖 CSV。UTF-8 BOM、CRLF、欄位引用與公式注入防護。回應超過 4 MB 時明確報錯。
- 沿用現有 `/api/glyphs` Function 分派功能，沒有新增 Function 檔案；避免額外占用部署端點數。

## 儲存、一致性與限制

私有 bucket 的 `demand/v1.json` 保存按字累計資料及最近一小時的操作 ID。以 R2 GetObject 的 ETag + PutObject If-Match，或新物件 If-None-Match `*` 寫入；最多四次衝突重讀，不會以最後寫入直接覆蓋別人的計數。同一個 ID 在保留期間重送不重複計數。網路失敗允許一次使用相同 ID 的重試，429／503 不在前端自動重試。

初期使用單一統計物件，適合低流量；R2 的同 key 寫入吞吐及衝突仍是限制，不適合作為高流量分析平台。超過可用吞吐或持續錯誤時會失去未成功記錄的事件，不能宣稱精確、不漏計的全站分析。持續需求最多 50,000 個字，最近一小時最多 5,000 個操作 ID，統計檔最多 6 MB；超過限制報錯。高流量需另行設計分片／佇列，不在本次範圍。Origin 及程式限流也不是防偽造或全域費用上限。

Cloudflare 官方條件寫入說明：https://developers.cloudflare.com/r2/api/s3/conditional-operations/ 。本次並未透過實際私有 bucket 驗證權限、併發寫入或公開存取是否關閉，需完成上述設定後人工驗收。

## 修改檔案

- 新增：`server/analytics/http.ts`、`server/analytics/store.ts`、`shared/glyphDemand.ts`、`shared/csv.ts`、`src/services/glyphDemand.ts`、`src/dev/GlyphDemandPanel.vue`、`tests/glyphDemand.test.ts`、`tests/glyphDemandClient.test.ts`、`tests/glyphDemandStorage.test.ts`、本報告。
- 修改：`.env.example`、`api/glyphs.ts`、`server/http.ts`、`src/App.vue`、`src/components/CustomTextEditor.vue`、`src/composables/useHandwritingRenderer.ts`、`src/dev/GlyphManager.vue`、`src/services/cloudGlyphLibrary.ts`、`tests/cloudGlyphClient.test.ts`、`tests/rendererState.test.ts`、README、SPEC 及 Roadmap。

## 人工驗收

1. 已登入管理頁，確認全部字圖與 CSV 列數包含所有版本；登出後統計／CSV API 為 401。
2. 首頁預覽「我愛我」，確認「我」「愛」各加一次；改顏色、字距及下載不加次數。
3. 用缺字預覽，管理頁待補清單出現該字及次數。補上 PNG 後刷新，狀態變為已備齊，次數保留。
4. Network 檢查首頁 manifest 有 chars，回應只含目前文字；重複字只回一筆，多版本仍可選。
5. 確認私有 bucket 沒有公開網域，R2 權限正確；手機管理頁表格可橫向捲動。

## 自動驗證結果

Prettier、TypeScript、ESLint、21 個測試檔案／442 個測試及正式建置皆通過。測試包含 20,000 筆伺服器索引只回傳指定三個字、Unicode 補充平面、替代版本、搜尋與分頁、重送去重、併發計數、ETag 條件寫入、私有 bucket 目標、bucket 不存在不冒充空歷史、登入保護、CSV 格式及前端重試沿用同一事件 ID。R2 由替身測試驗證，尚未完成新私有 bucket 與瀏覽器的實際端到端驗收。
