<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { parseCloudGlyphKey } from "../../../shared/glyphFilename";
import type { AnalyzedLayer } from "../../types/glyphImport";
import type { CloudGlyph } from "../../../shared/cloudGlyph";
import type {
  GlyphBatchResponse,
  GlyphBatchResult,
} from "../../../shared/glyphBatch";
import {
  loadCloudManifest,
  invalidateCloudManifest,
} from "../../services/cloudGlyphLibrary";
import { adminJson, AdminApiError } from "../../services/adminSession";
import {
  cloudTargets,
  cloudUploadCandidates,
  suggestCloudNames,
  type CloudDraft,
} from "./cloudNaming";
const props = defineProps<{
  layers: readonly AnalyzedLayer[];
  disabled: boolean;
  getPng: (id: number) => Promise<Blob>;
}>();
const emit = defineEmits<{
  busy: [value: boolean];
}>();
const glyphs = ref<readonly CloudGlyph[]>([]),
  drafts = ref<Record<number, CloudDraft>>({}),
  results = ref<Record<number, GlyphBatchResult>>({});
const loading = ref(false),
  loaded = ref(false),
  uploading = ref(false),
  error = ref(""),
  message = ref(""),
  page = ref(1);
const completed = ref(0),
  total = ref(0),
  skipped = ref(0),
  indexPending = ref(false);
let disposed = false;
const controller = new AbortController();
const targets = computed(() =>
  cloudTargets(props.layers, glyphs.value, drafts.value),
);
const ready = computed(() => cloudUploadCandidates(props.layers));
const pages = computed(() => Math.max(1, Math.ceil(ready.value.length / 24)));
const displayed = computed(() =>
  ready.value.slice((page.value - 1) * 24, page.value * 24),
);
const success = computed(
  () =>
    Object.values(results.value).filter((r) => r.status === "success").length,
);
const failed = computed(
  () =>
    Object.values(results.value).filter((r) => r.status === "failed").length,
);
const locked = computed(
  () => props.disabled || uploading.value || loading.value,
);
const target = (id: number) => targets.value.find((t) => t.id === id)!;
watch(
  () => props.layers.map((l) => `${l.id}:${l.character}:${l.ready}`).join("|"),
  () => {
    const next: Record<number, CloudDraft> = {};
    for (const layer of props.layers) {
      const old = drafts.value[layer.id];
      // Invalidating character edits prevents accidental uploads under the old character.
      if (
        old &&
        parseCloudGlyphKey(old.filename)?.character === layer.character.trim()
      )
        next[layer.id] = old;
    }
    drafts.value = suggestCloudNames(props.layers, glyphs.value, next);
    results.value = {};
    page.value = Math.min(page.value, pages.value);
  },
);
async function refresh() {
  loading.value = true;
  emit("busy", true);
  error.value = "";
  try {
    invalidateCloudManifest();
    const manifest = await loadCloudManifest(true);
    if (disposed) return;
    const next = manifest.entries.flatMap((e) => [...e.variants]);
    for (const draft of Object.values(drafts.value)) {
      const before = glyphs.value.find((g) => g.filename === draft.filename);
      const after = next.find((g) => g.filename === draft.filename);
      if (before?.etag !== after?.etag) draft.overwrite = false;
    }
    glyphs.value = next;
    drafts.value = suggestCloudNames(props.layers, next, drafts.value);
    loaded.value = true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : "雲端字庫比對失敗，請重試。";
    loaded.value = false;
  } finally {
    loading.value = false;
    if (!disposed) emit("busy", uploading.value);
  }
}
function edit(id: number, filename: string) {
  drafts.value[id] = { filename, overwrite: false };
  delete results.value[id];
}
async function base64(blob: Blob) {
  if (blob.size > 2 * 1024 * 1024)
    throw new Error("PNG 超過 2 MB，請拆分原始 PSD；不會自動縮小圖片。");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 32768)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}
async function run(mode: "all" | "retry") {
  error.value = "";
  message.value = "";
  if (!loaded.value || locked.value) return;
  let candidates: AnalyzedLayer[];
  try {
    candidates =
      mode === "retry"
        ? ready.value.filter((l) => results.value[l.id]?.status === "failed")
        : ready.value;
    if (!candidates.length) throw new Error("沒有可上傳的圖層。");
    for (const layer of candidates) {
      const t = target(layer.id);
      if (t.error)
        throw new Error(`${t.filename || layer.character}：${t.error}`);
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : "請先確認圖層。";
    return;
  }
  // Freeze names and overwrite ETags for this run; never silently rename retries.
  const plan = candidates.map((l) => ({
    layer: l,
    target: { ...target(l.id) },
  }));
  if (mode !== "retry") results.value = {};
  completed.value = 0;
  total.value = plan.length;
  skipped.value =
    mode === "retry" ? skipped.value : props.layers.length - plan.length;
  uploading.value = true;
  emit("busy", true);
  let changed = false;
  try {
    for (const { layer, target: t } of plan) {
      if (disposed) break;
      try {
        const pngBase64 = await base64(await props.getPng(layer.id));
        if (disposed) break;
        const response = await adminJson<GlyphBatchResponse>(
          "api/glyphs/batch",
          {
            method: "POST",
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(30000),
            ]),
            body: JSON.stringify({
              items: [
                {
                  id: layer.id,
                  character: layer.character.trim(),
                  filename: t.filename,
                  key: t.key,
                  overwrite: t.overwrite,
                  expectedEtag: t.overwrite ? t.existing?.etag : undefined,
                  pngBase64,
                },
              ],
            }),
          },
        );
        const result = response.results?.find((r) => r.id === layer.id);
        if (!result || !["success", "failed"].includes(result.status))
          throw new Error("上傳回應不完整；請重新比對字庫，再重試失敗項目。");
        results.value[layer.id] = result;
        if (result.status === "success") changed = true;
        if (result.code === "GLYPH_CHANGED_INDEX_PENDING")
          indexPending.value = true;
      } catch (e) {
        if (disposed) break;
        results.value[layer.id] = {
          id: layer.id,
          filename: t.filename,
          status: "failed",
          message: e instanceof Error ? e.message : "上傳失敗，請重試。",
        };
        if (e instanceof AdminApiError && e.status === 401) break;
      }
      completed.value++;
    }
    message.value =
      "本次上傳處理完成。失敗或連線中斷的項目可重新比對後重試；相同內容不會重複新增 alt。";
  } finally {
    if (changed) invalidateCloudManifest(true);
    if (!disposed) {
      await refresh();
      uploading.value = false;
      emit("busy", false);
    }
  }
}
async function repair() {
  loading.value = true;
  error.value = "";
  try {
    await adminJson("api/admin/reindex", { method: "POST", body: "{}" });
    indexPending.value = false;
    invalidateCloudManifest(true);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "索引同步失敗。";
  } finally {
    loading.value = false;
  }
  await refresh();
}
onMounted(refresh);
onUnmounted(() => {
  disposed = true;
  controller.abort();
});
</script>
<template>
  <section
    class="cloud-upload"
    aria-label="上傳雲端字庫"
    :aria-busy="uploading || loading"
  >
    <h2>上傳雲端字庫</h2>
    <p class="muted">
      先比對
      R2，再確認檔名。只上傳未排除的有效圖層；未命名、空白或錯誤圖層直接略過，不會阻擋其他字。上傳保留原始畫布與透明背景。
    </p>
    <div class="export-actions">
      <button :disabled="locked" @click="refresh">
        {{ loading ? "比對中…" : "重新比對雲端" }}
      </button>
      <button
        :disabled="locked || !loaded || !ready.length"
        @click="run('all')"
      >
        上傳未排除圖層（{{ ready.length }}）
      </button>
      <button :disabled="locked || !loaded || !failed" @click="run('retry')">
        重試失敗項目（{{ failed }}）
      </button>
      <button v-if="indexPending" :disabled="locked" @click="repair">
        重試索引同步
      </button>
    </div>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="message" role="status">{{ message }}</p>
    <div v-if="total" role="status" aria-live="polite">
      <progress :value="completed" :max="total" /> 已處理 {{ completed }} /
      {{ total }} · 成功 {{ success }} · 失敗 {{ failed }}
    </div>
    <div class="cloud-rows">
      <article
        v-for="layer in displayed"
        :key="layer.id"
        class="cloud-row"
        :class="{ duplicate: target(layer.id).duplicate }"
      >
        <strong>#{{ layer.order }} · {{ layer.character }}</strong>
        <p v-if="target(layer.id).duplicate" class="error">
          重複字：雲端已有此字或同批有相同中文字，請確認版本與檔名。
        </p>
        <label
          >雲端 PNG 檔名<input
            :value="drafts[layer.id]?.filename"
            :disabled="locked || !loaded"
            @input="edit(layer.id, ($event.target as HTMLInputElement).value)"
        /></label>
        <p>{{ target(layer.id).existing ? "覆蓋既有檔案" : "新增檔案" }}</p>
        <label class="confirm" v-if="target(layer.id).existing"
          ><input
            type="checkbox"
            :checked="drafts[layer.id]?.overwrite"
            :disabled="locked || !loaded || !target(layer.id).existing?.etag"
            @change="
              drafts[layer.id]!.overwrite = (
                $event.target as HTMLInputElement
              ).checked
            "
          />確認覆蓋此雲端檔案</label
        >
        <p v-if="target(layer.id).error" class="error">
          {{ target(layer.id).error }}
        </p>
        <p
          v-if="results[layer.id]"
          :class="{ error: results[layer.id]!.status === 'failed' }"
        >
          {{
            results[layer.id]!.status === "success" ? "✓ 上傳成功" : "上傳失敗"
          }}
          · {{ results[layer.id]!.message }}
        </p>
      </article>
    </div>
    <nav v-if="pages > 1" class="pagination" aria-label="雲端檔名分頁">
      <button :disabled="locked || page <= 1" @click="page--">上一頁</button
      ><span>{{ page }} / {{ pages }}</span
      ><button :disabled="locked || page >= pages" @click="page++">
        下一頁
      </button>
    </nav>
  </section>
</template>
<style scoped>
.cloud-upload {
  border: 1px solid #cdd7c5;
  background: #f7f9f2;
  padding: 20px;
  border-radius: 8px;
  margin: 28px 0;
}
.cloud-rows {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 12px;
}
.cloud-row {
  background: white;
  border: 1px solid #dfe2d8;
  border-radius: 6px;
  padding: 14px;
  overflow-wrap: anywhere;
}
.cloud-row.duplicate {
  border-color: #b83b35;
  box-shadow: inset 0 0 0 1px #b83b35;
}
.cloud-row label {
  display: block;
  font-size: 13px;
  margin-top: 10px;
}
.cloud-row input:not([type="checkbox"]) {
  display: block;
  width: 100%;
  padding: 9px;
  margin-top: 6px;
  border: 1px solid #cdd3c7;
  border-radius: 4px;
}
.cloud-row p {
  font-size: 12px;
}
progress {
  max-width: 100%;
  accent-color: #304c3d;
}
label.confirm{
  display: flex;
  align-items: center;
}
</style>
