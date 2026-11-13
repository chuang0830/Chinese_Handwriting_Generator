import { ref, shallowRef, watch, onScopeDispose, type Ref } from "vue";
import available from "virtual:glyph-manifest";
import type { RenderSettings, RenderResult } from "../types/handwriting";
import { missingGlyphs } from "../utils/glyph";
import { renderHandwriting } from "../utils/canvasRenderer";
export function useHandwritingRenderer(
  text: Ref<string>,
  settings: RenderSettings,
) {
  const result = shallowRef<RenderResult | null>(null);
  const loading = ref(false);
  const error = ref("");
  const missing = ref<string[]>([]);
  const retry = ref(0);
  let revision = 0,
    frame = 0;
  watch(
    () => [text.value, { ...settings }, retry.value],
    () => {
      const current = ++revision;
      cancelAnimationFrame(frame);
      result.value = null;
      error.value = "";
      missing.value = missingGlyphs(text.value, new Set(available));
      loading.value = false;
      if (missing.value.length) return;
      loading.value = true;
      const phrase = text.value;
      const snapshot = { ...settings };
      frame = requestAnimationFrame(() => {
        void renderHandwriting(phrase, snapshot)
          .then((value) => {
            if (current === revision) result.value = value;
          })
          .catch((e: unknown) => {
            if (current === revision)
              error.value =
                e instanceof Error ? e.message : "Unable to render artwork.";
          })
          .finally(() => {
            if (current === revision) loading.value = false;
          });
      });
    },
    { immediate: true, flush: "sync" },
  );
  onScopeDispose(() => {
    revision++;
    cancelAnimationFrame(frame);
  });
  return { result, loading, error, missing, retry: () => retry.value++ };
}
