<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import type { CloudGlyph } from "../../shared/cloudGlyph";
import { glyphImageUrl } from "../services/cloudGlyphLibrary";
import { parseCloudGlyphKey } from "../../shared/glyphFilename";
const props = defineProps<{
  mode: "preview" | "upload" | "delete" | null;
  glyph: CloudGlyph | null;
  busy: boolean;
  error: string;
}>();
const emit = defineEmits<{
  close: [];
  save: [file: File, filename: string, glyph: CloudGlyph | null];
  remove: [glyph: CloudGlyph];
  download: [glyph: CloudGlyph];
}>();
const dialog = ref<HTMLDialogElement>(),
  file = ref<File | null>(null),
  filename = ref(""),
  confirmed = ref(false),
  preview = ref(""),
  fileError = ref("");
function release() {
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = "";
}
watch(
  () => [props.mode, props.glyph] as const,
  async () => {
    release();
    file.value = null;
    filename.value = props.glyph?.filename ?? "";
    confirmed.value = false;
    fileError.value = "";
    await nextTick();
    if (props.mode && !dialog.value?.open) dialog.value?.showModal();
    else if (!props.mode) dialog.value?.close();
  },
);
function picked(event: Event) {
  const value = (event.target as HTMLInputElement).files?.[0];
  release();
  fileError.value = "";
  file.value = null;
  if (!value) return;
  if (!/\.png$/i.test(value.name) || value.size > 2 * 1024 * 1024) {
    fileError.value = "請選擇 2 MB 以下的 PNG。";
    return;
  }
  file.value = value;
  preview.value = URL.createObjectURL(value);
  if (!props.glyph && parseCloudGlyphKey(value.name))
    filename.value = value.name;
}
const valid = computed(
  () =>
    !!file.value &&
    !!parseCloudGlyphKey(filename.value) &&
    !filename.value.includes("/") &&
    (!props.glyph || confirmed.value),
);
onUnmounted(release);
</script>
<template>
  <dialog
    ref="dialog"
    class="glyph-dialog"
    aria-labelledby="dialog-title"
    @cancel.prevent="!busy && emit('close')"
  >
    <header>
      <h2 id="dialog-title">
        {{
          mode === "preview"
            ? "字圖預覽"
            : mode === "delete"
              ? "確認刪除"
              : glyph
                ? "替換字圖"
                : "新增 PNG 字圖"
        }}
      </h2>
      <button :disabled="busy" aria-label="關閉視窗" @click="emit('close')">
        ✕
      </button>
    </header>
    <template v-if="mode === 'upload'">
      <label
        >Unicode 檔名<input
          v-model="filename"
          :readonly="!!glyph"
          :disabled="busy"
          placeholder="例如 611B.png 或 611B_alt.png"
      /></label>
      <label
        >PNG 檔案（最大 2 MB）<input
          type="file"
          accept=".png,image/png"
          :disabled="busy"
          @change="picked"
      /></label>
      <img
        v-if="preview"
        class="dialog-preview"
        :src="preview"
        alt="待上傳 PNG 預覽"
      />
      <p>保留原始尺寸與透明背景，不會裁切或縮放。</p>
      <label v-if="glyph" class="confirm"
        ><input
          v-model="confirmed"
          type="checkbox"
          :disabled="busy"
        />我確認覆蓋 {{ glyph.filename }} 的現有圖片</label
      >
      <button
        class="primary"
        :disabled="busy || !valid || (!!glyph && !glyph.etag)"
        @click="file && emit('save', file, filename, glyph)"
      >
        {{ busy ? "上傳中…" : glyph ? "確認覆蓋" : "新增字圖" }}
      </button>
    </template>
    <template v-else-if="glyph">
      <img
        class="dialog-preview"
        :src="glyphImageUrl(glyph)"
        :alt="`手寫字：${glyph.character}`"
      />
      <p>{{ glyph.character }} · {{ glyph.filename }}</p>
      <template v-if="mode === 'delete'"
        ><p>此操作會刪除 R2 字圖，使用這個字的作品可能因此缺字。</p>
        <label class="confirm"
          ><input
            v-model="confirmed"
            type="checkbox"
            :disabled="busy"
          />我確認刪除 {{ glyph.filename }}</label
        ><button
          class="danger"
          :disabled="busy || !confirmed || !glyph.etag"
          @click="emit('remove', glyph)"
        >
          {{ busy ? "刪除中…" : "確認刪除" }}
        </button></template
      >
      <button v-else :disabled="busy" @click="emit('download', glyph)">
        {{ busy ? "下載中…" : "下載 PNG" }}
      </button>
    </template>
    <p v-if="error || fileError" class="error" role="alert">
      {{ error || fileError }}
    </p>
  </dialog>
</template>
<style scoped>
.glyph-dialog {
  width: min(520px, calc(100vw - 32px));
  max-height: 90vh;
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: 10px;
  color: var(--green);
  background: #fffefb;
}
.glyph-dialog::backdrop {
  background: #17251dcc;
}
.glyph-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.glyph-dialog h2 {
  margin: 0;
  font-size: 22px;
}
.glyph-dialog label {
  display: grid;
  gap: 8px;
  margin: 16px 0;
  font-size: 13px;
}
.glyph-dialog input:not([type="checkbox"]) {
  width: 100%;
  min-height: 44px;
  padding: 10px;
  border: 1px solid #bac5b0;
  border-radius: 5px;
  background: white;
  font: inherit;
}
.glyph-dialog input::file-selector-button {
  background: #304c3d;
  color: white;
  padding: 8px 12px;
  border: 0;
  border-radius: 4px;
  margin-right: 10px;
}
.glyph-dialog .confirm {
  display: flex;
  align-items: center;
  gap: 10px;
}
.dialog-preview {
  display: block;
  width: 100%;
  height: 280px;
  object-fit: contain;
  background: repeating-conic-gradient(#eef0e8 0% 25%, #fafbf7 0% 50%) 0/20px
    20px;
}
.glyph-dialog p {
  font-size: 13px;
  line-height: 1.7;
}
.glyph-dialog button {
  min-height: 44px;
  padding: 10px 16px;
  border: 1px solid #b8c4ad;
  border-radius: 5px;
  background: #edf0e6;
  cursor: pointer;
}
.glyph-dialog .primary {
  background: #304c3d;
  color: white;
}
.glyph-dialog .danger {
  background: #9a332b;
  color: white;
}
.glyph-dialog button:disabled {
  opacity: 0.5;
  cursor: default;
}
.error {
  color: #9a332b;
  overflow-wrap: anywhere;
}
</style>
