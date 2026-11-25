import { ref, shallowRef, watch, onScopeDispose, type Ref } from "vue";
import type { RenderSettings, RenderResult } from "../types/handwriting";
import type { CloudGlyph, GlyphIndexEntry } from "../../shared/cloudGlyph";
import { missingGlyphs } from "../utils/glyph";
import { renderHandwriting } from "../utils/canvasRenderer";
import { loadCloudManifest } from "../services/cloudGlyphLibrary";
export function useHandwritingRenderer(
  text: Ref<string>,
  settings: RenderSettings,
) {
  const result = shallowRef<RenderResult | null>(null),
    loading = ref(false),
    error = ref(""),
    missing = ref<string[]>([]);
  const entries = shallowRef<readonly GlyphIndexEntry[]>([]),
    selections = ref<Record<string, string>>({}),
    refresh = ref(0);
  let revision = 0,
    frame = 0,
    forceNext = false;
  watch(
    () => [text.value, { ...settings }, { ...selections.value }, refresh.value],
    () => {
      const current = ++revision;
      cancelAnimationFrame(frame);
      result.value = null;
      error.value = "";
      missing.value = [];
      loading.value = true;
      const phrase = text.value,
        snapshot = { ...settings },
        choices = { ...selections.value };
      const force = forceNext;
      forceNext = false;
      void loadCloudManifest(force)
        .then((manifest) => {
          if (current !== revision) return;
          entries.value = manifest.entries;
          if (!phrase.trim()) {
            loading.value = false;
            return;
          }
          missing.value = missingGlyphs(phrase, new Set(manifest.characters));
          if (missing.value.length) {
            loading.value = false;
            return;
          }
          const sources = new Map<string, CloudGlyph>();
          for (const entry of manifest.entries) {
            const selected =
              entry.variants.find(
                (g) => g.key === (choices[entry.character] ?? entry.defaultKey),
              ) ?? entry.variants.find((g) => g.key === entry.defaultKey)!;
            sources.set(entry.character, selected);
          }
          frame = requestAnimationFrame(() => {
            void renderHandwriting(phrase, snapshot, sources)
              .then((value) => {
                if (current === revision) result.value = value;
              })
              .catch((e) => {
                if (current === revision)
                  error.value =
                    e instanceof Error
                      ? e.message
                      : "Unable to render artwork.";
              })
              .finally(() => {
                if (current === revision) loading.value = false;
              });
          });
        })
        .catch((e) => {
          if (current === revision) {
            entries.value = [];
            error.value =
              e instanceof Error
                ? e.message
                : "Could not load cloud handwriting.";
            loading.value = false;
          }
        });
    },
    { immediate: true, flush: "sync" },
  );
  const refreshLibrary = () => {
    forceNext = true;
    refresh.value++;
  };
  const storageRefresh = (event: StorageEvent) => {
    if (event.key === "glyph-library-revision") refreshLibrary();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("focus", refreshLibrary);
    window.addEventListener("glyph-library-updated", refreshLibrary);
    window.addEventListener("storage", storageRefresh);
  }
  onScopeDispose(() => {
    revision++;
    cancelAnimationFrame(frame);
    if (typeof window !== "undefined") {
      window.removeEventListener("focus", refreshLibrary);
      window.removeEventListener("glyph-library-updated", refreshLibrary);
      window.removeEventListener("storage", storageRefresh);
    }
  });
  return {
    result,
    loading,
    error,
    missing,
    entries,
    selections,
    retry: () => {
      forceNext = true;
      refresh.value++;
    },
  };
}
