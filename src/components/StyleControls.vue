<script setup lang="ts">
import { MAX_LETTER_SPACING, type RenderSettings } from "../types/handwriting";
defineProps<{
  settings: RenderSettings;
}>();
const emit = defineEmits<{
  change: [value: Partial<RenderSettings>];
  reset: [];
}>();
function value(event: Event) {
  return (event.target as HTMLInputElement).value;
}
</script>
<template>
  <section class="styles" aria-labelledby="style-title">
    <div class="section-heading">
      <h2 id="style-title"><span class="step">02</span> Make it yours</h2>
      <button class="text-button" @click="emit('reset')">Reset</button>
    </div>
    <div class="control-row">
      <label for="ink">Ink color</label>
      <div class="color-control">
        <span>{{ settings.color.toUpperCase() }}</span><input
          id="ink"
          type="color"
          :value="settings.color"
          @input="emit('change', { color: value($event) })"
        />
      </div>
    </div>
    <div class="range-label">
      <label for="size">Character size</label
      ><output for="size">{{ settings.fontSize }} px</output>
    </div>
    <input
      id="size"
      type="range"
      min="48"
      max="320"
      step="8"
      :value="settings.fontSize"
      @input="emit('change', { fontSize: Number(value($event)) })"
    />
    <div class="range-label">
      <label for="spacing">Letter spacing</label
      ><output for="spacing">{{ settings.letterSpacing }} px</output>
    </div>
    <input
      id="spacing"
      type="range"
      min="0"
      :max="MAX_LETTER_SPACING"
      step="2"
      :value="settings.letterSpacing"
      @input="emit('change', { letterSpacing: Number(value($event)) })"
    />
    <fieldset>
      <legend>Writing direction</legend>
      <div class="segmented">
        <button
          :aria-pressed="settings.orientation === 'horizontal'"
          @click="emit('change', { orientation: 'horizontal' })"
        >
          ↔ Horizontal</button
        ><button
          :aria-pressed="settings.orientation === 'vertical'"
          @click="emit('change', { orientation: 'vertical' })"
        >
          ↕ Vertical
        </button>
      </div>
    </fieldset>
    <fieldset>
      <legend>Background</legend>
      <div class="segmented">
        <button
          :aria-pressed="settings.backgroundColor === null"
          @click="emit('change', { backgroundColor: null })"
        >
          Transparent</button
        ><button
          :aria-pressed="settings.backgroundColor !== null"
          @click="emit('change', { backgroundColor: '#f6f3ed' })"
        >
          Solid color
        </button>
      </div>
      <div
        v-if="settings.backgroundColor !== null"
        class="control-row background-picker"
      >
        <label for="background">Background color</label
        ><input
          id="background"
          type="color"
          :value="settings.backgroundColor"
          @input="emit('change', { backgroundColor: value($event) })"
        />
      </div>
    </fieldset>
  </section>
</template>
