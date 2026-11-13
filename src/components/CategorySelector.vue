<script setup lang="ts">
import { categories } from "../data/categories";
import type { PhraseCategory } from "../types/phrase";
defineProps<{
  modelValue: PhraseCategory;
}>();
defineEmits<{
  "update:modelValue": [value: PhraseCategory];
}>();
</script>
<template>
  <div class="categories" role="group" aria-label="Phrase category">
    <button
      v-for="category in categories"
      :key="category.id"
      :aria-pressed="modelValue === category.id"
      @click="$emit('update:modelValue', category.id)"
    >
      <span lang="zh-Hant" aria-hidden="true">{{ category.mark }}</span>{{
        category.label
      }}
    </button>
  </div>
</template>
