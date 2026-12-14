# Glyph demand, scoped manifests, and CSV exports

The project owner accepted Phases 5.1 and 5.2. This review records how counting and reporting work.

## What counts as demand?

Selecting a curated phrase, applying a translation, or updating a Chinese preview records each distinct Chinese character once. In 我愛我, both 我 and 愛 receive one count. Re-entering the site, switching text sources, or reapplying a translation can create another event. Styling and downloading the same preview add no counts.

Counts represent preview actions. They cannot identify unique visitors or reconstruct activity before tracking began. R2 receives per-character statistics and recent operation IDs. Raw input, complete translations, IP addresses, and user identities stay out of the statistics object. Temporary in-memory rate limits use hashed IP addresses.

## Administrator workflow

Open `/glyphs` and sign in. The library and demand tabs preserve independent search and page state. Demand loads when the tab opens and refreshes on return. Leaving cancels pending requests. Search by character, Unicode, or filename. Filter by missing, available, or all characters and sort by count or recency.

Upload a missing character and refresh to mark it available. Deleting its last variant makes it missing again. Both historical demand and the number of requests made while missing survive these changes.

The active tab determines the CSV download. Both exports ignore current searches, filters, and pagination.

| Tab     | Export                                                                                                                               |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Library | One row per image including alternate versions, with character, Unicode, filename, version, R2 key, URL, size, and modification time |
| Demand  | All requested characters still missing, with filename, demand count, historical missing count, and latest request date               |

## Configuration

1. Create a separate private R2 bucket such as `chinese-handwriting-analytics`. Disable the public development URL and public domains.
2. Grant the server token object read/write access. Set `R2_ANALYTICS_BUCKET_NAME` locally and in each Vercel environment. Reuse the existing account and endpoint.
3. Match `ADMIN_ALLOWED_ORIGIN` to the exact website origin. Save remote settings before pulling Development configuration and restart `yarn dev`.
4. Review platform limits for public writes. Each function instance allows 30 requests per IP and 120 total per minute. These counters cannot enforce a global ceiling.

Missing configuration produces HTTP 503 and a retry option. The generator can still load and download artwork.

## API and cache

All demand and CSV operations share the existing glyph function.

| Request                                  | Contract                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/glyphs/manifest?chars=我愛你`  | Up to 100 Unicode characters. Deduplicates characters, includes all variants, and omits missing entries.                       |
| `POST /api/glyphs?view=demand`           | Public JSON `{ eventId, characters }` with UUID v4, at most 20 distinct Chinese characters, origin validation, and rate limits |
| `GET /api/glyphs?view=demand`            | Administrator query with `q`, `status` (missing, completed, all), `sort` (count, recent), `page`, and `pageSize` (30, 40, 50)  |
| `GET /api/glyphs?view=csv&scope=missing` | Administrator export of outstanding demand                                                                                     |
| `GET /api/glyphs?view=csv`               | Administrator export of every glyph image                                                                                      |

CSV output uses a UTF-8 BOM, CRLF, quoted fields, and formula injection protection. Responses over 4 MB fail explicitly.

The client coalesces requests for identical character sets and caches 100 sets for 60 seconds. Refresh and library changes invalidate entries. Window focus alone leaves them intact. Scoped responses reduce generator transfer size. The server still scans paginated R2 listings, checks revisions, and caches the index. PSD collision checks use the full manifest.

## Consistency and limits

The private `demand/v1.json` stores cumulative counts and one hour of operation IDs. Writes use the current ETag with `If-Match` or `If-None-Match: *` on creation. Conflicts trigger up to four rereads. The client retries a network failure once with the same ID and skips automatic retries for 429 and 503. See [R2 conditional operations](https://developers.cloudflare.com/r2/api/s3/conditional-operations/).

The single object supports low traffic. Limits are 50,000 characters, 5,000 recent operations, and 6 MB. Persistent contention or failed writes can lose events. Higher traffic may require sharding or a queue.

## Verification record

The original review passed formatting, type checks, lint, production build, and 442 tests across 21 files. Storage substitutes exercised conditional writes, concurrent counts, retries, authentication, missing buckets, CSV formatting, supplementary characters, variants, and a three-character response from a 20,000-entry index. That run did not exercise a live private bucket.

For a regression check, compare both exports with the full library and outstanding demand, verify signed-out report requests return 401, repeat the preview example, and upload a missing PNG. Inspect the scoped response and check horizontal table scrolling on mobile.

Implementation spans `server/analytics/`, `shared/glyphDemand.ts`, `shared/csv.ts`, `api/glyphs.ts`, `src/services/glyphDemand.ts`, the renderer, custom editor, and `src/dev/GlyphDemandPanel.vue`. See the `tests/glyphDemand*.test.ts` suites for request, client, and storage coverage.
