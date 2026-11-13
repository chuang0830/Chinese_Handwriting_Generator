<script setup lang="ts">
import { ref } from "vue";
import type { GlyphEntry } from "../utils/glyphInventory";
import { getGlyphPath } from "../utils/glyph";
defineProps<{ entry: GlyphEntry }>();
const failed = ref(false);
</script>
<template>
  <article class="glyph-card">
    <div class="glyph-image">
      <span v-if="failed" role="status">圖片讀取失敗，請確認 PNG 檔案。</span>
      <img
        v-else
        :src="getGlyphPath(entry.character)"
        :alt="`手寫字：${entry.character}`"
        loading="lazy"
        @error="failed = true"
      />
    </div>
    <div class="glyph-meta">
      <strong lang="zh-Hant">{{ entry.character }}</strong><span
        >U+{{ entry.unicode }}</span
      >
    </div>
    <code>{{ entry.filename }}</code>
    <slot />
  </article>
</template>
<style scoped>
.glyph-card {
  padding: 16px;
  border: 1px solid var(--line);
  background: #fffefb;
  border-radius: 10px;
  display: grid;
  gap: 12px;
  min-width: 0;
}
.glyph-image {
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  background-color: white;
  background-image: conic-gradient(
    #e8e9e3 25%,
    transparent 0 50%,
    #e8e9e3 0 75%,
    transparent 0
  );
  background-size: 20px 20px;
  border-radius: 5px;
  padding: 12px;
  overflow: hidden;
}
.glyph-image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  min-height: 0;
}
.glyph-image span {
  font-size: 12px;
  line-height: 1.7;
  text-align: center;
}
.glyph-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.glyph-meta strong {
  font-size: 27px;
}
.glyph-meta span,
code {
  font-size: 12px;
  overflow-wrap: anywhere;
}
</style>
