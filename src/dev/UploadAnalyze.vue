<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import type {
  ImportLayer,
  WorkerReply,
  AnalyzedLayer,
} from "../types/glyphImport";
import { analyzeLayers } from "./upload-analyze/unicodeNaming";
import { MAX_FILE_BYTES } from "./upload-analyze/limits";
import {
  createZip,
  downloadBlob,
  exportCandidates,
} from "./upload-analyze/zipExporter";
import CloudUploadPanel from "./upload-analyze/CloudUploadPanel.vue";
import PsdUploader from "./upload-analyze/PsdUploader.vue";
import LayerPreviewCard from "./upload-analyze/LayerPreviewCard.vue";
const home = import.meta.env.BASE_URL;
const layers = ref<ImportLayer[]>([]),
  filename = ref(""),
  fileSize = ref(0),
  dimensions = ref("");
const cloudUploading = ref(false);
const processing = ref(false),
  exporting = ref(false),
  notice = ref(""),
  error = ref(""),
  page = ref(1),
  downloading = ref<number>();
const analyzed = computed(() => analyzeLayers(layers.value));
const pages = computed(() =>
  Math.max(1, Math.ceil(analyzed.value.length / 24)),
);
const displayed = computed(() =>
  analyzed.value.slice((page.value - 1) * 24, page.value * 24),
);
const stats = computed(() => ({
  total: layers.value.length,
  ready: analyzed.value.filter((l) => l.ready).length,
  review: analyzed.value.filter((l) => l.status === "Needs Review").length,
  duplicates: analyzed.value.filter((l) => l.duplicate).length,
  skipped: analyzed.value.filter((l) => l.status === "Skipped").length,
  errors: analyzed.value.filter((l) => l.status === "Error").length,
}));
const selectedCount = computed(
  () =>
    analyzed.value.filter(
      (l) => l.selected && !l.excluded && !l.skipped && !l.error,
    ).length,
);
let worker: Worker | undefined,
  timer: ReturnType<typeof setTimeout> | undefined,
  requestId = 0;
const pending = new Map<
  number,
  {
    resolve: (blob: Blob) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();
function stop() {
  worker?.terminate();
  worker = undefined;
  clearTimeout(timer);
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(new Error("處理已取消，請重新上傳 PSD。"));
  }
  pending.clear();
}
function clearLayers() {
  for (const layer of layers.value)
    if (layer.preview) URL.revokeObjectURL(layer.preview);
  layers.value = [];
}
function fail(message: string) {
  error.value = message;
  processing.value = false;
  stop();
  clearLayers();
}
async function upload(file: File) {
  stop();
  clearLayers();
  filename.value = file.name;
  fileSize.value = file.size;
  dimensions.value = "";
  page.value = 1;
  notice.value = "";
  error.value = "";
  processing.value = false;
  if (!/\.psd$/iu.test(file.name)) {
    error.value = "只支援 .psd，請從 Sketchbook 匯出 PSD。";
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    error.value = "PSD 超過 64 MB，請拆分後再上傳。";
    return;
  }
  if (typeof OffscreenCanvas === "undefined" || typeof Worker === "undefined") {
    error.value =
      "瀏覽器缺少背景 Canvas 支援，請更新 Chrome、Edge、Firefox 或 Safari 後重試。";
    return;
  }
  processing.value = true;
  const current = new Worker(
    new URL("./upload-analyze/psd.worker.ts", import.meta.url),
    { type: "module" },
  );
  worker = current;
  timer = setTimeout(() => {
    if (worker === current)
      fail("解析超過 90 秒，已停止處理。請拆分 PSD 後重試。");
  }, 90000);
  current.onerror = () => {
    if (worker === current)
      fail("PSD 處理中斷。請確認檔案未損毀，或減少圖層後重試。");
  };
  current.onmessage = (event: MessageEvent<WorkerReply>) => {
    if (worker !== current) return;
    const reply = event.data;
    if (reply.type === "layer") {
      layers.value.push({
        ...reply.layer,
        preview: reply.thumbnail
          ? URL.createObjectURL(reply.thumbnail)
          : undefined,
      });
    } else if (reply.type === "done") {
      processing.value = false;
      clearTimeout(timer);
      dimensions.value = `${reply.width} × ${reply.height} px`;
      notice.value = "解析完成。請確認中文字與排除狀態後匯出。";
    } else if (reply.type === "error") fail(reply.message);
    else {
      const item = pending.get(reply.requestId);
      if (item) {
        clearTimeout(item.timer);
        pending.delete(reply.requestId);
        if (reply.blob) item.resolve(reply.blob);
        else item.reject(new Error(reply.error || "PNG 產生失敗"));
      }
    }
  };
  try {
    const buffer = await file.arrayBuffer();
    if (worker === current)
      current.postMessage({ type: "parse", buffer }, [buffer]);
  } catch {
    if (worker === current) fail("無法讀取檔案，請重新選擇 PSD。");
  }
}
function getPng(id: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (!worker) {
      reject(new Error("請先上傳 PSD。"));
      return;
    }
    const key = ++requestId;
    const timeout = setTimeout(() => {
      pending.delete(key);
      reject(new Error("PNG 產生逾時，請重新上傳或分批匯出。"));
    }, 30000);
    pending.set(key, { resolve, reject, timer: timeout });
    worker.postMessage({ type: "png", id, requestId: key });
  });
}
function update(id: number, values: Partial<ImportLayer>) {
  const layer = layers.value.find((item) => item.id === id);
  if (layer) Object.assign(layer, values);
}
function selectAll(value: boolean) {
  for (const layer of analyzed.value)
    update(layer.id, { selected: value && layer.ready });
}
async function single(layer: AnalyzedLayer) {
  exporting.value = true;
  downloading.value = layer.id;
  error.value = "";
  try {
    downloadBlob(await getPng(layer.id), layer.filename);
    notice.value = `已下載 ${layer.filename}`;
  } catch (e) {
    error.value = e instanceof Error ? e.message : "PNG 下載失敗，請重試。";
  } finally {
    exporting.value = false;
    downloading.value = undefined;
  }
}
async function exportZip(mode: "all" | "selected") {
  error.value = "";
  notice.value = "";
  try {
    const candidates = exportCandidates(analyzed.value, mode);
    exporting.value = true;
    notice.value = "正在產生 PNG 與 ZIP…";
    const result = await createZip(candidates, getPng);
    downloadBlob(
      result.blob,
      mode === "all" ? "handwriting_glyphs.zip" : "handwriting_selected.zip",
    );
    notice.value = result.failures.size
      ? `已匯出 ${candidates.length - result.failures.size} 張；${result.failures.size} 張失敗，請查看 glyph_mapping.csv 的錯誤並重新下載。`
      : `已匯出 ${candidates.length} 張 PNG 與對照表。`;
  } catch (e) {
    error.value =
      e instanceof Error ? e.message : "ZIP 產生失敗，請分批匯出或重新上傳。";
    notice.value = "";
  } finally {
    exporting.value = false;
  }
}
onMounted(() => {
  document.title = "Upload & Analyze · Developer Tools";
  document.documentElement.lang = "zh-Hant";
});
onUnmounted(() => {
  stop();
  clearLayers();
});
</script>
<template>
  <main class="upload-analyze">
    <header>
      <div>
        <p class="eyebrow">ADMIN TOOLS</p>
        <h1>Upload &amp; Analyze</h1>
        <p>從 Sketchbook 圖層，整理你的手寫中文字。</p>
      </div>
      <nav aria-label="開發者工具">
        <a :href="home">回到作品頁</a><a :href="`${home}glyphs`">字庫管理 ↗</a>
      </nav>
    </header>
    <PsdUploader
      :disabled="exporting || cloudUploading"
      :processing="processing"
      :layer-count="layers.length"
      @file="upload"
    />
    <p v-if="filename" class="file-info">
      {{ filename }} · {{ (fileSize / 1024 / 1024).toFixed(2) }} MB
      <span v-if="dimensions">· {{ dimensions }}</span> ·
      {{ processing ? "正在解析圖層…" : dimensions ? "解析完成" : "尚未完成" }}
    </p>
    <p class="muted">
      保留 PSD 原始畫布、透明背景與筆跡位置。可下載檔案，或確認後上傳 R2
      字庫。含遮色片、特效或特殊混合的圖層請先點陣化。
    </p>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <div
      v-if="dimensions && !processing"
      class="analysis-complete"
      role="status"
      aria-live="polite"
    >
      <span class="complete-icon" aria-hidden="true">✓</span>
      <div>
        <strong>PSD 分析完成</strong>
        <p>
          共 {{ stats.total }} 個圖層，{{ stats.ready }} 個可匯出<span
            v-if="stats.review"
            >，{{ stats.review }} 個待確認</span
          ><span v-if="stats.errors">，{{ stats.errors }} 個處理失敗</span
          >。請檢查下方預覽後下載。
        </p>
      </div>
    </div>
    <p v-if="notice" role="status">{{ notice }}</p>
    <section aria-label="Analysis Summary">
      <dl class="summary">
        <div v-for="(value, key) in stats" :key="key">
          <dt>
            {{
              {
                total: "Total Layers",
                ready: "Ready",
                review: "Needs Review",
                duplicates: "Duplicates",
                skipped: "Skipped",
                errors: "Error",
              }[key]
            }}
          </dt>
          <dd>{{ value }}</dd>
        </div>
      </dl>
    </section>
    <section class="export-actions" aria-label="Export Actions">
      <button
        :disabled="processing || exporting || cloudUploading || !layers.length"
        @click="selectAll(true)"
      >
        Select All</button
      ><button
        :disabled="processing || exporting || cloudUploading || !layers.length"
        @click="selectAll(false)"
      >
        Deselect All</button
      ><button
        :disabled="processing || exporting || cloudUploading || !selectedCount"
        @click="exportZip('selected')"
      >
        Export Selected ({{ selectedCount }})</button
      ><button
        :disabled="processing || exporting || cloudUploading || !stats.ready"
        @click="exportZip('all')"
      >
        {{ exporting ? "產生下載中…" : "Export All" }}
      </button>
    </section>
    <p v-if="layers.length" class="muted">
      勾選只影響 Export Selected。Export All
      包含有效隱藏圖層；待確認圖層請修正或勾選「排除」。重複字會保留為 _alt
      版本。
    </p>
    <CloudUploadPanel
      v-if="dimensions && !processing"
      :layers="analyzed"
      :get-png="getPng"
      :disabled="processing || exporting"
      @busy="cloudUploading = $event"
    />
    <section
      :aria-busy="processing"
      class="layer-grid"
      aria-label="Layer Preview"
    >
      <LayerPreviewCard
        v-for="layer in displayed"
        :key="layer.id"
        :layer="layer"
        :disabled="processing || exporting || cloudUploading"
        :downloading="downloading === layer.id"
        @character="update(layer.id, { character: $event })"
        @selected="update(layer.id, { selected: $event })"
        @excluded="update(layer.id, { excluded: $event, selected: false })"
        @download="single(layer)"
      />
    </section>
    <nav v-if="pages > 1" class="pagination" aria-label="圖層分頁">
      <button :disabled="page <= 1" @click="page--">上一頁</button
      ><span>{{ page }} / {{ pages }} · 每頁 24 個圖層</span
      ><button :disabled="page >= pages" @click="page++">下一頁</button>
    </nav>
    <p v-if="!layers.length && !processing" class="empty">
      上傳 PSD 後，圖層預覽會顯示在這裡。
    </p>
  </main>
</template>
<style>
.upload-analyze {
  max-width: 1240px;
  margin: 0 auto;
  padding: 48px 24px 72px;
  color: #293e35;
}
.upload-analyze header {
  display: flex;
  justify-content: space-between;
  gap: 24px;
  align-items: center;
  margin-bottom: 28px;
}
.upload-analyze h1 {
  font-size: clamp(28px, 4vw, 40px);
  margin: 8px 0;
}
.upload-analyze .eyebrow {
  font-size: 11px;
  letter-spacing: 2px;
}
.upload-analyze nav {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
}
.upload-analyze .muted {
  font-size: 12px;
  color: #687461;
  line-height: 1.7;
}
.upload-analyze .error {
  color: #9c342c;
  overflow-wrap: anywhere;
}
.upload-analyze button {
  padding: 10px 14px;
  border: 1px solid #bdc9b5;
  border-radius: 5px;
  color: inherit;
  background: #f5f7ef;
  cursor: pointer;
  min-height: 42px;
}
.upload-analyze button:disabled {
  opacity: 0.45;
  cursor: default;
}
.upload-analyze button:not(:disabled):hover {
  background: #e4eadb;
}
.upload-analyze .summary {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 12px;
  margin: 28px 0;
}
.upload-analyze .summary div {
  border: 1px solid #dfe2d8;
  border-radius: 6px;
  padding: 16px;
  background: #fff;
}
.upload-analyze dt {
  font-size: 12px;
}
.upload-analyze dd {
  font-size: 28px;
  margin: 8px 0 0;
}
.upload-analyze .export-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin: 20px 0;
}
.upload-analyze .layer-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 20px;
}
.upload-analyze .pagination {
  justify-content: center;
  align-items: center;
  margin-top: 28px;
}
.upload-analyze .empty {
  text-align: center;
  padding: 48px 0;
  color: #687461;
}
.upload-analyze .analysis-complete {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 18px 20px;
  margin: 20px 0;
  border: 1px solid #c6d8ba;
  border-radius: 8px;
  background: #eef5e8;
  color: #304c3d;
}
.upload-analyze .analysis-complete p {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.7;
}
.upload-analyze .complete-icon {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #304c3d;
  color: white;
}
.upload-analyze .file-info {
  overflow-wrap: anywhere;
}
@media (max-width: 680px) {
  .upload-analyze {
    padding: 24px 16px;
  }
  .upload-analyze header {
    align-items: flex-start;
    flex-direction: column;
  }
  .upload-analyze .summary {
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .upload-analyze .summary div {
    padding: 12px;
  }
}
</style>
