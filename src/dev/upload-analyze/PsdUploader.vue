<script setup lang="ts">
import { ref } from "vue";
defineProps<{ disabled: boolean; processing: boolean; layerCount: number }>();
const fileInput = ref<HTMLInputElement>();
const emit = defineEmits<{ file: [file: File] }>();
const dragging = ref(false);
function picked(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit("file", file);
  input.value = "";
}
function dropped(event: DragEvent) {
  dragging.value = false;
  const file = event.dataTransfer?.files[0];
  if (file) emit("file", file);
}
</script>
<template>
  <section
    class="upload-drop"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="!disabled && dropped($event)"
  >
    <h2>Upload PSD</h2>
    <p>拖曳 Sketchbook PSD 至此，或選擇檔案</p>
    <input
      ref="fileInput"
      class="file-input"
      type="file"
      accept=".psd"
      :disabled="disabled"
      aria-label="選擇 PSD 檔案"
      @change="picked"
    />
    <button
      class="browse-button"
      type="button"
      :disabled="disabled"
      @click="fileInput?.click()"
    >
      <svg
        width="19"
        height="19"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        aria-hidden="true"
      >
        <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3Z" />
        <path d="M3 11h18" />
      </svg>
      {{ processing ? "選擇其他 PSD" : "選擇 PSD 檔案" }}
    </button>
    <div
      v-if="processing"
      class="analysis-loading"
      role="status"
      aria-live="polite"
    >
      <span class="loading-spinner" aria-hidden="true"></span>
      <div>
        <strong>正在分析 PSD…</strong>
        <p>已讀取 {{ layerCount }} 個圖層，請稍候。</p>
      </div>
    </div>
    <p class="muted">
      僅支援 8-bit RGB PSD · 最大 64 MB · 所有處理均在瀏覽器本機完成
    </p>
  </section>
</template>
<style scoped>
.upload-drop {
  border: 1px dashed #a4af9a;
  border-radius: 8px;
  padding: 30px;
  text-align: center;
  background: #fafbf7;
}
.dragging {
  background: #e8ede1;
}
.file-input {
  display: none;
}
.upload-drop .browse-button {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 22px;
  margin: 12px 0;
  border: 1px solid #304c3d;
  border-radius: 8px;
  background: #304c3d;
  color: #fff;
  font: inherit;
  font-weight: 600;
  box-shadow: 0 3px 8px #304c3d18;
  transition:
    background 0.18s,
    box-shadow 0.18s;
}
.upload-drop .browse-button:not(:disabled):hover {
  background: #243c30;
  box-shadow: 0 4px 12px #304c3d30;
}
.browse-button:focus-visible {
  outline: 3px solid #9eb68b;
  outline-offset: 4px;
}
.analysis-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin: 22px auto 0;
  color: #304c3d;
}
.analysis-loading p {
  margin: 5px 0 0;
  font-size: 13px;
  color: #687461;
}
.loading-spinner {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border: 3px solid #dde5d5;
  border-top-color: #304c3d;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .loading-spinner {
    animation: none;
    border-style: dotted;
  }
  .browse-button {
    transition: none;
  }
}
h2 {
  margin-top: 0;
}
</style>
