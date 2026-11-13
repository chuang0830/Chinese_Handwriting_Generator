<script setup lang="ts">
import type { Phrase } from "../types/phrase";
defineProps<{
  phrases: Phrase[];
  modelValue: string;
}>();
defineEmits<{
  "update:modelValue": [value: string];
}>();
</script>
<template>
  <div class="phrases" role="group" aria-label="Choose your phrase">
    <button
      v-for="phrase in phrases"
      :key="phrase.id"
      :aria-pressed="modelValue === phrase.id"
      @click="$emit('update:modelValue', phrase.id)"
    >
      <span>{{ phrase.english }}</span><span lang="zh-Hant">{{
        phrase.chinese
      }}</span
      ><span class="choice-dot" aria-hidden="true"></span>
    </button>
  </div>
</template>
