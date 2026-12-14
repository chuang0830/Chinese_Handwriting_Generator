# Ink & Meaning roadmap

The project owner confirmed acceptance through Phase 5.2 on December 14, 2026. The review notes linked below describe evidence from individual development runs. Acceptance does not establish a particular deployment version or billing configuration.

| Phase   | Accepted scope                                                                                                                            |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1–2     | Curated bilingual phrases, canvas layout, PNG export, glyph management, and PSD analysis                                                  |
| 3.1–3.2 | R2 access, migration verification, cloud-only glyph loading, and alternate handwriting                                                    |
| 3.3–3.4 | Administrator sessions, library changes, PSD layer uploads, and retry handling                                                            |
| 3.5     | [Upload validation, caching, pagination, and access controls](./PHASE_3_5_REVIEW.md)                                                      |
| 4.1–4.3 | [Language detection, translation, optional Chinese editing, and preview checks](./PHASE_4_3_REVIEW.md)                                    |
| 5.1–5.2 | [Demand tracking, missing and available glyphs, search, sorting, pagination, scoped manifests, and CSV exports](./GLYPH_DEMAND_REVIEW.md) |

## Library growth

The owner retired the proposed Phase 5.3 fixed list of 1,000 common characters. No coverage quota is required. The demand tab can guide future additions using actual preview counts and recent requests.

## Design constraints

- Keep the generator public and require administrator authentication for library changes and reports.
- Preserve the artist’s transparent PNGs, Unicode names, alternate versions, manual naming, and explicit overwrite confirmation. Keep original creative files backed up separately.
- Use Vercel Functions and R2. Keep private demand data separate from public artwork. The current design requires no separate database, customer accounts, or payments.
- Keep translation optional. Preserve drafts and prevent incomplete artwork downloads.
- Treat deployment, pushes, and commits as separate actions requiring authorization.

See the [README](./README.md) for setup and the [original specification](./SPEC.md) for historical requirements.
