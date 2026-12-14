# Ink & Meaning — Chinese Handwriting Generator

[🌐 Live Website](https://chinese-handwriting-generator.vercel.app/) · **English** · [繁體中文](./README.zh-TW.md)

Turn a phrase into Traditional Chinese artwork using transparent PNGs of the artist’s handwriting. Each character keeps its original brushwork and proportions. Choose alternate versions, adjust the layout, and download a **960 × 720 px PNG**.

## Create artwork

1. Choose a curated phrase or open **Your own words**. Enter up to 100 Unicode characters and select **Translate & Preview**.
2. Review the Traditional Chinese translation. If it exceeds 20 Chinese characters, shorten the input or open **Edit Chinese**, then select **Update preview**. The editor preserves the full translation.
3. Choose a glyph variant, ink color, size, spacing, background, and horizontal or vertical layout. Repeated characters share the same variant.
4. Download the artwork. If a glyph is missing or fails to load, the preview identifies the problem and blocks incomplete exports. After a library update, select **Refresh glyph library**.

The generator is public. Administrators manage PNGs and demand reports at `/glyphs` and import Sketchbook PSD layers at `/upload-analyze`.

## Tech Stack

| Area             | Technology                                      | Role                                                          |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| Frontend         | Vue 3, TypeScript, Vite 6                       | Reactive editor and production build                          |
| Rendering        | Canvas 2D                                       | Ink bounds, layout, and PNG export                            |
| Asset processing | ag-psd, pngjs, JSZip                            | PSD layers, PNG validation, and archive utilities             |
| API              | Node.js, Vercel Functions                       | Sessions, uploads, translation, and reporting                 |
| Storage          | Cloudflare R2, AWS SDK for JavaScript v3        | S3-compatible access to public artwork and private statistics |
| Translation      | Azure AI Translator REST v3                     | Language detection and Traditional Chinese translation        |
| Development      | Yarn Classic, Vitest, vue-tsc, ESLint, Prettier | Dependencies, tests, type checks, and formatting              |

## Run locally

Use Node.js 22, Yarn Classic, and a Vercel CLI session linked to the project. Install dependencies with `yarn install`. Configure the server variables below before starting the full app.

```bash
yarn vercel pull --environment=development
yarn dev
```

Save the remote Development values before pulling to avoid overwriting local configuration. Open the URL printed by Vercel, usually `http://localhost:3000`. Restart after changing settings. For frontend styling alone, `yarn dev:vite` starts Vite without the API.

### Server configuration

Use [.env.example](./.env.example) as a template. Keep secrets in `.env.local` and configure Vercel Development, Preview, and Production separately. Never prefix server variables with `VITE_` or commit credentials.

| Variables                                         | Configuration                                                                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `R2_ACCOUNT_ID`, `R2_ENDPOINT`                    | Account ID and `https://<account-id>.r2.cloudflarestorage.com` without a bucket path                                              |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`        | Credentials scoped to the required buckets. Uploads and analytics require object read/write access.                               |
| `R2_BUCKET_NAME`, `R2_PUBLIC_URL`                 | Glyph bucket and its public root URL. Allow cross-origin GET and HEAD from the app origin for canvas export.                      |
| `R2_ANALYTICS_BUCKET_NAME`                        | Separate private bucket with public access disabled. See [demand setup](./GLYPH_DEMAND_REVIEW.md).                                |
| `ADMIN_PASSWORD_HASH`, `ADMIN_SESSION_SECRET`     | Run `yarn admin:setup` for initial local setup. It hashes a password of at least eight characters and generates a signing secret. |
| `ADMIN_ALLOWED_ORIGIN`                            | Exact origin without a trailing slash. Use `http://localhost:3000` locally and the actual HTTPS origin in production.             |
| `AZURE_TRANSLATOR_KEY`, `AZURE_TRANSLATOR_REGION` | Translator key and region. Leave the region empty for a global single-service resource.                                           |
| `TRANSLATOR_ALLOWED_ORIGIN`                       | Optional override for translation. Defaults to `ADMIN_ALLOWED_ORIGIN`.                                                            |

R2 is the only runtime glyph source. `yarn r2:check` checks bucket listing. Verify public PNG access and canvas export in a browser separately. Curated phrases remain available without Azure. Analytics failures do not block artwork downloads.

## How rendering works

`src/composables/useHandwritingRenderer.ts` requests only the characters in the current text. `src/services/cloudGlyphLibrary.ts` merges concurrent requests and caches up to 100 character sets for 60 seconds. Library changes and manual refresh invalidate the cache. Returning to the tab preserves the artwork.

`src/utils/imageLoader.ts` loads anonymous CORS images with versioned URLs, caches up to 128 image promises, and removes failed entries for retry. The renderer ignores stale results. `canvasRenderer.ts`, `layout.ts`, and `inkLayout.ts` use alpha bounds for spacing while preserving the full transparent source canvas. The 480 × 360 preview exports at twice its resolution.

### Glyph conventions and uploads

- Name each PNG with its uppercase Unicode code point. For 愛, use `611B.png`, `611B_alt.png`, or `611B_alt2.png`. Supplementary characters such as `20000.png` work too. The base image wins, followed by the lowest available alternate. Root and `glyphs/` keys remain distinct.
- Upload a valid PNG with visible ink, at most 2 MB, 4,096 pixels per side, and four million pixels total. The server checks decoding and CRC and stores the original bytes.
- For a PSD, review character names and exclude unwanted layers. The importer compares names against the full manifest and the current batch. It skips unnamed, unconfirmed, invalid, and excluded layers. A new variant can coexist with an existing character.
- Confirm each overwrite against the current ETag. Retry failed layers individually. If the image was saved but the revision update failed, retry index synchronization. Avoid simultaneous deletion and replacement of the same object because deletion checks the ETag before a separate DELETE.

## API reference

| Request                                                                     | Purpose                                                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /api/glyphs?q=愛&page=1&pageSize=30`                                   | Search by character, Unicode, or filename. Page sizes are 30, 40, and 50.                                     |
| `GET /api/glyphs/manifest?chars=我愛你`                                     | Return matching characters and all variants. Omit `chars` for the full index. `/api/glyph-index` is an alias. |
| `GET /api/r2-health`                                                        | Probe bucket listing with at most one object.                                                                 |
| `POST /api/translate`                                                       | Send JSON `{"text":"I love you"}` for translation to `zh-Hant`.                                               |
| `POST /api/admin/login`, `GET /api/admin/session`, `POST /api/admin/logout` | Start, inspect, and end an administrator session.                                                             |
| `POST /api/glyphs`, `DELETE /api/glyphs/[filename]`                         | Add, replace, or delete a PNG.                                                                                |
| `POST /api/glyphs/batch`                                                    | Upload one or two items per request, up to 3 MB of JSON, with per-item results.                               |
| `GET /api/admin/download?key=6211.png`, `POST /api/admin/reindex`           | Download an original PNG or repair the revision marker.                                                       |
| `/api/glyphs?view=demand`, `/api/glyphs?view=csv`                           | Record preview events and access [administrator reports and exports](./GLYPH_DEMAND_REVIEW.md).               |

Administrator sessions use scrypt password verification and a signed four-hour HttpOnly, SameSite=Strict cookie with Secure over HTTPS. Administrative writes check the exact origin and CSRF token. Logging out clears the browser cookie. Rotating the signing secret invalidates all sessions.

## Development checks

```bash
yarn format:check
yarn typecheck
yarn lint
yarn test
yarn build
```

Vitest uses storage substitutes. For live translation review, start `yarn dev` and run `yarn translation:check` in another terminal. This consumes Azure quota. `yarn build` checks types and builds the frontend in `dist/`. Vercel packages the functions separately.

## Project documentation

- [Roadmap and accepted scope](./handwriting-roadmap.md)
- [Original product specification](./SPEC.md)
- [Storage migration, security, and performance](./PHASE_3_5_REVIEW.md)
- [Translation checks and service limits](./PHASE_4_3_REVIEW.md)
- [Glyph demand, privacy, and CSV exports](./GLYPH_DEMAND_REVIEW.md)
