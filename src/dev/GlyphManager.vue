<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { CloudGlyph, GlyphListResponse } from "../../shared/cloudGlyph";
import {
  glyphImageUrl,
  invalidateCloudManifest,
} from "../services/cloudGlyphLibrary";
import { adminFetch, adminJson, AdminApiError } from "../services/adminSession";
import { downloadBlob } from "../utils/download";
import GlyphDemandPanel from "./GlyphDemandPanel.vue";
import GlyphCard from "./GlyphCard.vue";
import GlyphActionDialog from "./GlyphActionDialog.vue";
const activeTab = ref<"library" | "demand">("library");
const demandVisited = ref(false);
function selectTab(tab: "library" | "demand") {
  if (busy.value || csvBusy.value) return;
  close();
  if (tab === "demand") demandVisited.value = true;
  activeTab.value = tab;
}
function tabKeydown(event: KeyboardEvent) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const tab =
    event.key === "Home"
      ? "library"
      : event.key === "End"
        ? "demand"
        : activeTab.value === "library"
          ? "demand"
          : "library";
  selectTab(tab);
  document.getElementById(`glyph-tab-${activeTab.value}`)?.focus();
}
const indexPending = ref(false);
const demandRevision = ref(0),
  csvBusy = ref(false),
  csvError = ref("");
const homeUrl = import.meta.env.BASE_URL;
const query = ref(""),
  page = ref(1),
  pageSize = ref<30 | 40 | 50>(30),
  items = ref<CloudGlyph[]>([]),
  total = ref(0),
  totalPages = ref(0),
  totalGlyphs = ref(0);
const notice = ref(""),
  error = ref(""),
  loading = ref(false),
  busy = ref(false),
  manualFilename = ref("");
const mode = ref<"preview" | "upload" | "delete" | null>(null),
  selected = ref<CloudGlyph | null>(null),
  actionError = ref("");
const entries = computed(() =>
  items.value.map((g) => ({ ...g, url: glyphImageUrl(g) })),
);
const lastPage = computed(() => Math.max(1, totalPages.value));
let timer: ReturnType<typeof setTimeout> | undefined,
  controller: AbortController | undefined,
  revision = 0,
  disposed = false;
async function loadList() {
  if (activeTab.value !== "library") return;
  const current = ++revision;
  controller?.abort();
  controller = new AbortController();
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams({
      q: query.value,
      page: String(page.value),
      pageSize: String(pageSize.value),
    });
    const result = await adminJson<GlyphListResponse>(`api/glyphs?${params}`, {
      signal: controller.signal,
    });
    if (disposed || current !== revision) return;
    items.value = [...result.items];
    total.value = result.total;
    totalPages.value = result.totalPages;
    totalGlyphs.value = result.totalGlyphs;
    if (page.value > Math.max(1, result.totalPages))
      page.value = Math.max(1, result.totalPages);
  } catch (e) {
    if (
      disposed ||
      current !== revision ||
      (e instanceof Error && e.name === "AbortError")
    )
      return;
    items.value = [];
    error.value = e instanceof Error ? e.message : "字庫讀取失敗，請重試。";
  } finally {
    if (current === revision && !disposed) loading.value = false;
  }
}
async function refresh() {
  invalidateCloudManifest();
  if (activeTab.value === "library") await loadList();
  else demandRevision.value++;
}
watch(activeTab, (tab) => {
  revision++;
  controller?.abort();
  clearTimeout(timer);
  loading.value = false;
  if (tab === "library") void loadList();
});
// Restore the preference before installing the watcher so mounting makes one request.
try {
  const saved = Number(localStorage.getItem("glyph-manager-page-size"));
  if (saved === 30 || saved === 40 || saved === 50) pageSize.value = saved;
} catch {
  /* Preference storage is optional. */
}
watch([query, pageSize, page], ([q, size], [oldQ, oldSize]) => {
  clearTimeout(timer);
  if (size !== oldSize)
    try {
      localStorage.setItem("glyph-manager-page-size", String(size));
    } catch {
      /* Preference storage is optional. */
    }
  if (q !== oldQ || size !== oldSize) {
    if (page.value !== 1) {
      page.value = 1;
      return;
    }
  }
  timer = setTimeout(() => void loadList(), q !== oldQ ? 250 : 0);
});
onMounted(() => {
  document.title = "Glyph Manager · 手寫字庫管理";
  void refresh();
});
onUnmounted(() => {
  disposed = true;
  revision++;
  clearTimeout(timer);
  controller?.abort();
});
async function exportCsv() {
  csvBusy.value = true;
  csvError.value = "";
  const missing = activeTab.value === "demand";
  try {
    const response = await adminFetch(
      `api/glyphs?view=csv${missing ? "&scope=missing" : ""}`,
    );
    downloadBlob(
      await response.blob(),
      missing ? "missing-glyphs.csv" : "glyph-library.csv",
    );
    notice.value = missing
      ? "已匯出全部待補字需求，不受搜尋及分頁影響。"
      : "已匯出全部現有字圖（含 alt 版本），不受搜尋及分頁影響。";
  } catch (e) {
    csvError.value = e instanceof Error ? e.message : "CSV 匯出失敗。";
  } finally {
    csvBusy.value = false;
  }
}
async function copyFilename(filename: string) {
  manualFilename.value = "";
  const value = filename.replace(/\.png$/, "");
  try {
    await navigator.clipboard.writeText(value);
    notice.value = `已複製 ${value}（不含 .png）`;
  } catch {
    manualFilename.value = value;
    notice.value = "請手動複製下方檔名。";
  }
}
async function repairIndex() {
  busy.value = true;
  error.value = "";
  try {
    await adminJson("api/admin/reindex", { method: "POST", body: "{}" });
    indexPending.value = false;
    await refresh();
    notice.value = "索引已重新同步。";
  } catch (e) {
    error.value = e instanceof Error ? e.message : "索引同步失敗。";
  } finally {
    busy.value = false;
  }
}
function actionFailure(e: unknown, fallback: string) {
  if (e instanceof AdminApiError && e.code === "GLYPH_CHANGED_INDEX_PENDING") {
    indexPending.value = true;
    mode.value = null;
    error.value = e.message;
  } else actionError.value = e instanceof Error ? e.message : fallback;
}
function open(
  action: "preview" | "upload" | "delete",
  glyph: CloudGlyph | null = null,
) {
  selected.value = glyph;
  mode.value = action;
  actionError.value = "";
}
function close() {
  if (!busy.value) {
    mode.value = null;
    selected.value = null;
    actionError.value = "";
  }
}
async function download(glyph: CloudGlyph) {
  busy.value = true;
  actionError.value = "";
  try {
    const response = await adminFetch(
      `api/admin/download?key=${encodeURIComponent(glyph.key)}`,
    );
    downloadBlob(await response.blob(), glyph.filename);
    notice.value = `已下載 ${glyph.filename}`;
  } catch (e) {
    actionError.value = e instanceof Error ? e.message : "下載失敗，請重試。";
  } finally {
    busy.value = false;
  }
}
async function encoded(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]!);
    reader.onerror = () => reject(new Error("無法讀取檔案，請重新選擇。"));
    reader.readAsDataURL(file);
  });
}
async function save(file: File, filename: string, glyph: CloudGlyph | null) {
  busy.value = true;
  actionError.value = "";
  try {
    await adminJson("api/glyphs", {
      method: "POST",
      body: JSON.stringify({
        filename,
        key: glyph?.key ?? filename,
        pngBase64: await encoded(file),
        overwrite: !!glyph,
        expectedEtag: glyph?.etag,
      }),
    });
    notice.value = `已${glyph ? "替換" : "新增"} ${filename}`;
    mode.value = null;
    invalidateCloudManifest(true);
    await refresh();
  } catch (e) {
    actionFailure(e, "上傳失敗，請重試。");
  } finally {
    busy.value = false;
  }
}
async function remove(glyph: CloudGlyph) {
  busy.value = true;
  actionError.value = "";
  try {
    await adminJson(`api/glyphs/${encodeURIComponent(glyph.filename)}`, {
      method: "DELETE",
      body: JSON.stringify({ key: glyph.key, expectedEtag: glyph.etag }),
    });
    notice.value = `已刪除 ${glyph.filename}`;
    mode.value = null;
    invalidateCloudManifest(true);
    await refresh();
  } catch (e) {
    actionFailure(e, "刪除失敗，請重試。");
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <main class="glyph-manager">
    <header class="manager-heading">
      <div>
        <p class="manager-eyebrow">ADMIN TOOLS</p>
        <h1>手寫字庫管理</h1>
        <p>管理 R2 原創字圖與製作進度。</p>
      </div>
      <div class="manager-actions">
        <a :href="`${homeUrl}upload-analyze`">PSD 分析 ↗</a>
        <!-- <button :disabled="loading || busy" @click="refresh">重新整理</button> -->
      </div>
    </header>
    <div class="manager-tabs">
      <div
        class="manager-tab-buttons"
        role="tablist"
        aria-label="字庫管理功能"
        @keydown="tabKeydown"
      >
        <button
          id="glyph-tab-library"
          role="tab"
          :aria-selected="activeTab === 'library'"
          aria-controls="glyph-panel-library"
          :tabindex="activeTab === 'library' ? 0 : -1"
          :disabled="busy || csvBusy"
          @click="selectTab('library')"
        >
          現有字
        </button>
        <button
          id="glyph-tab-demand"
          role="tab"
          :aria-selected="activeTab === 'demand'"
          aria-controls="glyph-panel-demand"
          :tabindex="activeTab === 'demand' ? 0 : -1"
          :disabled="busy || csvBusy"
          @click="selectTab('demand')"
        >
          使用者字圖需求
        </button>
      </div>
      <div class="manager-tab-actions">
        <button
          v-if="activeTab === 'library'"
          :disabled="busy"
          @click="open('upload')"
        >
          新增 PNG
        </button>
        <button
          class="csv-export"
          :disabled="csvBusy || busy"
          :aria-busy="csvBusy"
          @click="exportCsv"
        >
          {{
            csvBusy
              ? "正在匯出…"
              : activeTab === "library"
                ? "下載全部字庫 CSV"
                : "下載缺字字庫 CSV"
          }}
        </button>
      </div>
    </div>
    <p v-if="csvError" class="manager-error" role="alert">{{ csvError }}</p>
    <p class="manager-notice" role="status" aria-live="polite">
      {{ loading ? "正在載入字庫…" : notice }}
    </p>
    <div v-if="manualFilename" class="manual-copy">
      <label for="manual-filename">手動複製檔名（不含 .png）</label
      ><input
        id="manual-filename"
        :value="manualFilename"
        readonly
        @focus="($event.target as HTMLInputElement).select()"
      />
    </div>
    <div
      v-show="activeTab === 'library'"
      id="glyph-panel-library"
      role="tabpanel"
      aria-labelledby="glyph-tab-library"
    >
      <p class="manager-help">
        搜尋涵蓋全部 R2 字庫，依 Unicode
        升冪排列。只載入當頁圖片；新增、替換與刪除後會更新清單。每個 alt
        版本都各自保留。
      </p>
      <label class="search-label" for="glyph-search"
        >搜尋中文字、Unicode 或檔名</label
      ><input
        id="glyph-search"
        v-model="query"
        class="manager-search"
        type="search"
        placeholder="例如：愛、611B、U+611B、611B_alt.png"
        :disabled="busy"
      />
      <div class="pagination">
        <label
          >每頁
          <select v-model.number="pageSize" :disabled="busy">
            <option :value="30">30</option>
            <option :value="40">40</option>
            <option :value="50">50</option>
          </select>
          張</label
        ><span
          >共 {{ total }} 筆 · 第 {{ totalPages ? page : 0 }} /
          {{ totalPages }} 頁</span
        ><button :disabled="page === 1 || loading || busy" @click="page = 1">
          首頁</button
        ><button :disabled="page === 1 || loading || busy" @click="page--">
          上一頁</button
        ><button
          :disabled="page >= lastPage || loading || busy"
          @click="page++"
        >
          下一頁</button
        ><button
          :disabled="page >= lastPage || loading || busy"
          @click="page = lastPage"
        >
          末頁
        </button>
      </div>
      <button v-if="indexPending" :disabled="busy" @click="repairIndex">
        重試索引同步（不重複修改字圖）
      </button>
      <p v-if="error" class="manager-error" role="alert">
        {{ error }}
        <button :disabled="loading || busy" @click="refresh">重試</button>
      </p>
      <section aria-labelledby="library-heading" :aria-busy="loading">
        <h2 id="library-heading">已有字圖</h2>
        <div v-if="entries.length" class="glyph-grid">
          <GlyphCard
            v-for="entry in entries"
            :key="entry.key + (entry.etag ?? '')"
            :entry="entry"
            ><div class="card-actions">
              <button :disabled="busy" @click="open('preview', entry)">
                預覽／下載</button
              ><button :disabled="busy" @click="open('upload', entry)">
                替換</button
              ><button :disabled="busy" @click="open('delete', entry)">
                刪除</button
              ><button :disabled="busy" @click="copyFilename(entry.filename)">
                複製檔名
              </button>
            </div></GlyphCard
          >
        </div>
        <p v-else-if="!loading && !error" class="manager-empty">
          {{
            totalGlyphs
              ? "找不到符合的字圖。"
              : "R2 字庫目前沒有字圖，可點「新增 PNG」。"
          }}
        </p>
      </section>
    </div>
    <div
      v-show="activeTab === 'demand'"
      id="glyph-panel-demand"
      role="tabpanel"
      aria-labelledby="glyph-tab-demand"
    >
      <GlyphDemandPanel
        v-if="demandVisited"
        :active="activeTab === 'demand'"
        :revision="demandRevision"
        @copy="copyFilename"
      />
    </div>
    <GlyphActionDialog
      :mode="mode"
      :glyph="selected"
      :busy="busy"
      :error="actionError"
      @close="close"
      @save="save"
      @remove="remove"
      @download="download"
    />
  </main>
</template>
<style scoped>
.glyph-manager {
  max-width: 1240px;
  padding: 42px 24px;
}
.manager-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 24px;
  margin-bottom: 30px;
}
.manager-eyebrow {
  color: var(--accent);
  font-size: 11px;
  letter-spacing: 2px;
  margin-bottom: 12px;
}
h1 {
  font-size: 34px;
  letter-spacing: 0;
  margin-bottom: 14px;
  font-family: inherit;
}
.manager-heading p,
.manager-help {
  font-size: 13px;
  line-height: 1.8;
}
.manager-actions {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-shrink: 0;
  font-size: 13px;
}
.manager-actions a {
  text-decoration: underline;
}
button {
  padding: 10px 16px;
  border: 1px solid #b8c4ad;
  border-radius: 5px;
  background: #edf0e6;
  min-height: 44px;
}
button:hover {
  background: #dce4d3;
}
button:disabled {
  opacity: 0.6;
}
.manager-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 12px;
}
.manager-tab-buttons {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.manager-tab-actions {
  margin-left: auto;
}
.manager-tab-actions button {
  background: #edf0e6;
  border-color: #b8c4ad;
  margin-left: 8px;
}
.manager-tab-buttons button {
  background: transparent;
  border-color: transparent;
}
.manager-tab-buttons button[aria-selected="true"] {
  background: var(--green);
  color: white;
  border-color: var(--green);
}
.manager-tab-buttons button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.manager-help {
  margin-bottom: 24px;
}
.manager-warnings {
  padding: 20px;
  border: 1px solid #b78e67;
  background: #fff8eb;
  border-radius: 6px;
  margin-bottom: 24px;
  overflow-wrap: anywhere;
}
.manager-warnings ul {
  padding-left: 20px;
  margin-bottom: 0;
  font-size: 13px;
  line-height: 1.8;
}
.search-label {
  display: block;
  font-size: 14px;
  margin-bottom: 10px;
}
.manager-search,
.manual-copy input {
  width: 100%;
  padding: 13px 16px;
  border: 1px solid #a7b39b;
  background: #fffefb;
  color: var(--green);
  border-radius: 6px;
}
.manager-notice {
  min-height: 36px;
  padding: 10px 0;
  font-size: 13px;
}
.manual-copy {
  margin-bottom: 20px;
}
.manual-copy label {
  display: block;
  margin-bottom: 8px;
}
h2 {
  font-size: 18px;
  margin-bottom: 18px;
}
h2 span {
  font-weight: 400;
  font-size: 14px;
}
.glyph-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 16px;
}
.manager-empty {
  padding: 30px 0;
  font-size: 14px;
}
@media (max-width: 680px) {
  .manager-heading {
    align-items: flex-start;
    flex-direction: column;
  }
  .manager-search {
    font-size: 16px;
  }
}
</style>
<style scoped>
.pagination {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 20px 0;
  font-size: 13px;
}
.pagination select {
  padding: 8px;
  min-height: 44px;
  border: 1px solid #b8c4ad;
  border-radius: 5px;
  background: white;
  font: inherit;
}
.card-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.card-actions button {
  padding: 8px;
  font-size: 12px;
}
.manager-error {
  color: #9a332b;
  line-height: 1.8;
}
.manager-heading {
  align-items: flex-start;
}
.manager-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 1;
}
@media (max-width: 680px) {
  .manager-actions {
    justify-content: flex-start;
  }
}
</style>
