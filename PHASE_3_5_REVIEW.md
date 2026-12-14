# Phase 3.5 review — Storage, performance, and access controls

The project owner subsequently accepted this phase. The results below describe the original review environment.

## Migration history

Phase 3.2 processed 16 local images and verified 18 remote images. The R2 version of `60F3.png` was retained. Hash, public PNG, CORS, preview, and download checks preceded removal of `public/glyphs/`. These counts describe the migration snapshot.

The historical `yarn glyphs:migrate` preflight compares filenames and bytes. Unresolved conflicts stop the entire upload. The `--apply` option writes only missing images with `If-None-Match: *` and verifies remote content. The additional `--remove-local` option removes local sources after verification. The migration is complete. The ignored report at `migration-reports/glyph-migration.json` records keys, sizes, SHA-256 hashes, and verification results.

## Findings and changes

- Uploads, replacements, deletions, reindexing, and batch writes authenticate before image processing or R2 access. Writes also verify the exact origin and CSRF token. Public library reads remain available.
- Login attempts are limited to five per IP per minute. Authenticated writes allow 600 per session per minute per function instance, tracking up to 1,000 sessions. Excess traffic receives 429 and `Retry-After`.
- Administrator downloads check Content-Length and enforce a 2 MB streaming limit even without that header. Empty responses fail.
- PNG checks cover Unicode and alternate names, CRC, decoding, transparent blanks, and bounded Adam7 decompression. Limits are 2 MB, 4,096 pixels per side, and four million pixels. The browser also checks pixel count.
- Forced refresh starts a fresh request. Older responses cannot overwrite the newer cache. New and replaced PNGs request cache revalidation and carry versioned URLs.
- Removing unused code behind the hidden ZIP button restored type checking. Shared archive and CSV utilities and individual PNG downloads remain available.

## Original verification

Formatting, type checking, lint, production build, and 308 tests across 16 files passed. A simulated 3,000-character library spanned three S3 listing pages. Page sizes of 30, 40, and 50 produced no gaps or duplicates. Tests covered search, access restrictions, stream limits, refresh races, network errors, missing glyphs, nested PSD layers, and partial batch failures.

The production browser check rendered 我愛你 at 960 × 720. At that time, the signed-in manager showed 61 characters and 63 images. Searching for 愛 returned one result. Desktop and 390 × 844 viewport checks included vertical layout. The existing session remained signed in. Localhost was unavailable, so this run did not test the new changes against live writes or a physical iPad.

Git tracked only the environment template. A scan of 13 frontend text assets found no matches for four local secret values. Build tests also checked for server variables and the AWS SDK using synthetic credentials.

## Operational notes

- Keep the [Vercel Firewall login rule](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) for `POST /api/admin/login`. Instance-local counters cannot enforce global limits.
- When changing the [public R2 domain](https://developers.cloudflare.com/r2/buckets/public-buckets/), update `R2_PUBLIC_URL`, GET/HEAD CORS, and CDN cache keys. Preserve version query parameters and purge stale entries when necessary.
- Monitor storage and operations using the [R2 pricing reference](https://developers.cloudflare.com/r2/pricing/). At 100 KB each, 3,000 images occupy about 300 MB. Revision checks use HEAD, listings read up to 1,000 objects per page, and uploads write the image and revision marker.
- Scans share concurrent work and cache results for 60 seconds. Limits are 20 seconds, 50,000 objects, 100 pages, and 4,000,000 JSON bytes. Incomplete responses fail explicitly.
- Node 20 passed the original tests with an AWS SDK warning. Use Node 22 for development. Include interrupted uploads, physical iPad/Safari PSD imports, and revision refreshes in release regression checks.
- Avoid concurrent deletion and replacement of a key. Logout clears the local cookie. Rotate the signing secret to invalidate copied sessions.

Changes covered `server/admin/` authentication, rate limiting, bounded downloads, PNG handling and writes, the cloud library client, image loader, PSD upload panels, `tests/phase35.test.ts`, and `tests/cloudGlyphClient.test.ts`.
