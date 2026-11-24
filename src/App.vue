<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref } from "vue";
import GlyphVariantSelector from "./components/GlyphVariantSelector.vue";
import CategorySelector from "./components/CategorySelector.vue";
import PhraseSelector from "./components/PhraseSelector.vue";
import StyleControls from "./components/StyleControls.vue";
import HandwritingPreview from "./components/HandwritingPreview.vue";
import DownloadButton from "./components/DownloadButton.vue";
import { phrases, filterPhrases } from "./data/phrases";
import type { PhraseCategory } from "./types/phrase";
import { defaultSettings } from "./types/handwriting";
import { useHandwritingRenderer } from "./composables/useHandwritingRenderer";
const DeveloperEntry = import.meta.env.DEV
  ? defineAsyncComponent(() => import("./dev/GlyphManagerLink.vue"))
  : null;
const category = ref<PhraseCategory>("love");
const phraseId = ref("love-001");
const options = computed(() => filterPhrases(category.value));
const selected = computed(
  () => phrases.find((p) => p.id === phraseId.value) ?? phrases[0]!,
);
const text = computed(() => selected.value.chinese);
const settings = reactive({ ...defaultSettings });
const { result, loading, error, missing, retry, entries, selections } =
  useHandwritingRenderer(text, settings);
function selectCategory(value: PhraseCategory) {
  category.value = value;
  phraseId.value = filterPhrases(value)[0]!.id;
}
</script>
<template>
  <header class="site-header">
    <a class="brand" href="./" aria-label="Ink and Meaning home"
      ><span class="brand-seal" lang="zh-Hant">墨</span>Ink
      <em>&</em> Meaning<span class="brand-period">.</span></a
    ><span class="header-note">A small collection of meaningful words</span
    ><span class="edition">THE HANDWRITING STUDIO</span>
    <component :is="DeveloperEntry" v-if="DeveloperEntry" />
  </header>
  <main>
    <div class="intro">
      <p class="eyebrow"><span></span> WORDS THAT FEEL LIKE YOU</p>
      <h1>A little meaning.<br />A little <em>handwritten.</em></h1>
      <p class="intro-copy">
        Turn meaningful words into beautiful Chinese handwriting.<br />Choose a
        phrase, find your style, and make something personal.
      </p>
    </div>
    <div class="studio">
      <aside class="editor" aria-label="Artwork editor">
        <section aria-labelledby="phrase-title">
          <div class="section-heading">
            <h2 id="phrase-title">
              <span class="step">01</span> Find your words
            </h2>
            <span class="count">20 curated phrases</span>
          </div>
          <CategorySelector
            :model-value="category"
            @update:model-value="selectCategory"
          /><PhraseSelector v-model="phraseId" :phrases="options" />
        </section>
        <StyleControls
          :settings="settings"
          @change="Object.assign(settings, $event)"
          @reset="Object.assign(settings, defaultSettings)"
        />
        <GlyphVariantSelector
          v-model="selections"
          :entries="entries"
          :text="text"
        />
        <button
          class="library-refresh"
          type="button"
          :disabled="loading"
          @click="retry"
        >
          Refresh glyph library
        </button>
      </aside>
      <div class="preview-column">
        <HandwritingPreview
          :result="result"
          :phrase="selected"
          :loading="loading"
          :error="error"
          :missing="missing"
          @retry="retry"
        /><DownloadButton
          :result="result"
          :phrase-id="selected.id"
          :loading="loading"
        />
        <p class="artist-note">
          <span aria-hidden="true">✳</span> Every character is written by hand.
          Every phrase carries a feeling.
        </p>
      </div>
    </div>
  </main>
  <footer>
    <span>Ink & Meaning · Written by hand, shared with heart.</span
    ><span>中文手寫 · Traditional Chinese</span>
  </footer>
</template>

<style scoped>
.library-refresh {
  margin-top: 16px;
  min-height: 44px;
  padding: 8px 0;
  background: transparent;
  border: 0;
  color: var(--green);
  text-decoration: underline;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.library-refresh:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
