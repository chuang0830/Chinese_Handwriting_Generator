# Phase 3.5 檢查紀錄

狀態：程式檢查及修正完成；平台設定與新版本部署驗收待確認。不進入 Phase 4，不自動 commit、push 或部署。

## 已確認

- 開始前 Git 工作目錄乾淨。
- 上傳、覆蓋、刪除、索引同步與批次 API 均在讀取圖片及 R2 操作之前檢查管理員；寫入另驗證精確 Origin 與 CSRF。公開字庫讀取 API 不需要登入。
- `.env.local` 未被追蹤，Git 只追蹤 `.env.example`。正式前端 13 個文字產物比對本機四項敏感值，未發現相符內容；測試另以假憑證驗證正式 build 不包含伺服器變數或 AWS SDK。檢查時不輸出實際憑證。
- PNG 上傳限 2 MB、單邊 4096 px、總像素 400 萬；解碼、CRC、透明空白及 Unicode／alt 名稱檢查保留。
- 3,000 字記憶體資料測試：三頁 S3 listing，30／40／50 筆分頁逐頁走訪無遺漏或重複，中文／Unicode／檔名搜尋及完整索引一致。這是功能規模測試，不是正式環境壓力測試。
- 自動測試涵蓋斷線、逾時、錯誤回應、空字庫、缺字、繪圖、透明 PNG、PSD 巢狀圖層、ZIP／CSV 工具及批次部分失敗。
- 瀏覽器正式網站：Generator「我愛你」可渲染，顯示 960 × 720 px；已登入管理頁顯示 61 個字、63 張圖，搜尋「愛」為 1 筆。未測登出，避免影響使用者現有登入。
- 桌面與 390 × 844 手機寬度檢查首頁及字庫管理頁；手機可切換直排。檢查後已還原 viewport。不是實體 iPad／Safari 驗收。

## 修正內容

1. 所有通過管理驗證的寫入操作增加每 session、每 Function instance 每分鐘 600 次限制，回應 429 與 Retry-After；記憶體狀態最多 1,000 個 session，登入原有每 IP 每分鐘 5 次限制不變。這不是跨 instance 全域限流。
2. 管理下載在檢查 Content-Length 後仍逐塊計算串流，最多 2 MB；即使上游未提供大小也無法無限讀取，超過上限停止讀取，空內容回報錯誤。
3. PNG Adam7 路徑先限制解壓輸出，避免 pngjs 的交錯掃描路徑無上限解壓；不縮放或改寫圖片。前端圖片讀取也加入 400 萬像素上限。
4. 強制更新索引不再共用舊的進行中請求，舊回應不能覆蓋新快取。新增／覆蓋的 R2 PNG 設定重新驗證的 Cache-Control，圖片 URL 繼續帶 ETag 版本。
5. 當前版本已註解 ZIP 按鈕，留下未使用函式造成 TypeScript 失敗；移除死碼，維持隱藏的畫面。共用 ZIP／CSV 工具及單張 PNG 下載保留；若要重新顯示 ZIP 按鈕，需另行要求。

## 檢查結果

Prettier、TypeScript、ESLint、308 個測試（16 個檔案）及正式建置通過。新測試包含限流隔離／到期／容量、串流超限、全部寫入端點權限、3,000 字分頁及強制刷新競態。

本機瀏覽器連線 localhost:3000 被拒絕，因開發伺服器未啟動；瀏覽器畫面檢查針對既有正式版本。本次新修正尚未部署或完成真實 R2 寫入驗收，未新增、覆蓋或刪除任何真實字圖。

## 平台設定及部署前待辦

- Vercel Firewall 確認 POST `/api/admin/login` 每 IP 每分鐘 5 次、超過回應 429 的規則已發布。Hobby 官方文件目前列每專案一個 rate-limit rule，優先保護登入；不要為新增寫入規則而覆蓋登入規則。需要更多全域規則時再評估方案，勿把本機限流視為全域保證。
- Cloudflare R2 的 r2.dev 公開網址有速率限制，官方定位為開發用途。正式對外使用建議綁定自有網域；尚未購買／設定網域不會在本次自動處理。
- 換圖片網域後修改 R2_PUBLIC_URL，確認 GET／HEAD CORS 包含實際網站 origin。若設定 CDN Cache Rules，必須保留版本 query 在 cache key；舊物件 metadata 不會因這次程式修改自動更新，必要時清除舊 CDN 快取。
- R2 Standard 免費額度：每月 10 GB-month 儲存、100 萬次 Class A、1,000 萬次 Class B；免費額度不適用 Infrequent Access。以 3,000 張每張 100 KB 假設約 300 MB，僅是容量估算，非目前實際用量。應從 Cloudflare Dashboard 查看儲存及操作請求，不能只看圖片數量。
- 每個 API 索引請求會 HEAD 版本標記（Class B）；完整 listing 每 1,000 物件一頁（Class A），每個 instance 最多快取 60 秒；每張成功上傳另 PUT 字圖及版本標記（Class A）。高流量時仍需觀察使用量。
- 現有 Node 20 執行測試成功，但 AWS SDK 提示未來版本需要 Node 22；部署環境應確認使用 Node 22 或更新的支援版本。本次未自動切換本機版本或升級依賴。
- 真實斷線重試、PSD 在實體 iPad／Safari 的操作，以及新版本部署後的 R2 上傳／替換／刪除與圖片更新仍待人工驗收。
- 刪除採 HEAD 比對 ETag 後 DELETE，無資料庫架構下未保證原子條件刪除；避免同時對同一 key 刪除及覆蓋。登出不撤銷被複製的 stateless cookie，需輪換 secret 才能使所有 session 失效。

官方參考：

- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/r2/buckets/public-buckets/
- https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting

## 新增及修改檔案

- 新增：`server/admin/rateLimit.ts`、`server/admin/boundedDownload.ts`、`tests/phase35.test.ts`、本檢查紀錄。
- 修改伺服器：`server/admin/auth.ts`、`glyphWrites.ts`、`png.ts`、`request.ts`。
- 修改前端：`src/services/cloudGlyphLibrary.ts`、`src/utils/imageLoader.ts`、`src/dev/UploadAnalyze.vue`、`src/dev/upload-analyze/CloudUploadPanel.vue`。
- 修改測試與文件：`tests/cloudGlyphClient.test.ts`、`README.md`、`SPEC.md`、`handwriting-roadmap.md`。
