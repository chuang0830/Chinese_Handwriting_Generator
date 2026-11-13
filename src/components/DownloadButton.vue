<script setup lang="ts">
import { ref } from "vue";
import type { RenderResult } from "../types/handwriting";
import { downloadCanvas } from "../utils/download";
const props = defineProps<{
  result: RenderResult | null;
  phraseId: string;
  loading: boolean;
}>();
const saving = ref(false);
const error = ref("");
async function download() {
  if (!props.result || props.loading || saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    await downloadCanvas(props.result.canvas, props.phraseId);
  } catch (e) {
    error.value =
      e instanceof Error ? e.message : "Unable to download. Please try again.";
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div class="download-area">
    <button
      class="download"
      :disabled="!result || loading || saving"
      @click="download"
    >
      {{ saving ? "Saving your artwork…" : "Download artwork" }}
      <span aria-hidden="true">↓</span>
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else>
      {{
        result
          ? "Made for you. Ready to keep."
          : "Download becomes available when all characters are ready."
      }}
    </p>
  </div>
</template>
