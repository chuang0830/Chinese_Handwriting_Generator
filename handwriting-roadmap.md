# 中文手寫產生器 — 開發 Roadmap / SPEC

## 專案背景

Vue 3 + TypeScript + Vite，Vercel 部署，Cloudflare R2 雲端字庫。Phase 1 Generator、Phase 2 Glyph Manager 與 Upload & Analyze 依先前討論已完成，尚未重新檢查程式碼。

## Phase 3 — Cloud Glyph Storage

### 3.1 R2 API 基礎建設

- [x] 建立 R2 Bucket `chinese-handwriting-glyphs`、Public Development URL、CORS、API Token、Vercel 環境變數（使用者已完成本地 API 連線、搜尋、分頁及 manifest 驗收）。
- [x] 檢查專案架構及 Git 狀態；安裝 `@aws-sdk/client-s3`。
- [x] 設定本地開發環境、`.env.example`、`.gitignore`，避免憑證被追蹤。
- [x] 建立 server-side R2 連線模組、錯誤處理及連線測試。
- [x] GET `/api/glyphs`：搜尋、API 分頁、總數，每頁 30/40/50，預設 30。
- [x] GET `/api/glyphs/manifest`：Generator 完整字庫索引；處理 R2 listing 分頁。
- [x] 解析 Unicode、`_alt`、`_alt2` 命名，回傳 character、unicode、filename、variant、url。
- 驗收：本地 API 成功取得 R2 字庫、網址、總數與分頁資訊；原功能正常。
- 限制：不修改 UI、不刪除本地字庫、不開放寫入 API、不自動 commit/push/部署。

### 3.2 字庫遷移與 Generator

- [x] 統計本地字庫，批次上傳 R2，比對檔名、數量及圖片內容；建立雲端索引。
- [x] Generator 改讀 R2，按需載入圖片，保留多版本選擇及缺字檢查，加入 loading/error 狀態。
- [x] 測試 CORS、Canvas、原有排版及 PNG 匯出。
- [x] 遷移驗證成功後移除 `public/glyphs/` 及本地讀取邏輯，不保留雙軌架構。
- 驗收：R2 為唯一正式字庫來源，新增字庫無須重新部署。

### 3.3 Glyph Manager 雲端管理

- [x] 建立管理員身分驗證及受保護的管理 API。
- [x] 顯示不重複中文字數與圖片總數；支援中文、Unicode、檔名搜尋（搜尋全部字庫）、Unicode 升冪排序。
- [x] API 分頁，每頁 30/40/50，預設 30，localStorage 記住設定；切換頁數回第一頁；首頁、上一頁、下一頁、末頁；只載入當前頁圖片。
- [x] 單張預覽、下載、替換、刪除及確認提示；操作後更新清單與快取。
- [x] POST `/api/glyphs` 新增或覆蓋；DELETE `/api/glyphs/:filename` 刪除。
- 驗收：管理員可透過網站管理 R2，不需 Git 或 Cloudflare Dashboard；使用者已確認正常。

### 3.4 Upload & Analyze 雲端上傳

- [x] 保留 PSD 解析、原始 PNG 尺寸及透明背景、單張 PNG 下載、ZIP/CSV 匯出。
- [x] 自動產生 Unicode 檔名，比對雲端字庫，自動建議下一個可用 alt 編號。
- [x] 允許手動修改檔名，驗證格式與對應中文字；例如 `611B.png`、`611B_alt.png`、`611B_alt2.png`。
- [x] 顯示新增或覆蓋狀態；同名檔案需確認覆蓋；同批重複檔名需提示衝突。
- [x] Upload Selected / Upload All；POST `/api/glyphs/batch`（受管理員驗證保護）。
- [x] 上傳進度、成功/失敗/略過數量、失敗重試；更新字庫索引與快取。
- 驗收：從 iPad 匯出 PSD 後，可透過網站直接更新雲端字庫；使用者已確認驗收，真實斷線重試尚未人工驗證。

### 3.5 效能、安全性及部署

- [x] 確認所有寫入/刪除 API 有權限驗證，R2 憑證未暴露前端。
- [ ] 限制檔案大小、格式、API 頻率；完善索引及圖片快取，覆蓋後避免舊圖片。
- [ ] 測試大量字庫分頁、斷線、API 錯誤、空字庫、缺字、桌面與手機。
- [x] 確認 Phase 1/2 既有工具的自動回歸測試、TypeScript、Build 通過；目前隱藏的 ZIP UI 及真實 PSD／實機完整流程另見檢查紀錄。
- [ ] 評估 Custom Domain、R2 免費額度與使用量；驗收後正式部署 Vercel。

檢查詳見 [PHASE_3_5_REVIEW.md](./PHASE_3_5_REVIEW.md)；程式內限流與快取修正完成，尚待平台規則、自訂網域決策及新版本部署驗收。

### 環境變數

全部由伺服器端讀取，不使用 `VITE_` 前綴；不要將實際憑證寫入文件或 Git。

```dotenv
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=chinese-handwriting-glyphs
R2_ENDPOINT=
R2_PUBLIC_URL=
```

本地環境可評估 `vercel env pull` 與 `vercel dev`。

## Phase 4 — Multi-language Translation

### 4.1 Translation API

- [x] 選擇 Azure Translator，使用者已建立資源及設定 Key；本機真實 API 回傳 200，「I love you」→「我愛你」。資源方案及用量仍須由使用者在 Azure 確認。
- [x] 建立 server-side API，自動語言辨識、固定輸出繁體中文；限制輸入長度與請求頻率，處理失敗及額度不足。程式與替身測試完成，本機真實 API 已驗證，完整多語言品質另於 4.3 驗收。

### 4.2 Generator UI

- [x] 多國語言輸入（含中文）；不提供獨立 Enter Chinese 模式；Translate 按鈕、偵測語言、loading、繁體中文結果。程式與本機瀏覽器流程完成，待使用者驗收。
- [x] Translate & Preview 翻譯後自動套用；中文修改收進選用的 Edit Chinese，保留 20 字限制與缺字下載阻擋，預覽標示機器翻譯。

### 4.3 翻譯品質及測試

程式回歸及驗收腳本已完成，真實多語言品質與帳務驗收待完成，詳見 [PHASE_4_3_REVIEW.md](./PHASE_4_3_REVIEW.md)。

- [ ] 測試英文、西班牙文、日韓文、其他支援語言、簡體轉繁體。
- [ ] 測試愛情、祝福、人生語錄、短句及語言辨識錯誤；不直接覆蓋原始輸入。
- [ ] 確認免費額度與成本，驗收後部署。

## Phase 5 — Missing Glyph Analytics

### 5.1 缺字統計

依最新使用者指示新增字圖需求與已備齊／待補後台，程式與替身測試完成，私有 R2 設定及人工驗收待完成。詳見 [GLYPH_DEMAND_REVIEW.md](./GLYPH_DEMAND_REVIEW.md)。

- [x] 記錄 Generator 已套用文字的逐字需求、曾缺字次數及最近日期；以操作 ID 避免重送重複計算。
- [x] 依當前字庫更新缺字狀態；統計存入獨立私有 R2 bucket，無資料庫。

### 5.2 缺字管理頁面

已新增需求表格、搜尋、排序、分頁、待補／已有字圖篩選及全部現有字庫 CSV；依最新指示加入待補需求 CSV，Tab 列右側以單一按鈕依所選 Tab 切換全部字庫／缺字需求匯出。

- [ ] 缺字總數、依需求次數/最近日期排序、搜尋、分頁、待補/已完成區分、匯出待補清單、雲端字庫比對。

### 5.3 字庫擴充

- [ ] 建立常用 1,000 字清單，與現有字庫比對，優先補高需求字。
- [ ] 里程碑：500、1,000、長期 3,000 個不重複中文字。

## 開發原則與待決事項

- 不架設獨立後端，不新增一般使用者登入、付款或資料庫；管理員操作必須驗證。
- 保留 Unicode 命名、手動命名及覆蓋、原有排版、PSD 解析及圖片匯出。
- 管理員驗證採單一管理密碼、伺服器雜湊與簽章 HttpOnly cookie；開發先用 r2.dev，正式網域待評估。
- 缺字統計初期不新增資料庫；跨使用者統計需另行評估儲存方式。
- 不保留專案內本地字庫，但建議另存創作原始檔備份。
- API 路徑與快取策略為暫定設計，依實際專案調整；每階段驗收後才進入下一階段。

## 給下一個 Work 對話的指令

請先檢查現有專案及 Git 狀態，目前實作使用者核准的 Phase 5.1／5.2、Generator 按需索引及全部字庫 CSV，不得進入 Phase 5.3。不要一次執行所有階段，不要自動 commit、push 或部署。完成後列出修改檔案、測試結果、未完成項目與需要使用者手動操作的設定。若無法連線或缺少權限，請如實回報。
