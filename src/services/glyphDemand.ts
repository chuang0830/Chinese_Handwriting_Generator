import { demandCharacters } from "../../shared/glyphDemand";
/** One operation ID survives the one retry; no sentence or source language is sent. */
export async function recordGlyphDemand(text: string): Promise<void> {
  const characters = demandCharacters(text).join("");
  if (!characters) return;
  if (Array.from(characters).length > 20) return;
  const body = JSON.stringify({ eventId: crypto.randomUUID(), characters });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}api/glyphs?view=demand`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          cache: "no-store",
          body,
          signal: AbortSignal.timeout(15000),
        },
      );
      if (response.ok) return;
      // Do not retry bad input, unavailable configuration or rate limiting.
      throw new Error("Demand recording failed.");
    } catch (error) {
      if (attempt === 1 || !(error instanceof TypeError)) throw error;
    }
  }
}
