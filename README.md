# Ink & Meaning — 中文手寫藝術產生器

使用 Vue 3、TypeScript 與 Canvas，將精選英文短句對應到繁體中文，再用創作者親筆 PNG 字圖組成可下載的作品。只實作 Phase 1，完全在瀏覽器運作，不需要 API、後端、帳號或資料庫。

## 啟動與驗證

需要 Node.js 20.19+（或相容的較新 LTS）與 Yarn 1.22.22（由 Corepack 管理）。

```sh
yarn install
yarn dev
yarn typecheck
yarn test
yarn lint
yarn format:check
yarn build
yarn preview
```

`dist/` 可部署於靜態主機。子路徑部署請使用 `vite build --base=/your-path/`；字圖路徑會遵循 Vite BASE_URL。

## 目前狀態與素材限制

包含 Love、Friendship、Wishes、Life 四類共 20 句。它們是待製作的句庫，不代表已有可下載作品。已放入部分原創手寫 PNG；未備齊字圖的短句會明確顯示缺字並停用下載。介面的中文翻譯與缺字標籤為一般文字，並非作品預覽；不會匯出一般字型或假手寫圖片。

補上某句全部字圖後，該句即可渲染及下載。真實素材的視覺品質、透明邊界、著色與實際下載需於素材到齊後用瀏覽器驗收。測試使用 Canvas mock 驗證呼叫及計算，不是實際像素驗證。

## 新增字圖

1. 在 `public/glyphs/` 放入每字一張、黑色筆跡、透明背景 PNG，建議 512 × 640。
2. 使用 Unicode code point 的大寫十六進位檔名，例如 我 → `6211.png`、愛 → `611B.png`、你 → `4F60.png`。沒有 `U+` 前綴；支援 BMP 以外字元（𠀀 → `20000.png`）。
3. 開發伺服器會重新產生清單並重載；正式環境須重新建置部署。
4. 更新 `src/data/phrases.ts` 可維護短句，無需逐字建立路徑對照表。

Vite plugin 依實際大寫 PNG 檔名提供有型別的 virtual manifest。清單表示檔案存在，不保證圖片內容有效；載入時另檢查圖片尺寸、空白 alpha 與載入失敗。字圖建議使用合理一致的視覺大小，避免單張超過 4096 × 4096。請勿使用白底 JPG 改副檔名；系統使用完整原始 PNG，不裁切並保留全部透明留白，並不會去除白色背景。

## 架構

- `src/components/`：類別、選句、樣式、預覽與下載元件，Composition API / script setup。
- `src/data/` 與 `src/types/`：本地短句、類別及 strict TypeScript 模型。
- `src/composables/useHandwritingRenderer.ts`：Vue 狀態橋接，requestAnimationFrame 合併更新、revision 防止過期非同步結果覆寫、卸載清理。
- `src/utils/glyph.ts`：Unicode 路徑與缺字檢查。
- `src/utils/imageLoader.ts`：以路徑快取 Promise，合併同字併發請求，成功後保留快取，失敗移除供重試，15 秒逾時；讀取 alpha 檢查空白圖片，取得實際筆跡邊界供排列位置計算，不以此裁切或獨立縮放。
- `src/utils/inkLayout.ts`：使用統一倍率後的 alpha 邊界安排實際筆跡；完整圖片仍不裁切。
- `src/utils/layout.ts`：可獨立測試的設定驗證及排版。字元以 Array.from 拆分；空白佔格；換行建立新行；直式多行由右向左排列。
- `src/utils/canvasRenderer.ts`：Promise.all 載入不同字圖，使用完整原始 PNG（512 × 640 圖片的 x=0、y=0、寬=512、高=640），等比例置中於字格，保留區域內的透明留白與字形位置，以獨立 tile 的 source-in 著色保留 alpha，避免背景影響著色。作品上限 16,384 px 邊長與 3,200 萬像素，防止不合理的 Canvas 配置。
- `src/utils/download.ts`：同一張預覽畫布 toBlob 匯出 PNG，使用有意義檔名及短暫 object URL，下載後回收。

使用 Vue 原生 reactive/ref/computed，不引入狀態管理套件或 Router。作品固定使用 480 × 360 邏輯畫布（匯出 960 × 720 PNG），上下保留 4 px 安全邊距，左右不額外留安全邊距，以實際筆跡使用完整寬度；PNG 的透明留白可延伸到畫布外並由最終畫布邊界裁掉，預覽不另加內距或最低高度。Character size 調整字的大小，畫布尺寸保持固定；排版依實際 alpha 筆跡邊界計算間距，不把透明留白當成字的寬高，也不為滑桿最大值提前壓縮。空間充足時完整套用 Letter spacing；不足時先縮短空隙，只有筆跡本身放不下才重疊。橫排、直排及多行都遵循相同邊距；不以 PNG 外框限制字的位置，以免透明留白再次推擠筆跡。需要重疊時，先使用完整可用寬度或高度，不會在左右仍有未用空間時提早重疊。實際 Canvas 完整填滿棋盤格寬度並等比例顯示，兩者邊界對齊，不顯示捲軸；下載與預覽使用同一排版。單字大於可用畫布時才限制單字大小，避免裁切。字元大小與字距以邏輯像素表示；正式輸出兩倍解析度，放大品質仍受原始字圖限制。每張文字 PNG 使用完整畫布等比例縮放，不做固定邊距或筆跡邊界裁切。相同尺寸畫布採相同縮放比例，不依個別筆跡邊界放大，保留全部透明留白與字形位置。建議全部文字字圖使用 512 × 640 畫布；這是單字素材尺寸，與作品畫布 480 × 360 不同。

英文優先介面、繁體中文翻譯，響應式單欄／雙欄排版；控制項含標籤、鍵盤焦點、按鈕選取狀態及載入／錯誤回饋。棋盤背景只用於顯示透明區域，不會被匯出。

## 測試與驗收

Vitest 覆蓋 Unicode（含 supplementary code point）、類別篩選與資料完整性、缺字、水平／直式／換行排版、設定驗證、檔名、快取成功及失敗重試、Canvas 著色與比例、背景、載入與匯出錯誤。

素材補齊後人工驗收：選擇 I love you → 確認我愛你 → 變更顏色／字距／方向 → 切換透明／純色 → 下載並檢查 PNG 尺寸、alpha 與預覽一致；快速切換句子確認不出現過期內容；用鍵盤與窄螢幕操作。暫未加入 Playwright 或真實像素比對。

## Phase 2 路線（未實作）

後續才考慮自由英文輸入與伺服端翻譯、自訂中文、多版本筆跡、進階排版及分享連結。Phase 1 使用固定翻譯讓字庫可控、保留語意品質，也能在無外部服務下工作。

## 開發者字庫管理（Glyph Manager）

此工具是開發時的素材檢視頁，不是產品後台，也不提供上傳、刪除、登入或伺服端寫檔功能。

### 開啟方式

執行 `yarn dev`，開啟終端機顯示的網址並加上 `/glyphs`，預設為 `http://localhost:5173/glyphs`。若 Vite 使用其他 port 或 base，請沿用實際網址，例如 `/your-path/glyphs`。原本首頁功能維持不變，不使用 Vue Router。

管理頁包含透明棋盤格圖片卡片、中文字、Unicode、檔名及複製按鈕。搜尋會同時篩選已有字圖與缺字清單；統計始終顯示完整字庫的數量，不受搜尋影響。若剪貼簿權限不可用，頁面提供可選取的檔名以便手動複製。

### 掃描及更新

`tooling/glyphManifest.ts` 從實際 `public/glyphs/` 掃描有型別的 virtual manifest，管理工具與 Canvas 使用相同的現有字元清單。只接受真正檔案、有效 Unicode scalar value、大寫十六進位、不帶前導零及小寫 `.png` 副檔名。不合法的 PNG 名稱會被忽略，並在開發終端與管理頁顯示警告；非 PNG 文件不列入。BMP 以外字元也可正常解析。

新增、替換或移除 PNG 後，Vite watcher 會使清單失效並整頁重載，清除圖片與 Canvas 記憶體快取。也可按「重新掃描」，透過 Vite 既有的開發 WebSocket 重新掃描並重載；不新增後端 API。若連線失效會提示重試，可重新啟動 `yarn dev`。所有變更仍由你直接操作本機檔案。

### 搜尋並替換字圖

1. 搜尋 `愛`、`611B`、`U+611B` 或 `611B.png`（搜尋 Unicode 不分大小寫）。
2. 確認卡片並按「複製檔名（不含 .png）」，例如只複製 `611B`；缺字表也採用相同方式。
3. 將新的原創透明 PNG 命名為 `611B.png`，在檔案管理器覆蓋 `public/glyphs/611B.png`。
4. 等待自動更新，或按「重新掃描」，確認卡片與產品預覽已換成新圖。

統計從 `src/data/phrases.ts` 計算所有不重複且非空白的所需字元。「字庫總字數」包含未被短句使用的字；「已完成所需字」僅計算已備齊的所需字。這些數字依檔名與存在性計算，不是像素或內容品質驗證；損壞 PNG 會在卡片顯示讀取失敗而不顯示破圖。

### 正式環境隔離與測試

`src/main.ts` 只在 `import.meta.env.DEV` 且路徑為 `/glyphs` 時動態載入管理頁。production build 會移除分支及管理頁的獨立 JS/CSS；`yarn preview` 不會啟用管理工具。若靜態主機有 SPA fallback，production 的 `/glyphs` 可能顯示普通首頁，但不會顯示管理頁。原本公開 PNG 字圖仍維持公開，這不是對圖片檔案的存取限制。

`tests/glyphManager.test.ts` 驗證 Unicode 解析、中文／Unicode／檔名搜尋、去重統計、實際短句需求、新檔案重新掃描、非法檔名與資料夾警告，以及實際 production build 產物中不包含管理頁程式與樣式。

## Upload & Analyze（開發環境限定）

執行 `yarn dev`，從首頁的 **Upload & Analyze ↗** 進入，或開啟 `/upload-analyze`（預設 `http://localhost:5173/upload-analyze`）。字庫管理頁也有入口。使用既有的動態載入方式，沒有新增路由套件；正式建置不含頁面、入口、PSD Worker 或 ZIP 套件。正式主機若設定 SPA fallback，此路徑會顯示原本首頁。

### 使用流程

1. 在 Sketchbook 使用獨立圖層繪字，將圖層名稱設定為單一中文字，匯出 **8-bit RGB PSD**。
2. 拖曳 PSD 或點 Browse Files。新檔案會清除前一次結果；分析顯示原始畫布尺寸、圖層數及狀態。
3. 檢查預覽與名稱。`Layer 1` 等名稱須手動修正；不需要的圖層勾選「排除」。不進行 OCR。
4. 點卡片的 Download PNG 下載單張，或勾選後 Export Selected。Export All 不受勾選影響，會包含有效的隱藏圖層；仍有未確認圖層時會要求先修正或排除。
5. ZIP 包含 `glyphs/` 與 UTF-8 BOM 的 `glyph_mapping.csv`。重複字依固定圖層順序命名為 `771F.png`、`771F_alt.png`、`771F_alt2.png`，勾選不同圖層不會改變檔名。
6. 確認下載內容後，自行將需要的 PNG 放入 `public/glyphs/`；本工具完全不會寫入字庫。既有 Generator 僅使用標準 Unicode 檔名，`_alt` 是供人工挑選的替代素材，不會自動採用。

PNG 以 PSD 原始寬高建立完整透明畫布，按圖層絕對座標繪製，套用圖層與上層群組透明度；不裁切透明邊界、不縮放、不置中。只有落在原始文件外的像素會被文件邊界自然截掉。預覽縮圖不影響輸出。群組容器、透明空白及完整不透明白色背景不輸出；明確命名為「背景」、`Background` 的圖層預設排除，其他可疑圖層請手動確認。隱藏圖層預設不勾選，但可自行選取。

### 效能及錯誤處理

PSD 在背景 Worker 中延遲逐層解碼；僅保留壓縮像素資料與小縮圖，匯出時才建立完整文件 Canvas。預覽每頁 24 個圖層，重新上傳或離開頁面會終止 Worker、撤銷縮圖 URL。單張解碼失敗會顯示 Error，不影響其他圖層。ZIP 若有個別 PNG 失敗，仍保留成功檔案，頁面會告知失敗數量，CSV 記錄錯誤，避免靜默遺漏。

限制：64 MB 檔案、800 萬文件／單層像素、文件單邊 8192 px、1000 個圖層（含群組）、32 層群組、解析 90 秒、單張匯出 30 秒、ZIP 原始 PNG 合計 128 MB。超過時請拆分 PSD 或分批匯出。需要支援 Worker、OffscreenCanvas 2D 與 convertToBlob 的現代瀏覽器。

### PSD 相容性與驗證範圍

使用 `ag-psd` 讀取 PSD 內儲存的點陣像素，不重新繪製文字、智慧型物件或向量內容。僅支援 PSD v1、8-bit RGB；不支援 PSB、CMYK、16／32-bit。遮色片、圖層效果、剪裁及特殊混合模式（含上層群組）會標為 Error，請先在繪圖軟體中點陣化並移除相關效果；本階段不模擬 Photoshop 的合成引擎。

`tests/uploadAnalyze.test.ts` 使用實際 PSD 編碼／解碼的測試文件，驗證名稱、補充平面字、巢狀群組、隱藏狀態、透明像素、原始座標、不同畫布、Worker 訊息流程、命名、單張下載、ZIP 與 CSV。Canvas API 使用測試替身，尚未完成真實瀏覽器像素驗收。先前提供的 Sketchbook PSD 在本次環境無法取用，因此其真實檔案相容性仍待驗證；不能將合成測試視為 Sketchbook 實檔驗收。
