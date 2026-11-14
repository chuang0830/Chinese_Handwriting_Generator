<script setup lang="ts">
const base = import.meta.env.BASE_URL;
const url = `${import.meta.env.BASE_URL}glyphs`;
</script>
<template>
  <nav class="developer-links" aria-label="Developer Tools">
    <a class="glyph-manager-link" :href="url" lang="zh-Hant">字庫管理 ↗</a
    ><a class="glyph-manager-link" :href="`${base}upload-analyze`"
      >Upload &amp; Analyze ↗</a
    >
  </nav>
</template>
<style scoped>
.developer-links {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.glyph-manager-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 5px;
  font-size: 12px;
  white-space: nowrap;
}
.glyph-manager-link:hover {
  background: #e8ede1;
}
@media (max-width: 680px) {
  :global(.site-header:has(.glyph-manager-link)) {
    flex-wrap: wrap;
    gap: 12px;
  }
  .glyph-manager-link {
    margin-left: auto;
  }
}
</style>
