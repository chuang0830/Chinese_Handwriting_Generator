<script setup lang="ts">
import { computed } from "vue";
import type { GlyphIndexEntry } from "../../shared/cloudGlyph";
const props = defineProps<{
  entries: readonly GlyphIndexEntry[];
  text: string;
  modelValue: Record<string, string>;
}>();
const emit = defineEmits<{
  "update:modelValue": [value: Record<string, string>];
}>();
const available = computed(() =>
  props.entries.filter(
    (entry) =>
      props.text.includes(entry.character) && entry.variants.length > 1,
  ),
);
function selectedKey(entry: GlyphIndexEntry) {
  const key = props.modelValue[entry.character];
  return entry.variants.some((variant) => variant.key === key)
    ? key
    : entry.defaultKey;
}
</script>
<template>
  <section
    v-if="available.length"
    class="glyph-variants"
    aria-label="Handwriting variants"
  >
    <h2>Handwriting variants</h2>
    <label v-for="entry in available" :key="entry.character"
      ><span lang="zh-Hant">{{ entry.character }}</span
      ><select
        :value="selectedKey(entry)"
        @change="
          emit('update:modelValue', {
            ...modelValue,
            [entry.character]: ($event.target as HTMLSelectElement).value,
          })
        "
      >
        <option
          v-for="variant in entry.variants"
          :key="variant.key"
          :value="variant.key"
        >
          {{ variant.filename }}
        </option>
      </select></label
    >
  </section>
</template>
<style scoped>
.glyph-variants {
  border-top: 1px solid var(--line);
  padding-top: 24px;
  margin-top: 24px;
}
.glyph-variants h2 {
  font-size: 16px;
  margin-bottom: 16px;
}
.glyph-variants label {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 12px 0;
}
.glyph-variants label span {
  font-size: 24px;
}
.glyph-variants select {
  max-width: 100%;
  flex: 1;
  min-height: 44px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 5px;
  background: #fffefb;
}
</style>
