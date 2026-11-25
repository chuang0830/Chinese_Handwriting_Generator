import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import {
  countChineseCharacters,
  MAX_ARTWORK_CHARACTERS,
  MAX_TRANSLATION_CHARACTERS,
  type TranslationResponse,
} from "../../shared/translation";
import { requestTranslation } from "../services/translation";
export function artworkTextError(text: string): string {
  if (!text.trim() || !countChineseCharacters(text))
    return "Enter at least one Chinese character.";
  if (countChineseCharacters(text) > MAX_ARTWORK_CHARACTERS)
    return "Keep your Chinese artwork to 20 characters or fewer. Shorten the text before using it.";
  if (text.length > 10000 || !/^[\p{Unified_Ideograph}〇\p{P}\s]+$/u.test(text))
    return "Use Chinese characters, punctuation or spaces for your artwork.";
  return "";
}
export function useCustomText(translate = requestTranslation) {
  const source = ref(""),
    draft = ref(""),
    loading = ref(false),
    error = ref(""),
    translatedFrom = ref<string | null>(null);
  const detected = shallowRef<TranslationResponse["detectedLanguage"] | null>(
    null,
  );
  const sourceCount = computed(() => Array.from(source.value).length);
  const chineseCount = computed(() => countChineseCharacters(draft.value));
  const draftError = computed(() => artworkTextError(draft.value));
  const stale = computed(
    () =>
      translatedFrom.value !== null &&
      translatedFrom.value !== source.value.trim(),
  );
  const canTranslate = computed(
    () =>
      !!source.value.trim() &&
      sourceCount.value <= MAX_TRANSLATION_CHARACTERS &&
      !loading.value,
  );
  const canApply = computed(
    () =>
      translatedFrom.value !== null &&
      !loading.value &&
      !stale.value &&
      !draftError.value,
  );
  let generation = 0,
    controller: AbortController | undefined;
  function cancel() {
    generation++;
    controller?.abort();
    controller = undefined;
    loading.value = false;
  }
  watch(
    source,
    () => {
      cancel();
      error.value = "";
    },
    { flush: "sync" },
  );
  watch(
    draft,
    () => {
      if (loading.value) cancel();
    },
    { flush: "sync" },
  );
  async function run() {
    if (!canTranslate.value) return;
    cancel();
    const id = generation,
      input = source.value.trim();
    controller = new AbortController();
    const signal = controller.signal;
    loading.value = true;
    error.value = "";
    try {
      const result = await translate(input, signal);
      if (id !== generation) return;
      loading.value = false;
      draft.value = result.translatedText;
      translatedFrom.value = input;
      detected.value = result.detectedLanguage;
      return result;
    } catch (e) {
      if (id === generation)
        error.value =
          e instanceof Error
            ? e.message
            : "Translation failed. Please try again.";
    } finally {
      if (id === generation) {
        loading.value = false;
        controller = undefined;
      }
    }
  }
  onScopeDispose(cancel);
  return {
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
  };
}
