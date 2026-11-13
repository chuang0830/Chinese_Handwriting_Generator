# Original glyph assets

Place the artist's real transparent, black-ink PNG files here. Recommended size: 512 × 640 px, one Unicode character per file. Filename: uppercase hexadecimal code point, without U+ (我 → 6211.png, 愛 → 611B.png, 你 → 4F60.png). Supplementary characters use their full code point (𠀀 → 20000.png).

The Vite plugin derives the available-glyph manifest from actual PNG filenames, including when developing. No example handwriting or font substitutes are shipped. Non-PNG files and lowercase filenames are excluded. Restart the dev server if your filesystem does not report new files.

Rendering uses the entire source PNG without cropping. A 512 × 640 glyph retains all transparent padding and its original aspect ratio. The final artwork canvas is separately fixed at 480 × 360 logical pixels, exported as a 960 × 720 PNG.
