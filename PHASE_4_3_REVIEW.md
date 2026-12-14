# Phase 4.3 review — Translation quality and preview behavior

The original review took place on November 25, 2026. The project owner subsequently confirmed acceptance. This record distinguishes automated checks from live service observations.

## Preview behavior

Returning to the window no longer triggers a manifest refresh or clears the artwork. The renderer retains its 60-second cache, concurrent request sharing, manual refresh, library update notifications, and versioned image URLs. Regression tests cover focus, forced refresh after library changes, and listener cleanup. Phase 5 later introduced scoped character queries.

The editor preserves the original draft and shows the detected language and translated text. Changing modes or editing during a request prevents late responses from replacing current edits. Long translations remain visible in full. Missing characters block downloads.

## Repeat the live review

Start `yarn dev`, then run `yarn translation:check` in another terminal. The default origin is `http://localhost:3000`. Pass another local origin as the first argument if it matches the server configuration.

The script submits ten examples totaling 145 Unicode code points. It consumes Azure quota, stops on the first error, and never retries automatically. After a 429, wait for the limit to expire before repeating the check. Review meaning, tone, language detection, and Traditional Chinese usage for expressions of affection, greetings, and short quotations. Several translations can be valid.

For a single local request, run

```bash
curl -i http://localhost:3000/api/translate -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' --data '{"text":"I love you"}'
```

An illustrative response follows.

```json
{
  "translatedText": "我愛你",
  "targetLanguage": "zh-Hant",
  "characterCount": 3,
  "exceedsArtworkLimit": false,
  "warning": null,
  "detectedLanguage": { "language": "en", "score": 1 }
}
```

## Service limits

The server uses the standard Azure endpoint and a fixed `zh-Hant` target. It accepts up to 100 Unicode characters in an 8 KB JSON body. The upstream timeout is ten seconds and the response limit is 64 KB. Responses use `no-store`. The translation handler sends text to Azure and keeps keys, input, and raw provider errors out of logs and persistent storage.

Each instance permits ten requests per IP per minute, 60 requests and 6,000 characters per minute overall, and two concurrent translations. Origin checks and instance limits cannot guarantee a monthly spending cap. Verify the actual resource tier and usage in Azure. The original review could not verify the subscription. See [Translator pricing](https://azure.microsoft.com/en-us/pricing/details/translator/), the [translation API](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/translate), and [response codes](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/status-response-codes).

## Original verification

Formatting, type checks, lint, build, and 403 tests across 18 files passed. Mock responses covered English, Spanish, Japanese, Korean, French, and Simplified Chinese, including low-confidence detection. Other tests covered excessive length, invalid responses, stale requests, retries, missing glyphs, quota exhaustion, and rate limits.

The original live check exited with code 1 because localhost was unavailable. Azure DNS resolution also failed. Earlier individual examples included “I love you” → 我愛你 and “I miss you” → 我想你了. Editing the latter to 我想你 removed a missing character and allowed a transparent 960 × 720 download. Those examples alone cannot establish multilingual quality.

Changes included `src/composables/useHandwritingRenderer.ts`, `tests/rendererState.test.ts`, `tests/customText.test.ts`, `scripts/check-translations.mjs`, `package.json`, and the project documentation.
