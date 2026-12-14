> **Historical specification.** The [roadmap](./handwriting-roadmap.md) tracks the accepted implementation through Phase 5.2. It supersedes the original design and implementation instructions below. Chinese strings are sample inputs and glyph data.

# Chinese Handwriting Art Generator

## Product Requirements & Technical Specification

**Project Type:** Frontend Portfolio Project  
**Primary Stack:** Vue 3, TypeScript, Vite  
**Target Audience:** English-speaking users interested in Chinese language, culture, and personalized handwritten artwork  
**Development Strategy:** Phase 1 MVP → Phase 2 Expansion

---

# 1. Project Overview

## 1.1 Product Vision

Build a responsive web application that transforms meaningful English phrases into beautiful Chinese handwritten artwork.

All Chinese characters are handwritten by the project creator, exported as transparent PNG images, and assembled dynamically in the browser.

The application should emphasize the uniqueness of real handwriting rather than imitating a conventional digital font.

**Tagline:** Turn meaningful words into beautiful Chinese handwriting.

## 1.2 Primary Goals

- Create a distinctive, interactive frontend portfolio project.
- Demonstrate Vue 3, TypeScript, Canvas API, component architecture, and image processing.
- Provide a simple experience for users who cannot read or write Chinese.
- Support downloadable, personalized handwritten artwork.
- Maintain a scalable architecture without overengineering the MVP.

## 1.3 Design Principles

- Minimalist, elegant, warm, and typography-focused.
- English-first interface.
- Traditional Chinese output.
- Mobile-friendly and accessible.
- Preserve the natural appearance of handwritten characters.
- Keep rendering logic independent of UI components.
- Avoid unnecessary dependencies.

---

# 2. Technology Stack

| Area               | Technology                                |
| ------------------ | ----------------------------------------- |
| Framework          | Vue 3                                     |
| Language           | TypeScript (strict mode)                  |
| Build Tool         | Vite                                      |
| UI Architecture    | Composition API + Single File Components  |
| Styling            | Scoped CSS / CSS variables                |
| State Management   | Vue reactive state and composables        |
| Image Rendering    | HTML Canvas API                           |
| Handwriting Assets | Transparent PNG                           |
| Data Source        | Local TypeScript data                     |
| Unit Testing       | Vitest                                    |
| E2E Testing        | Playwright (optional initially)           |
| Deployment         | Static hosting, such as Vercel or Netlify |

Do not introduce Pinia, Vue Router, a UI framework, or a backend unless there is a concrete requirement.

---

# 3. Phase 1 — MVP

## 3.1 Objective

Create a fully functional frontend application where users select curated English phrases, view their Traditional Chinese equivalents in original handwriting, customize their appearance, and download the result as a PNG.

Phase 1 must work without any external APIs.

## 3.2 Scope

### Feature 1 — Phrase Categories

Provide four categories:

| ID         | Category   | Description                         |
| ---------- | ---------- | ----------------------------------- |
| love       | Love       | Romantic and affectionate phrases   |
| friendship | Friendship | Friendship and appreciation         |
| wishes     | Wishes     | Positive messages and blessings     |
| life       | Life       | Motivation and everyday inspiration |

Users can switch between categories.

The selected category determines which phrases are displayed.

### Feature 2 — Curated English/Chinese Phrases

Create a local dataset containing approximately 20 curated phrases, distributed across the four categories.

Each phrase must contain:

```ts
export type PhraseCategory = "love" | "friendship" | "wishes" | "life";

export interface Phrase {
  id: string;
  category: PhraseCategory;
  english: string;
  chinese: string;
}
```

Example:

```ts
export const phrases: Phrase[] = [
  {
    id: "love-001",
    category: "love",
    english: "I love you",
    chinese: "我愛你",
  },
  {
    id: "love-002",
    category: "love",
    english: "I miss you",
    chinese: "我想你",
  },
  {
    id: "life-001",
    category: "life",
    english: "Love yourself",
    chinese: "愛自己",
  },
  {
    id: "wishes-001",
    category: "wishes",
    english: "Be happy every day",
    chinese: "天天開心",
  },
];
```

Requirements:

- English and Chinese translations are predefined.
- Do not use AI translation in Phase 1.
- Users select phrases instead of entering arbitrary English.
- The dataset must be easy to maintain and extend.
- Prefer natural, culturally appropriate Traditional Chinese translations.

### Feature 3 — Handwritten Glyph Asset System

Each Chinese character is represented by a transparent PNG handwritten by the creator.

**Asset specifications:**

- Recommended canvas size: 512 × 512 px.
- Transparent background.
- Black handwriting.
- Consistent approximate visual scale and padding.
- PNG format.
- One character per file.
- Unicode hexadecimal filename using uppercase letters.

Example:

```text
public/
└── glyphs/
    ├── 6211.png    # 我
    ├── 611B.png    # 愛
    ├── 4F60.png    # 你
    ├── 597D.png    # 好
    ├── 751F.png    # 生
    └── 6D3B.png    # 活
```

Character-to-path conversion:

```ts
export function getGlyphPath(char: string): string {
  const codePoint = char.codePointAt(0);

  if (codePoint === undefined) {
    throw new Error("Invalid character");
  }

  return `/glyphs/${codePoint.toString(16).toUpperCase()}.png`;
}
```

Requirements:

- Unicode-based asset lookup.
- Support Unicode code points beyond the basic multilingual plane.
- Handle missing assets gracefully.
- Never show broken image icons.
- Maintain a typed manifest of available glyphs or generate one at build time.
- Do not manually map every Chinese character to a filename.

### Feature 4 — Handwriting Rendering Engine

Create a reusable Canvas rendering module.

Responsibilities:

1. Receive the selected Chinese phrase.
2. Convert the phrase into individual Unicode characters.
3. Resolve corresponding glyph assets.
4. Load glyph images asynchronously.
5. Calculate glyph dimensions and positions.
6. Apply spacing, color, and layout settings.
7. Render the complete phrase on a canvas.
8. Export the result as PNG.

Suggested interface:

```ts
export interface RenderSettings {
  color: string;
  fontSize: number;
  letterSpacing: number;
  orientation: "horizontal" | "vertical";
  backgroundColor: string | null;
}

export interface RenderResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}
```

Implement rendering logic separately from Vue components.

Suggested module:

`src/composables/useHandwritingRenderer.ts`

Pure calculations and image-loading utilities may be placed in `src/utils/`.

**Important rendering requirements:**

- Preserve the original transparency of glyph images.
- Support recoloring black handwritten glyphs while preserving alpha.
- Avoid stretching or distorting glyph proportions.
- Use consistent layout metrics.
- Account for transparent padding around characters.
- Support horizontal and vertical writing.
- Support configurable letter spacing.
- Handle whitespace and line breaks where applicable.
- Use `Promise.all` or an equivalent mechanism for asynchronous image loading.
- Avoid race conditions when users change phrases rapidly.
- Ensure the exported image matches the preview.

### Feature 5 — Live Preview

Provide a dedicated handwriting preview area.

When a user selects a phrase or changes customization settings, the preview updates automatically.

Requirements:

- Show the current English phrase and its Chinese translation.
- Render the Chinese phrase using handwritten PNG assets.
- Show a loading state while assets are being prepared.
- Show an understandable error state when a phrase cannot be rendered.
- Maintain the correct aspect ratio.
- Preview must work on mobile and desktop.

### Feature 6 — Customization Controls

Phase 1 must support:

| Setting        | Description                        |
| -------------- | ---------------------------------- |
| Text Color     | Change handwriting color           |
| Font Size      | Adjust character display size      |
| Letter Spacing | Adjust distance between characters |
| Orientation    | Horizontal / vertical              |
| Background     | Transparent or solid color         |

Suggested state:

```ts
export interface HandwritingSettings {
  color: string;
  fontSize: number;
  letterSpacing: number;
  orientation: "horizontal" | "vertical";
  backgroundColor: string | null;
}
```

Provide sensible defaults and a Reset button.

Do not add unnecessary effects, filters, or animations.

### Feature 7 — Download PNG

Users can download the completed artwork.

Requirements:

- Export as PNG.
- Preserve transparency when selected.
- Apply the selected solid background when enabled.
- Export at a sufficiently high resolution.
- Separate CSS preview dimensions from actual export resolution.
- Provide a meaningful filename.
- Disable download while rendering is incomplete.
- Handle export failures gracefully.

Example filename:

`chinese-handwriting-love-001.png`

### Feature 8 — Responsive Design

**Desktop layout:**

- Header and project introduction.
- Left panel: categories, phrases, customization.
- Right panel: handwriting preview and download.

**Mobile layout:**

- Single-column layout.
- Comfortable touch targets.
- Responsive preview.
- Controls remain usable on small screens.

The UI should feel like a polished creative tool, not a developer dashboard.

### Feature 9 — Accessibility

Requirements:

- Semantic HTML.
- Keyboard-accessible controls.
- Visible focus indicators.
- Accessible form labels.
- Sufficient color contrast.
- Loading and error feedback accessible to assistive technologies.
- Do not communicate important states through color alone.

---

# 4. Phase 1 — Architecture

## 4.1 Suggested Project Structure

```text
src/
├── assets/
│   └── styles/
│       └── main.css
│
├── components/
│   ├── CategorySelector.vue
│   ├── PhraseSelector.vue
│   ├── HandwritingPreview.vue
│   ├── StyleControls.vue
│   └── DownloadButton.vue
│
├── composables/
│   └── useHandwritingRenderer.ts
│
├── data/
│   ├── categories.ts
│   └── phrases.ts
│
├── types/
│   ├── phrase.ts
│   └── handwriting.ts
│
├── utils/
│   ├── glyph.ts
│   ├── imageLoader.ts
│   ├── canvasRenderer.ts
│   └── download.ts
│
├── App.vue
└── main.ts

public/
└── glyphs/

tests/
├── unit/
└── e2e/
```

The structure is a guideline, not a requirement to create empty or unnecessary files.

## 4.2 State Management

Use Vue `ref`, `reactive`, and `computed`.

Avoid introducing Pinia for the MVP.

State should include:

- Selected category.
- Selected phrase.
- Rendering settings.
- Loading status.
- Error status.

Keep phrase data, UI state, and rendering responsibilities separate.

## 4.3 Performance Requirements

Implement practical performance improvements:

- Cache successfully loaded glyph images in memory.
- Reuse images shared across different phrases.
- Avoid repeated network requests for the same assets.
- Batch asynchronous image loading.
- Coalesce frequent redraws with `requestAnimationFrame` when appropriate.
- Prevent stale asynchronous rendering results from overwriting newer selections.
- Avoid unnecessary Canvas redraws.
- Clean up temporary resources when appropriate.

Do not introduce complex optimization before establishing correct rendering behavior.

## 4.4 Error Handling

Handle at least:

- Missing glyph file.
- Failed image load.
- Invalid phrase data.
- Unsupported characters.
- Canvas rendering failure.
- PNG export failure.

A missing glyph should not crash the entire application.

Provide clear feedback and prevent incomplete downloads.

---

# 5. Phase 1 — Testing

Use Vitest for unit tests.

Minimum test coverage:

1. Unicode filename conversion.
2. Phrase filtering by category.
3. Missing glyph detection.
4. Glyph positioning calculations.
5. Horizontal and vertical layout calculations.
6. Rendering settings validation.
7. Download filename generation.

Test pure rendering calculations separately from browser Canvas APIs where practical.

Optional Playwright E2E scenario:

1. Open application.
2. Select Love.
3. Select "I love you".
4. Verify the Chinese phrase "我愛你".
5. Change the handwriting color.
6. Adjust spacing.
7. Download the PNG.
8. Verify that the download is initiated successfully.

---

# 6. Phase 1 — Acceptance Criteria

Phase 1 is complete when:

- [ ] Application runs using Vue 3 + TypeScript + Vite.
- [ ] Four categories are available.
- [ ] Approximately 20 curated phrases are defined.
- [ ] Every published phrase has all required handwritten glyphs.
- [ ] Users can select a phrase.
- [ ] Chinese handwritten artwork is rendered correctly.
- [ ] Users can customize color, size, spacing, orientation, and background.
- [ ] Preview updates reliably.
- [ ] Users can download a valid PNG.
- [ ] Transparent PNG export works.
- [ ] Missing assets and image-loading failures are handled.
- [ ] Layout is responsive.
- [ ] Core utility tests pass.
- [ ] TypeScript type-checking passes.
- [ ] Production build succeeds.
- [ ] README explains setup, architecture, and glyph asset conventions.

**Phase 1 explicitly excludes:**

- AI translation.
- User authentication.
- Backend services.
- Databases.
- Payment systems.
- User accounts.
- Cloud storage.
- Admin dashboard.
- Free-form English translation.

---

# 7. Phase 2 — Expansion

## 7.1 Objective

Extend the MVP into a more flexible Chinese handwriting creation tool while preserving the original curated-phrase experience.

Phase 2 features are planned enhancements and must not be implemented during Phase 1 unless explicitly requested.

## Feature 1 — Free-form English Input + AI Translation

Allow users to enter their own English phrases.

Example:

Input:

"I love the little things in life."

AI-generated Chinese suggestion:

「我喜歡生活中的小美好」

Requirements:

- Integrate an AI translation provider.
- Return natural Traditional Chinese.
- Offer alternative tones, such as Natural, Romantic, and Poetic.
- Display translations for user confirmation before rendering.
- Validate generated text against the available handwritten glyph library.
- Explain when certain characters are unavailable.
- Avoid presenting approximate translations as exact equivalents.

**Security requirement:**

Do not expose AI provider API keys in frontend code.

Introduce a minimal server-side API or serverless function for AI requests.

Consider rate limiting, abuse prevention, and usage costs.

## Feature 2 — Expanded Glyph Library

Support a growing handwritten character collection.

Potential improvements:

- Build-time glyph manifest generation.
- Automated missing-character reports.
- Bulk glyph validation.
- Batch processing scripts for handwriting images.
- Automatic Unicode filename generation.
- Optional glyph metadata.

A database is not required unless a concrete dynamic-content use case emerges.

## Feature 3 — Custom Chinese Text

Allow users to type or paste Traditional Chinese directly.

Requirements:

- Check whether each character exists in the glyph library.
- Display missing-character feedback.
- Render supported characters.
- Prevent incomplete or misleading exports.
- Support whitespace and line breaks.

This feature does not require AI translation.

## Feature 4 — Advanced Handwriting Variations

Support multiple handwritten versions of the same character.

Example:

```text
glyphs/
└── 611B/
    ├── 01.png
    ├── 02.png
    └── 03.png
```

Possible functionality:

- Randomly select handwriting variants.
- Avoid obvious repetition.
- Apply subtle baseline variation.
- Support reproducible results through a random seed.
- Allow users to regenerate the visual arrangement.

Maintain a natural appearance without excessive artificial distortion.

## Feature 5 — Advanced Artwork Customization

Potential additions:

- Multiple background presets.
- Custom canvas dimensions.
- Line-height adjustment.
- Text alignment.
- Multi-line composition.
- English subtitle below the Chinese artwork.
- Optional pinyin display.
- Download resolution options.
- Reusable visual presets.

Do not implement every option by default. Prioritize based on usability.

## Feature 6 — Shareable Artwork

Allow users to share a generated design.

Possible implementation:

- Serialize phrase and style settings into a URL.
- Reconstruct the artwork when the link is opened.
- Avoid storing generated images on a server when unnecessary.

Only consider server-side storage if the URL-based approach is insufficient.

---

# 8. Phase 2 — Technical Considerations

## 8.1 AI Integration Architecture

Suggested flow:

```text
User enters English
        ↓
Frontend validation
        ↓
Serverless API
        ↓
AI translation provider
        ↓
Traditional Chinese suggestions
        ↓
Glyph availability validation
        ↓
User selects translation
        ↓
Canvas rendering engine
        ↓
Download PNG
```

The AI provider must remain replaceable.

Avoid coupling AI response handling directly to UI components.

## 8.2 Backward Compatibility

Phase 2 must preserve all Phase 1 functionality.

The curated phrase experience must continue working even if the AI service is unavailable.

## 8.3 Additional Testing

Test:

- Translation API error handling.
- Invalid AI responses.
- Rate-limit errors.
- Missing glyphs in generated translations.
- Multiple glyph variants.
- Shareable URL serialization.
- Backward compatibility with Phase 1.

---

# 9. Portfolio Presentation

The project should demonstrate the following engineering skills:

| Skill             | Evidence                                    |
| ----------------- | ------------------------------------------- |
| Vue 3             | Reusable components and Composition API     |
| TypeScript        | Strongly typed domain models                |
| Canvas API        | Custom handwriting rendering engine         |
| Image Processing  | Alpha preservation and recoloring           |
| Async Programming | Image loading and race-condition handling   |
| Performance       | Caching and optimized redraws               |
| Architecture      | Separation of UI, data, and rendering       |
| Testing           | Unit and optional E2E tests                 |
| UI/UX             | Responsive, accessible creative interface   |
| Product Thinking  | Carefully scoped MVP and phased development |

The README should explain:

- What problem the project solves.
- Why curated phrases were chosen for Phase 1.
- How handwritten PNG assets are stored.
- How Unicode-based glyph lookup works.
- How Canvas rendering is implemented.
- Important architectural decisions and tradeoffs.
- Testing and performance considerations.
- Planned Phase 2 features.

Avoid claiming performance improvements without measuring or validating them.

---

# 10. Instructions for Codex

Act as an experienced frontend engineer.

Implement this project incrementally with maintainable, production-quality code.

## Development Rules

1. Use Vue 3, TypeScript, and Vite.
2. Use the Composition API with `<script setup lang="ts">`.
3. Enable strict TypeScript checking.
4. Prefer small, reusable components.
5. Keep Canvas rendering logic separate from Vue UI.
6. Avoid unnecessary dependencies and abstractions.
7. Do not introduce a backend, database, or AI integration in Phase 1.
8. Do not implement Phase 2 until explicitly requested.
9. Follow the specifications in this document.
10. Explain significant technical decisions and tradeoffs.

## Important Asset Constraint

The real handwritten PNG assets will be supplied manually by the project owner.

Do not generate fake handwriting and present it as the creator's original handwriting.

For initial development:

- Use clearly labeled temporary placeholders or a development-only preview.
- Ensure placeholders can be replaced by actual PNG files without modifying the rendering architecture.
- Do not silently fall back to ordinary fonts in exported artwork.
- Show missing glyph states explicitly.

## Implementation Order

**Step 1 — Project Setup**

Initialize Vue 3 + TypeScript + Vite.

Configure linting, formatting, and testing.

**Step 2 — Data Models**

Define phrase categories, phrase data, rendering settings, and glyph utilities.

**Step 3 — UI Layout**

Implement the responsive application layout and phrase selection.

**Step 4 — Glyph System**

Implement Unicode asset lookup, availability checks, and image loading.

**Step 5 — Canvas Renderer**

Implement image composition, positioning, transparency, recoloring, and orientation.

**Step 6 — Customization**

Connect settings to the live preview.

**Step 7 — PNG Export**

Implement high-resolution image download.

**Step 8 — Error Handling and Performance**

Implement image caching, loading states, missing-glyph feedback, and rendering race-condition protection.

**Step 9 — Testing**

Add tests for critical utilities and rendering calculations.

**Step 10 — Documentation**

Create a professional README explaining the product and technical architecture.

## Final Deliverables

- Complete Phase 1 source code.
- Functional responsive web application.
- Reusable handwriting rendering engine.
- Handwritten glyph asset convention.
- Unit tests.
- README with installation and usage instructions.
- Documentation of architectural decisions.
- A clearly separated Phase 2 roadmap.

## Execution Instruction

**Implement Phase 1 only.**

Before coding, briefly summarize the proposed architecture and identify any essential ambiguities. Otherwise, proceed with implementation without requesting confirmation for every step.

After implementation, report:

- Features completed.
- Files created or modified.
- Tests executed and their results.
- Any limitations caused by missing real handwriting assets.
- Recommended next steps.

Do not begin Phase 2 without explicit approval.

---

**End of Specification**
