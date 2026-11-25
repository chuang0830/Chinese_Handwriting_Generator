# Ink & Meaning — Chinese Handwriting Generator

Vue 3 + TypeScript + Vite 中文手寫藝術產生器。精選英文短句搭配繁體中文，以創作者真實透明 PNG 組成作品，支援顏色、大小、字距、橫排／直排、背景及 PNG 下載。

後續規格以 [handwriting-roadmap.md](./handwriting-roadmap.md) 為準；原始 Phase 1／2 規格保留於 `SPEC.md`。**Phase 3.4 已完成，使用者確認驗收並授權提交及部署**；Phase 3.5 仍待另行確認。不自動 commit、push 或部署。

## 啟動

```bash
yarn install
yarn dev
```

依終端機顯示的網址（通常 `http://localhost:3000`）操作。Vercel CLI 需先登入並連結現有專案，六個 R2 變數需涵蓋 Development。設定更新後可執行 `yarn vercel pull --environment=development`，再重啟。此操作不部署網站。

`yarn dev` 啟動 Vercel 開發環境（前端及 API）；`yarn dev:vite` 僅啟動 Vite，適合單純調整樣式。`yarn dev` 透過 `scripts/dev.mjs` 啟動 Vercel，避免 CLI 將直接別名誤判為遞迴；`vercel.json` 明確指定內部使用 Vite。

## R2 字庫與 Generator

**R2 是唯一執行時字庫來源**，不存在本地 fallback。頁面從 `/api/glyphs/manifest` 載入完整索引，檢查缺字後只下載當前短句所需的 PNG；同字重複出現共用載入與快取。空字庫、缺字、API 失敗或圖片失敗均阻止不完整下載。

- 支援大寫 Unicode 十六進位檔名與補充平面字：`6211.png`、`20000.png`。
- 支援 `611B.png`、`611B_alt.png`、`611B_alt2.png` 等替代版。標準 PNG 優先；只有 alt 時使用數字最小者。同名物件分別位於根目錄與 `glyphs/` 時，完整 key 仍各自保留。
- 短句內有多版本的字會顯示選擇欄位；切換版本不改變排版設定。相同字在同張作品採相同選擇。
- **Refresh glyph library** 重新取得索引；R2 新字不需重新部署。索引暖實例與瀏覽器快取最長各 60 秒；更新後等待伺服器快取到期再重整即可。沒有定時輪詢。
- 圖片使用匿名 CORS，且在指派 `src` 前設定 `crossOrigin`。URL 加入 ETag／修改時間作為版本識別，避免覆蓋後沿用舊圖。
- 圖片 Promise 快取最多 128 個 URL；失敗會移出快取以便重試。過期 render／manifest 不得覆蓋新結果，離開頁面會取消待執行的 animation frame。
- 固定作品畫布 **480 × 360 px**，PNG 匯出 **960 × 720 px**。素材使用完整原始畫布等比例縮放，不裁切透明留白、不拉伸。排版維持既有 alpha 筆跡邊界算法，空間不足才縮短字距或重疊。

## 環境變數

僅在伺服器端讀取，**不可加 `VITE_` 前綴**。參考 `.env.example`，本機設定放 `.env.local`。

| 變數                   | 用途                                                              |
| ---------------------- | ----------------------------------------------------------------- |
| `R2_ACCOUNT_ID`        | 32 位十六進位 Cloudflare 帳號 ID                                  |
| `R2_ACCESS_KEY_ID`     | R2 S3 API Access Key ID                                           |
| `R2_SECRET_ACCESS_KEY` | R2 S3 API Secret Access Key                                       |
| `R2_BUCKET_NAME`       | 字庫 bucket                                                       |
| `R2_ENDPOINT`          | `https://<account-id>.r2.cloudflarestorage.com`，不含 bucket 路徑 |
| `R2_PUBLIC_URL`        | 公開 bucket 根網址，例如 `https://pub-….r2.dev` 或自訂網域        |

`R2_ENDPOINT` 不是 Public Development URL；`r2.dev` 網址應填 `R2_PUBLIC_URL`。`.env`、`.env.*`、`.vercel/` 都已被 Git 忽略，僅追蹤沒有真實憑證的 `.env.example`。Vercel 的 Production 與 Development 設定分開；Production 設定變更後須由使用者自行部署才套用。

```bash
yarn r2:check
```

連線檢查只驗證 R2 的 bucket 列舉權限，不驗證公開 PNG 與瀏覽器 Canvas。`R2_DNS_ERROR` 表示執行環境無法解析端點，不能據此判定 Token 是否有效。遷移上傳需該 bucket 的 Object Read & Write 權限；部署的唯讀 API 僅需 Object Read。

## Phase 3.2 遷移與驗證

`public/glyphs/` 已在遷移與使用者瀏覽器驗收完成後移除，Generator 與字庫檢視只讀 R2。以下指令保留作為遷移過程記錄，目前無需重跑已完成的遷移。

```bash
# 預檢：比對本地 PNG、R2 檔名與內容，不寫入或刪除
yarn glyphs:migrate

# 無同名衝突後：只上傳缺少的 PNG，並驗證完整內容與公開 CORS
yarn glyphs:migrate --apply

# 完成瀏覽器驗收後：重新驗證全部內容，成功才移除本地目錄
yarn glyphs:migrate --apply --remove-local
```

預檢會列出本地張數、R2 物件數、缺少檔案與同名衝突；成功執行的報告保存在被 Git 忽略的 `migration-reports/glyph-migration.json`。報告包含來源檔名、目標 key、大小、SHA-256 與驗證結果，不包含憑證。連線在預檢前失敗時不會產生新的成功報告。

- 素材完全照原始 bytes 上傳，不重新編碼、裁切、縮放或置中。
- 同名內容不同且沒有明確保留決策時，**整批在任何上傳之前停止**；請人工決定要保留的版本，若兩版都要留，可將其中一版命名為尚未使用的 `_alt` 檔名後再遷移。腳本不會自動替換 R2 原檔。
- 寫入使用 `If-None-Match: *`，避免預檢後有其他操作新增同名物件而被覆蓋。
- 每張逐一下載 R2 bytes 比對 SHA-256，並以 `Origin: http://localhost:3000` 讀取公開 PNG，比對 bytes、`image/png` 與 CORS 的 `Access-Control-Allow-Origin`（`*` 或該本機來源）。這是本機來源的 HTTP 驗證，不代表正式網域也通過 CORS。
- 所有對應 key 必須出現在重新掃描的 R2 清單。清理前再讀取本地與雲端 hash；新增、改動檔案、CORS 或網路驗證失敗，都保留本地目錄。
- 未知檔案、子目錄、symlink、空目錄或不合法 PNG 會阻止遷移／清理；R2 的其他字圖不受影響。若中途失敗，已成功新增的檔案留在 R2，可安全重跑，不會重複覆蓋。

**目前實際狀態：** Phase 3.2 完成。本地 16 張已處理，R2 共 18 張；`60F3.png` 保留 R2 版本。遷移報告確認全部雲端內容、公開 PNG 與 CORS 通過；使用者也確認 Generator 預覽、排版及 PNG 下載正常。清理時再次核對全部本地 SHA-256 未改變、檔名與數量完全對應報告，並以本機 API 確認所有目標 key 仍存在於 R2 完整索引，才移除本地目錄。由於此執行環境無法直連 R2，最後清理沿用已通過的遷移內容驗證與使用者瀏覽器驗收，沒有宣稱重新執行 S3 圖片下載比對。報告已更新 `localRemoved: true`，前端產物不再包含本地字庫。

### 瀏覽器驗收

執行 `yarn dev`，逐一確認：精選短句、缺字／空字庫、索引錯誤重試、顏色／大小／字距、橫排／直排、背景、多版本切換、PNG 透明背景及 960 × 720 尺寸、快速切換沒有舊結果、新增 R2 字圖後重整可見。CORS 必須允許實際本機及正式網站來源的 GET／HEAD。

單元測試以 Canvas 替身驗證載入順序、CORS 錯誤、來源全畫布、排版與匯出錯誤；真實瀏覽器預覽與 PNG 下載已由使用者確認正常；未執行自動逐像素比對。資料遷移、瀏覽器驗收與本地清理均已完成。以上為 Phase 3.2 的驗收紀錄。

## 唯讀 API

| 路徑                                  | 回應                                                                 |
| ------------------------------------- | -------------------------------------------------------------------- |
| `/api/glyphs?q=愛&page=1&pageSize=30` | 中文／Unicode／檔名搜尋、分頁與總數；pageSize 限 30／40／50，預設 30 |
| `/api/glyphs/manifest`                | 全部字與版本，不受管理頁分頁影響                                     |
| `/api/glyph-index`                    | manifest 的相容別名                                                  |
| `/api/r2-health`                      | 實際讀取最多一個物件的 ListObjectsV2 連線探測                        |

以上為公開 GET／HEAD 讀取介面；Phase 3.3 另加入受保護的管理操作。錯誤為 `{ "error": { "code": "...", "message": "..." } }`，不序列化原始 SDK 訊息或憑證。清單回傳 `items`、`query`、`page`、`pageSize`、`total`、`totalPages`、`generatedAt`、`ignoredObjects`；完整索引回傳 `characters`、`entries`、字數與圖片總數，各 entry 含 `defaultKey` 與所有 `variants`。

掃描跟隨所有 R2 continuation token，同時請求共用一次掃描；單次掃描最多 20 秒、50,000 個物件／100 頁，JSON 最多 4,000,000 bytes。超過或回應不完整即回傳錯誤，不截斷索引，也不使用本地檔案。Functions 為 Node runtime，30 秒上限；Vercel 另行打包 API，`yarn build` 產生前端 `dist/`。

## Developer Tools

`/glyphs` 與 `/upload-analyze` 在開發及正式環境皆提供首頁入口，進入後須管理員登入；Generator 保持公開。未新增 Router 或資料庫。

Glyph Manager 支援 R2 搜尋、每頁 30／40／50 筆、缺字統計、預覽、下載、新增 PNG、確認覆蓋及確認刪除。勾選確認並使用物件 ETag 避免操作舊版本。

Upload & Analyze 保持原有 PSD 工具：瀏覽器 Worker 解碼、確認中文字、完整透明 PNG、選取、重複字命名、單張下載、ZIP 與 UTF-8 BOM CSV。Phase 3.4 加入明確確認後的 R2 上傳。支援 8-bit RGB PSD；遮色片、效果與特殊混合需先點陣化。真實 Sketchbook PSD 相容性仍需使用者實檔驗收。

## 程式結構與檢查

- `src/services/cloudGlyphLibrary.ts`：型別驗證、完整索引快取、雲端 URL 與版本。
- `src/composables/useHandwritingRenderer.ts`：非同步索引、缺字、版本選擇與過期結果防護。
- `src/utils/imageLoader.ts`：匿名 CORS、PNG 讀取、alpha 邊界、圖片快取。
- `src/utils/canvasRenderer.ts`、`layout.ts`、`inkLayout.ts`：既有作品渲染與排版。
- `shared/`：JSON 型別與 Unicode／alt 檔名解析，前後端共用。
- `server/`、`api/`：伺服器端 R2 與唯讀 Functions。
- `tooling/glyphMigration.ts`、`r2MigrationStore.ts`：本地遷移與雜湊／公開圖驗證，不是網站 API。

```bash
yarn format
yarn typecheck
yarn lint
yarn test
yarn build
```

未實作翻譯、一般使用者登入、付款、資料庫或缺字分析；後續階段須依 Roadmap 逐階段驗收及確認。

遷移決策檔 `glyph-migration-policy.json` 的 `keepR2` 僅對明確指定的檔名生效。目前使用者指定保留 R2 的 `60F3.png`。報告以 `retained-r2` 記錄，保留本地 SHA-256 與選定雲端版本的 `expectedRemoteSha256`；下載與公開 PNG 驗證以雲端 hash 為準，選定的雲端物件若已不存在即停止。其他檔案衝突仍會阻止整批上傳。

## Phase 3.3 管理員設定與驗收

1. 執行 `yarn admin:setup`，輸入至少 8 字元的管理密碼。腳本不回顯密碼，將雜湊、隨機簽章密鑰及本機 origin 寫入 `.env.local`，不儲存明文。
2. 在 Vercel 設定 `ADMIN_PASSWORD_HASH`、`ADMIN_SESSION_SECRET`、`ADMIN_ALLOWED_ORIGIN`，不加 `VITE_`。Development origin 為 `http://localhost:3000`；Production 使用實際 HTTPS 網域，不含結尾斜線。Preview 若要使用工具，也須設定相符 origin。
3. Vercel Functions 使用的 Development 變數也必須設定；執行 `yarn vercel pull --environment=development` 後重新啟動 `yarn dev`。請先確認遠端已存妥三個值，避免 pull 覆蓋本機設定。
4. R2 token 需具指定 bucket 的物件讀寫權限。正式環境另於 Vercel Firewall 設定 `/api/admin/login` POST 的每 IP 每分鐘 5 次限制；程式內限制僅對單一 Function instance 有效，不能代替平台限流。

登入以 scrypt 雜湊驗證，四小時有效的簽章 HttpOnly／SameSite=Strict cookie 保存 session，HTTPS 加 Secure。寫入需精確 Origin 與 CSRF token。登出清除目前瀏覽器 cookie；無資料庫的 session 無法單獨撤銷已被複製的 cookie，輪換 session secret 或密碼雜湊可使既有 session 全部失效。

| API                                    | 用途                      |
| -------------------------------------- | ------------------------- |
| POST `/api/admin/login`                | 密碼登入                  |
| GET `/api/admin/session`               | 檢查登入與取得 CSRF token |
| POST `/api/admin/logout`               | 登出                      |
| POST `/api/glyphs`                     | 新增／確認覆蓋 PNG        |
| DELETE `/api/glyphs/[filename]`        | 確認刪除                  |
| GET `/api/admin/download?key=6211.png` | PNG 附件下載              |
| POST `/api/admin/reindex`              | 修復字庫版本標記          |

PNG 限 2 MB、單邊最多 4096 px、總像素最多 400 萬；伺服器驗證 PNG 解碼、CRC 及非全透明，儲存原始 bytes，不裁切或縮放。保留 Unicode、`_alt`、`_alt2` 命名。新增使用 IfNoneMatch，覆蓋使用 IfMatch。刪除先 HEAD 比對 ETag 再 DELETE；R2 未提供此流程的原子條件刪除保證，請避免同時對同一檔案進行刪除及覆蓋。

寫入後更新 R2 `_system/glyph-revision`，使不同 Function instance 重新載入索引；此物件不列為字圖。若圖片已更新而標記失敗，畫面提供重新整理索引操作，不應重複上傳。Generator 於重新聚焦或同來源管理頁通知時更新索引及圖片版本。

自動測試使用測試替身，不寫入真實 R2。Phase 3.3 已經使用者確認登入及字庫操作正常。不自動 commit、push 或部署。

## Phase 3.4：PSD 圖層直接上傳 R2

登入 `/upload-analyze` 後：

1. 選擇 Sketchbook PSD，等待分析完成；確認中文字、圖層勾選及排除狀態。
2. 「上傳雲端字庫」會讀取完整雲端索引，避開已有檔名及同批圖層，建議下一個可用 Unicode／alt 檔名。必要時可按「重新比對雲端」。
3. 可手動修改各圖層的雲端 PNG 檔名，例如 `611B.png`、`611B_alt.png`、`611B_alt2.png`。編碼必須對應已確認的單一中文字；同批重名會阻擋。雲端檔名與原有 PNG／ZIP／CSV 下載命名分開，原下載行為保留。
4. 若手動指定已存在的檔名，必須勾選該檔案的覆蓋確認；使用比對時的 ETag 條件寫入。雲端版本變更後會取消覆蓋確認，需再次確認。
5. Upload Selected 只處理勾選且有效的圖層；Upload All 包含有效隱藏圖層，但不包含空白、錯誤或明確排除項目。有待確認的圖層須先修正或排除。
6. 實際已處理圖層數顯示進度，分別統計成功／失敗／略過。個別 PNG 產生或上傳失敗不會阻止其他圖層；「重試失敗項目」保留檔名。若連線中斷但雲端已存檔，重新比對後須明確確認同名檔案；API 比對相同 bytes 可安全回報已完成，不自動新增另一個 alt。
7. 上傳後更新雲端版本標記及前端索引，Glyph Manager 與 Generator 可讀取新字圖。若圖片已存而索引更新失敗，顯示警告及「重試索引同步」，不必重新上傳圖片。

新增受管理員 session、Origin 及 CSRF 保護的 POST `/api/glyphs/batch`。JSON `{ items: [{ id, character, filename, key, overwrite, expectedEtag?, pngBase64 }] }`，回應逐項 `results`（success／failed、code、message）。每請求限 1–2 項、JSON 最多 3 MB，並沿用單張 PNG 的 2 MB／4096 px／400 萬像素限制。前端依序逐張產生 PNG 並呼叫此端點，不一次保留所有完整 PNG。API 可回傳部分成功；若先前項目處理較久，後續項目會回報尚未上傳、需重試。

沒有新套件或新環境變數。不新增本地字庫、資料庫、翻譯或自動部署。使用者已完成上傳操作並確認本階段驗收；真實斷線重試尚未人工驗證，相關錯誤流程由自動測試覆蓋。自動測試使用產生的透明測試 PNG 與記憶體儲存替身，並未操作真實 R2 字庫。

### 圖層排除操作

圖層卡片僅保留「排除」勾選框，取消勾選即可恢復。雲端上傳及 ZIP 下載處理所有的有效圖層，不再提供獨立的選取狀態。雲端已存在相同中文字或同批重複字，雲端卡片以紅框與文字提醒；合法的新 alt 版本仍可新增，同檔名覆蓋仍須明確確認。

雲端上傳範圍更新：未命名或待確認的圖層直接略過，不再阻擋其他有效字圖；是否上傳以各圖層的有效命名及「排除」狀態決定。ZIP 下載仍保留原有待確認檢查。

## Phase 3.5 檢查

程式檢查、修正與自動測試已完成；平台設定及新版本部署驗收待確認。完整結果、限制與操作設定見 [PHASE_3_5_REVIEW.md](./PHASE_3_5_REVIEW.md)。本次未 commit、push 或部署，不進入 Phase 4。

## Phase 4.1：翻譯 API

採 Azure Translator 標準文字翻譯 REST API 3.0，沿用 Vercel Functions，未新增套件。此階段只建立 API，不改 Generator UI、不記錄字元需求、不修改字庫。

### 設定

1. 在 Azure Portal 建立 **Translator 單一服務**資源，明確選擇 **F0** 免費方案。建議 Global 資源；若區域性資源可使用 F0，也可選擇並填寫區域。建立資源及接受 Azure 條款由使用者操作，不會自動建立付費資源或升級。
2. 在資源的 **Keys and Endpoint** 取得金鑰；不要貼在聊天或提交至 Git。
3. 在 `.env.local` 及 Vercel 的 Development／Production 分別加入 `AZURE_TRANSLATOR_KEY`。區域性或 multi-service 資源另填 `AZURE_TRANSLATOR_REGION`，例如 `eastasia`；單一服務 Global 資源留空。
4. `TRANSLATOR_ALLOWED_ORIGIN` 預設沿用現有 `ADMIN_ALLOWED_ORIGIN`，因此已有本機／正式網址設定時不必新增。若另設：Development 為 `http://localhost:3000`，Production 為正式 HTTPS origin，均不含結尾斜線。
5. 不使用 `VITE_` 前綴。Vercel 填值不加外層引號。本機 Functions 也需要 Vercel Development 設定；存妥遠端值後執行 `yarn vercel pull --environment=development`，重新啟動 `yarn dev`。

固定使用全球標準端點 `api.cognitive.microsofttranslator.com`，不接受用戶指定 endpoint、來源或目標語言。自訂網域、私人端點或虛擬網路專用 Azure 資源不在本次支援範圍。

### 驗收 API

啟動後，在另一個終端機執行（不需要在指令填金鑰）：

```bash
curl -i http://localhost:3000/api/translate   -H 'Content-Type: application/json'   -H 'Origin: http://localhost:3000'   --data '{"text":"I love you"}'
```

成功回應結構：

```json
{
  "translatedText": "我愛你",
  "targetLanguage": "zh-Hant",
  "characterCount": 3,
  "exceedsArtworkLimit": false,
  "warning": null,
  "detectedLanguage": { "language": "en", "score": 1 }
}
```

這是結構示例，實際翻譯文字及語言信心分數由 Azure 決定。API 僅接受 POST JSON `{text}`，輸入最多 100 Unicode 字元、body 最多 8 KB；回應 no-store。不能指定翻譯目的地或其他上游參數。不需要管理員登入，但限制精確 Origin；Origin 可被非瀏覽器客戶端偽造，不能視為身分驗證。

金鑰留在伺服器，文字只傳至 Azure 處理，不存入資料庫／R2、不記錄文字或金鑰。沒有預設自動重試，避免逾時重送產生額外計量。10 秒逾時、供應商回應最多 64 KB，只回傳通過型別與繁體中文目標驗證的欄位。額度耗盡、權限失敗、來源不符、輸入錯誤、上游限流、暫時故障及連線逾時有各自的錯誤代碼；不回傳原始 Azure 訊息。

### 額度與防護限制

Azure 官方定價目前列 F0 每月 200 萬字元免費；必須自行確認資源實際選的是 F0，其他方案的費用不能由本網站保證。程式無法從 API Key 驗證訂閱方案，也沒有跨所有 instance 的每月字數計量。

程式內每個 Function instance：同一 IP 每分鐘最多 10 次、全部來源最多 60 次及 6,000 字元、同時最多 2 個翻譯。超過回 429／Retry-After: 60；這不是分散式全域計費上限，攻擊者也可能偽造或更換來源。對外啟用前另在 Vercel Firewall 評估 `/api/translate` 的 POST 全域 IP 限流；Hobby 若已有登入限流，先確認方案規則數限制，不要直接移除既有登入保護。正式環境若尚未完成平台限制，可先不設定 Production 翻譯金鑰，讓翻譯回 503 而其他功能正常。

官方參考：

- https://azure.microsoft.com/en-us/pricing/details/translator/
- https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/translate
- https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/status-response-codes

新增檔案：`api/translate.ts`、`server/translation/translator.ts`、`server/translation/http.ts`、`shared/translation.ts`、`tests/translation.test.ts`。修改 `.env.example`、正式建置憑證隔離測試與規格文件。尚待使用者設定 Azure 並驗收真實結果；替身測試不代表已驗證機器翻譯品質。Phase 4.2 的輸入、結果編輯與手寫產生介面留待本階段驗收後另行確認。

翻譯長度：輸入最多 100 個 Unicode 字元（含空格與標點）。手寫作品的最終中文以 20 個中文字為上限（補充平面中文字算一字，空白與標點不計）。API 保留完整譯文，超過時回傳 `exceedsArtworkLimit: true` 與 `warning`，讓 Phase 4.2 介面提示縮短或修改，不截斷或丟棄翻譯結果；最終手動修改後的長度限制須在 4.2 再驗證。

## Phase 4.2：自訂文字與翻譯介面

首頁「Find your words」保留 Curated phrases，新增 Your own words：

1. 輸入最多 100 個 Unicode 字元，按 Translate & Preview；翻譯成功直接套用畫布，無須確認中文。
2. 顯示機器翻譯標示及完整譯文。Edit Chinese (optional) 預設摺疊，需要時展開修改並按 Update preview。
3. 超過 20 個中文字時保留完整翻譯，提示縮短原文或選用中文編輯，不截斷、不建立不合法作品。新翻譯開始會清空上一份自訂畫布，避免誤下載舊內容。
4. 缺字沿用既有提示及下載限制，不以其他字型補字。自訂作品沿用原有排版及 PNG 匯出。

翻譯期間修改來源、中文或離開自訂模式會取消／忽略舊請求，避免慢回應覆蓋編輯。錯誤保留草稿並允許重試；不自動重試 Azure。API 服務未設定時，精選短句仍可使用。

新增 `src/components/CustomTextEditor.vue`、`src/composables/useCustomText.ts`、`src/services/translation.ts`、`tests/customText.test.ts`；修改 `src/App.vue`、`src/components/HandwritingPreview.vue` 與規格文件。未新增套件或環境變數。

本機瀏覽器實測：`I miss you` → Azure 回傳「我想你了」；顯示缺少「了」，確認後停用下載；修改為「我想你」後確認，可生成並下載 `chinese-handwriting-custom-phrase.png`。這是一筆真實流程驗證，不代表所有語言與翻譯品質已驗收。Prettier、TypeScript、ESLint、394 個測試及正式建置全部通過；實際下載 PNG 為 960 × 720 px 且含透明像素。實體手機／iPad、完整多語言品質及正式部署驗收留待 Phase 4.3 與使用者確認。本階段未 commit、push 或部署。

文字來源切換時，各自顯示所選精選短句或已確認自訂文字；尚未確認任何自訂內容時，畫布及文字說明清空，顯示開始提示並停用下載，不以精選短句補位。空文字不建立 Canvas，晚到的舊繪圖結果也不能恢復舊作品。

## Phase 4.3 驗證

啟動 `yarn dev` 後，另開終端機執行 `yarn translation:check`（預設 localhost:3000；其他本機 origin 可作為第一個參數）。腳本送出 10 筆短句，每筆只嘗試一次；遇到錯誤即停止。會消耗 Azure 字元額度，請避開剛密集翻譯後的每分鐘限流時段。輸出含真實譯文、語言辨識與人工審查重點；不以固定字串比對判定翻譯好壞，不讀取或輸出金鑰。

切回視窗不再強制刷新 manifest。仍保留 60 秒記憶體快取、請求合併、手動 Refresh、管理員修改字庫後同頁與跨頁的快取失效通知。完整索引與兩萬字的傳輸量問題尚未改為按字查詢，本次不宣稱已解決大型索引架構。

本階段結果與待驗收事項見 `PHASE_4_3_REVIEW.md`。

## 字圖需求後台及按需索引

`/glyphs` 分成「現有字」與「使用者字圖需求」兩個 Tab，移除統計卡片及精選短句缺字區塊，保留各自搜尋與分頁狀態，按需載入資料。提供目前待補／已備齊狀態、需求次數、最近日期與全部現有字圖 CSV 匯出。Generator 只取得本次所需字圖的 manifest，保留多版本與缺字檢查。需求統計須另建私有 R2 bucket 並設定伺服器端 `R2_ANALYTICS_BUCKET_NAME`；不會將需求紀錄存進公開圖片 bucket。完整設定、計數規則、API、測試及低流量儲存限制見 [GLYPH_DEMAND_REVIEW.md](./GLYPH_DEMAND_REVIEW.md)。
