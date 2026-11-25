<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { GlyphIndexEntry } from "../../shared/cloudGlyph";
import { useCustomText } from "../composables/useCustomText";
import { missingGlyphs } from "../utils/glyph";
const props = defineProps<{
  active: boolean;
  checkedText: string;
  entries: readonly GlyphIndexEntry[];
  libraryReady: boolean;
}>();
const emit = defineEmits<{
  clear: [];
  apply: [value: { chinese: string; original: string; edited: boolean }];
}>();
const {
  source,
  draft,
  loading,
  error,
  detected,
  sourceCount,
  chineseCount,
  draftError,
  stale,
  canTranslate,
  canApply,
  translatedFrom,
  run,
  cancel,
} = useCustomText();
const missing = computed(() =>
  props.libraryReady && draft.value.trim() === props.checkedText.trim()
    ? missingGlyphs(draft.value, new Set(props.entries.map((e) => e.character)))
    : [],
);
watch(
  () => props.active,
  (value) => {
    if (!value) cancel();
  },
);
const machineText = ref("");
async function translateAndPreview() {
  if (!canTranslate.value) return;
  emit("clear");
  const result = await run();
  if (!result || !props.active || stale.value) return;
  machineText.value = result.translatedText;
  apply();
}
function apply() {
  if (canApply.value)
    emit("apply", {
      chinese: draft.value.trim(),
      original: translatedFrom.value ?? "",
      edited: draft.value !== machineText.value,
    });
}
</script>
<template>
  <div class="custom-text">
    <div>
      <label for="source-text">Your words, in any supported language</label>
      <textarea
        id="source-text"
        v-model="source"
        rows="3"
        placeholder="I love you"
        aria-describedby="source-help source-count"
        :aria-invalid="sourceCount > 100"
      />
      <p id="source-count" class="hint" :class="{ invalid: sourceCount > 100 }">
        {{ sourceCount }} / 100 characters · includes spaces
      </p>
      <p id="source-help" class="hint">
        Text is sent to Microsoft Azure for translation. Please avoid sensitive
        information. Individual Chinese character demand is counted to help
        expand the handwriting library.
      </p>
      <button
        class="translate-action"
        type="button"
        :disabled="!canTranslate"
        :aria-busy="loading"
        @click="translateAndPreview"
      >
        <span v-if="loading" class="mini-spinner" aria-hidden="true" />{{
          loading ? "Translating…" : "Translate & Preview"
        }}
      </button>
      <p v-if="loading" role="status">Preparing your Chinese translation…</p>
      <p v-if="detected" class="hint">
        Detected language: {{ detected.language
        }}<span v-if="detected.score < 0.5">
          · Low confidence; please check the result.</span
        >
      </p>
      <p v-if="error" class="invalid" role="alert">{{ error }}</p>
      <p v-if="stale" role="status" class="hint">
        Your source text changed. Translate again to update your preview.
      </p>
    </div>
    <div v-if="draft || translatedFrom !== null" class="chinese-editor">
      <p class="hint">Machine translation · Meaning may need review.</p>
      <p class="translated-result" lang="zh-Hant">{{ draft }}</p>
      <p v-if="draftError" class="invalid" role="status">
        {{ draftError }} Shorten your original phrase and translate again, or
        edit the Chinese below.
      </p>
      <div v-if="missing.length" class="missing-notice" role="status">
        Missing handwriting:
        <span lang="zh-Hant">{{ missing.join("、") }}</span>. You can review
        these on the canvas; downloading stays unavailable until all characters
        exist. Punctuation also needs a glyph.
      </div>
      <details>
        <summary>Edit Chinese (optional)</summary>
        <label for="chinese-text">Chinese text</label>
        <textarea
          id="chinese-text"
          v-model="draft"
          rows="3"
          lang="zh-Hant"
          placeholder="我愛你"
          aria-describedby="chinese-count chinese-help"
          :aria-invalid="!!draftError"
        />
        <p
          id="chinese-count"
          class="hint"
          :class="{ invalid: chineseCount > 20 }"
        >
          {{ chineseCount }} / 20 Chinese characters · punctuation and spaces
          excluded
        </p>
        <p id="chinese-help" class="hint">
          Optional: adjust the translation, then update your preview.
        </p>
        <p v-if="draft && draftError" class="invalid" role="status">
          {{ draftError }}
        </p>
        <p v-if="draft && !libraryReady" class="hint">
          Refresh the glyph library if character availability is unavailable.
        </p>

        <button
          class="apply-action"
          type="button"
          :disabled="!canApply"
          @click="apply"
        >
          Update preview
        </button>
      </details>
    </div>
  </div>
</template>
<style scoped>
.custom-text {
  margin-top: 20px;
  display: grid;
  gap: 18px;
  font-size: 13px;
  line-height: 1.6;
}
label {
  display: block;
  font-weight: 600;
  margin-bottom: 8px;
}
textarea {
  width: 100%;
  resize: vertical;
  min-height: 88px;
  max-height: 300px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #fffefa;
  color: var(--green);
  padding: 12px;
  font: inherit;
  line-height: 1.6;
}
textarea:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.translated-result {
  font-size: 20px;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
  padding: 10px 0;
  font-weight: 600;
}
.hint {
  font-size: 11px;
  color: var(--muted);
  margin: 8px 0;
}
.invalid {
  color: #a63832;
}
.translate-action,
.apply-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 5px;
  margin: 12px 0;
  background: var(--green);
  color: white;
}
button:disabled {
  opacity: 0.45;
}
.missing-notice {
  border: 1px solid #e2c7a9;
  background: #fbf3e9;
  padding: 12px;
  border-radius: 5px;
  font-size: 12px;
}
.mini-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid #ffffff55;
  border-top-color: white;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mini-spinner {
    animation: none;
  }
}
</style>
