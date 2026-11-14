<script setup lang="ts">
import type { AnalyzedLayer } from "../../types/glyphImport";
defineProps<{
  layer: AnalyzedLayer;
  disabled: boolean;
  downloading: boolean;
}>();
const emit = defineEmits<{
  character: [value: string];
  selected: [value: boolean];
  excluded: [value: boolean];
  download: [];
}>();
</script>
<template>
  <article class="layer-card">
    <div class="layer-preview">
      <img
        v-if="layer.preview"
        :src="layer.preview"
        alt="圖層透明 PNG 預覽"
        loading="lazy"
      /><span v-else>{{ layer.skipped || layer.error || "無預覽" }}</span>
    </div>
    <div class="card-body">
      <p class="layer-original">
        #{{ layer.order }} · {{ layer.originalName || "（未命名）" }}
      </p>
      <p v-if="layer.groupPath" class="muted">{{ layer.groupPath }}</p>
      <label
        >確認中文字<input
          :value="layer.character"
          :disabled="disabled || !!layer.skipped"
          aria-label="確認中文字"
          @input="emit('character', ($event.target as HTMLInputElement).value)"
      /></label>
      <p class="filename">{{ layer.filename || "請確認名稱" }}</p>
      <p class="badges">
        <span>{{ layer.status }}</span><span v-if="layer.duplicate"
          >Duplicate</span
        ><span v-if="layer.hidden">隱藏</span>
      </p>
      <p class="muted">
        位置 {{ layer.left }}, {{ layer.top }} · {{ layer.width }} ×
        {{ layer.height }}
      </p>
      <p v-if="layer.error" class="error">{{ layer.error }}</p>
      <p v-if="layer.skipped" class="muted">{{ layer.skipped }}</p>
      <div class="checks">
        <label
          ><input
            type="checkbox"
            :checked="layer.selected"
            :disabled="
              disabled || layer.excluded || !!layer.skipped || !!layer.error
            "
            @change="
              emit('selected', ($event.target as HTMLInputElement).checked)
            "
          />選取</label
        ><label
          ><input
            type="checkbox"
            :checked="layer.excluded"
            :disabled="disabled || !!layer.skipped"
            @change="
              emit('excluded', ($event.target as HTMLInputElement).checked)
            "
          />排除</label
        >
      </div>
      <button :disabled="disabled || !layer.ready" @click="emit('download')">
        {{ downloading ? "下載中…" : "Download PNG" }}
      </button>
    </div>
  </article>
</template>
<style scoped>
.layer-card {
  border: 1px solid var(--line, #dfe2d8);
  border-radius: 8px;
  overflow: hidden;
  background: white;
}
.layer-preview {
  height: 210px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: repeating-conic-gradient(#eef0e8 0% 25%, #fafbf7 0% 50%) 0/20px
    20px;
  padding: 12px;
}
.layer-preview img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.layer-preview span {
  font-size: 12px;
  overflow-wrap: anywhere;
}
.card-body {
  padding: 16px;
}
.layer-original {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.filename {
  font-family: monospace;
  overflow-wrap: anywhere;
}
.card-body > label {
  display: grid;
  gap: 6px;
}
.card-body > label input {
  width: 100%;
  padding: 8px;
  border: 1px solid #cdd3c7;
  border-radius: 4px;
}
.badges {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.badges span {
  background: #eef1e8;
  border-radius: 4px;
  font-size: 12px;
  padding: 3px 6px;
}
.checks {
  display: flex;
  gap: 16px;
  margin-bottom: 12px;
}
.checks label {
  display: flex;
  align-items: center;
  gap: 6px;
}
button {
  width: 100%;
}
</style>
