<script setup lang="ts">
import { ref, watch } from "vue";
import { RENDER_SCALE, type RenderResult } from "../types/handwriting";
import type { Phrase } from "../types/phrase";
const props = defineProps<{
  result: RenderResult | null;
  phrase: Phrase;
  custom?: boolean;
  edited?: boolean;
  loading: boolean;
  error: string;
  missing: string[];
}>();
defineEmits<{
  retry: [];
}>();
const host = ref<HTMLDivElement | null>(null);
watch(
  () => [props.result, host.value],
  () => {
    host.value?.replaceChildren();
    if (props.result && host.value) {
      const canvas = props.result.canvas;
      canvas.setAttribute("role", "img");
      canvas.setAttribute(
        "aria-label",
        `Handwritten artwork: ${props.phrase.chinese}`,
      );
      host.value.append(canvas);
    }
  },
  { flush: "post" },
);
</script>
<template>
  <section class="preview-card" aria-labelledby="preview-title">
    <div class="preview-top">
      <h2 id="preview-title">Your canvas</h2>
      <span class="small-label">ORIGINAL HANDWRITING</span>
    </div>
    <div class="artboard" :aria-busy="loading">
      <div
        ref="host"
        class="canvas-host"
        :hidden="!result"
        role="region"
        aria-label="Artwork preview"
        :style="
          result
            ? {
                '--artwork-width': `${result.width / RENDER_SCALE}px`,
                '--artwork-height': `${result.height / RENDER_SCALE}px`,
              }
            : undefined
        "
      ></div>
      <div v-if="!phrase.chinese.trim()" class="empty-state" role="status">
        <h3>Your words, your canvas.</h3>
        <p>Translate a phrase to preview your Chinese handwriting.</p>
      </div>
      <div v-else-if="loading" class="empty-state" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <h3>Preparing your artwork</h3>
        <p>Gathering each handwritten character…</p>
      </div>
      <div v-else-if="missing.length" class="empty-state" role="status">
        <span class="empty-mark" aria-hidden="true">✧</span
        ><span class="small-label">A LITTLE PATIENCE, A PERSONAL TOUCH</span>
        <h3>Real ink is on its way.</h3>
        <p>
          This phrase is waiting for the artist’s original handwritten
          characters.
        </p>
        <div class="missing-glyphs" lang="zh-Hant">
          <span v-for="char in missing" :key="char">{{ char }}</span>
        </div>
        <p class="fine-print">
          Missing characters · These are text labels, not artwork.
        </p>
      </div>
      <div v-else-if="error" class="empty-state" role="alert">
        <h3>We couldn’t prepare this artwork.</h3>
        <p>{{ error }}</p>
        <button class="retry" @click="$emit('retry')">Try again</button>
      </div>
    </div>
    <div v-if="phrase.chinese.trim()" class="caption">
      <p lang="zh-Hant">{{ phrase.chinese }}</p>
      <h3>{{ phrase.english }}</h3>
      <span
        >Traditional Chinese ·
        {{
          custom
            ? edited
              ? "Chinese edited by you"
              : "Machine translated"
            : "Curated with care"
        }}</span
      >
    </div>
    <div class="preview-bottom">
      <span>{{
        result
          ? `${result.width} × ${result.height} px`
          : !phrase.chinese.trim()
            ? "Ready for your words"
            : "Awaiting original PNG assets"
      }}</span><span>PNG · 2× resolution</span>
    </div>
  </section>
</template>
