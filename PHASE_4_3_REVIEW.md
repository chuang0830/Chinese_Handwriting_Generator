# Phase 4.3 翻譯品質與測試

日期：2026-11-25。範圍為翻譯驗證及已核准的 manifest focus 修正，不進入 Phase 5，不 commit、push 或部署。

## 已完成

- 移除 Generator 的視窗 focus 強制更新。切換 DevTools 或切回網站不再額外刷新索引，也不清空正在顯示的作品。
- 保留 60 秒索引記憶體快取、合併同時請求、手動刷新及字庫更新通知。覆蓋圖片的版本參數保持原有行為。
- 新增回歸測試，驗證 focus 不呼叫索引、字庫更新強制刷新、卸載後清除 listener。
- 增加英、西、日、韓、法、簡體中文的替身回應測試，驗證保留原文、顯示偵測結果（含低信心）、有效中文可套用。這些測試不驗證 Azure 翻譯品質。
- 既有測試涵蓋超長譯文不截斷、無效結果、舊回應競態、錯誤重試、缺字阻擋、額度不足及 API 限流。
- 新增 `yarn translation:check`，呼叫已啟動的本機 API，輸出 10 筆多語言真實譯文及人工審查重點。總輸入 145 個 Unicode code points；實際計費依 Azure 計量，腳本不自動重試。

## 真實服務驗證限制

本次 localhost:3000 無服務可連線（連線失敗），直接呼叫 Azure 也遇到 DNS ENOTFOUND。因此沒有本次多語言真實譯文可供品質驗收，不能將替身測試當作真實品質通過。先前「I love you → 我愛你」的成功紀錄僅是歷史單筆驗證。

請啟動 `yarn dev`，另開終端機執行 `yarn translation:check`。若服務使用不同埠，執行 `yarn translation:check http://localhost:實際埠號`；origin 必須和伺服器設定相符。若遇 429，等待限流解除後再由使用者重跑。腳本遇到第一筆錯誤即停止。成功回應仍須人工檢查語意，不要求每個譯文與參考用語逐字相同。

## 費用確認

2026-11-25 查閱 Azure 官方定價：https://azure.microsoft.com/en-us/pricing/details/translator/ 。F0 列每月 200 萬字元免費；S1 是付費方案，不應視為包含相同免費額度。官方 FAQ：https://www.microsoft.com/en-us/translator/business/faq/ 。

尚無權限證實此專案資源的實際 SKU 或當月用量。使用者須在 Translator 資源確認定價層為 F0，並在 Azure 檢查用量及帳務；網站的單次長度及單 instance 限流不是全域月額度保證。正式環境平台限流與資源費用確認仍待完成。

## 未完成及下一步

- 真實多語言品質、語言誤判、桌面與手機的完整人工驗收。
- 實際資源方案與帳務用量確認，以及使用者授權後的部署。
- 大型字庫仍傳送完整 manifest，這次只移除多餘 focus 請求；未實作按字查詢或宣稱解決兩萬字傳輸成本。
- Phase 5 缺字統計尚未開始。

## 修改檔案

`src/composables/useHandwritingRenderer.ts`、`tests/rendererState.test.ts`、`tests/customText.test.ts`、`scripts/check-translations.mjs`、`package.json`、`README.md`、`SPEC.md`、`handwriting-roadmap.md`、本報告。

## 自動檢查結果

Prettier、`yarn typecheck`、`yarn lint`、`yarn test`（18 個測試檔案，403 個測試）及 `yarn build` 通過。`yarn translation:check` 因本機 API 未啟動以結束碼 1 停止，未取得譯文。
