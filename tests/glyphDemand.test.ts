import { describe, it, expect, vi, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import {
  analyticsBucket,
  emptyDemand,
  recordDemand,
  validateDemandState,
  type DemandState,
  type DemandStore,
} from "../server/analytics/store";
import {
  createDemandHandler,
  demandPage,
  validateDemandInput,
} from "../server/analytics/http";
import { CloudStorageError } from "../server/errors";
import { csvDocument } from "../shared/csv";
import { demandCharacters } from "../shared/glyphDemand";
import { createGlyphHandler } from "../server/http";
import type { ApiRequest } from "../server/admin/request";
import type { GlyphSnapshot } from "../shared/cloudGlyph";
const id = "12345678-1234-4123-8123-123456789012";
const id2 = "12345678-1234-4123-8123-123456789013";
function memoryStore() {
  let data = emptyDemand(),
    version = 0;
  const store: DemandStore = {
    read: vi.fn(async () => ({
      state: structuredClone(data),
      etag: String(version),
    })),
    write: vi.fn(async (state, etag) => {
      if (etag !== String(version))
        throw new CloudStorageError("ANALYTICS_CONFLICT", "conflict", 409);
      data = structuredClone(state);
      version++;
    }),
  };
  return store;
}
const servers: Server[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
async function serve(
  handler:
    | ReturnType<typeof createDemandHandler>
    | ReturnType<typeof createGlyphHandler>,
) {
  const server = createServer(
    (req, res) => void handler(req as ApiRequest, res),
  );
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
describe("glyph demand data", () => {
  it("requires a separate analytics bucket instead of writing counters into public glyph storage", () => {
    expect(() => analyticsBucket("glyphs", {})).toThrow();
    expect(() =>
      analyticsBucket("glyphs", { R2_ANALYTICS_BUCKET_NAME: "glyphs" }),
    ).toThrow();
    expect(
      analyticsBucket("glyphs", {
        R2_ANALYTICS_BUCKET_NAME: "glyph-analytics",
      }),
    ).toBe("glyph-analytics");
  });
  it("extracts unique Chinese code points without punctuation, spaces or source sentences", () => {
    expect(demandCharacters("我愛我，𠮷 abc")).toEqual(["我", "愛", "𠮷"]);
  });
  it.each([
    {},
    { eventId: "bad", characters: "愛" },
    { eventId: id, characters: "愛愛" },
    { eventId: id, characters: "love" },
    { eventId: id, characters: "愛。" },
    { eventId: id, characters: "愛".repeat(21) },
    { eventId: id, characters: "愛", text: "raw" },
  ])("rejects invalid demand %j", (body) => {
    expect(() => validateDemandInput(body)).toThrow();
  });
  it("accepts supplementary Chinese characters", () =>
    expect(
      validateDemandInput({ eventId: id, characters: "𠮷愛" }).chars,
    ).toEqual(["𠮷", "愛"]));
  it("counts a character once per action and deduplicates repeated request IDs", async () => {
    const store = memoryStore();
    await recordDemand(store, id, ["我", "愛", "我"], new Set(["我"]), 1000);
    expect(
      await recordDemand(store, id, ["我", "愛"], new Set(), 1001),
    ).toMatchObject({ duplicate: true });
    const { state } = await store.read();
    expect(state.rows["我"]).toMatchObject({ count: 1, missingCount: 0 });
    expect(state.rows["愛"]).toMatchObject({ count: 1, missingCount: 1 });
  });
  it("preserves concurrent counts with compare-and-swap retries", async () => {
    const store = memoryStore();
    await Promise.all([
      recordDemand(store, id, ["愛"], new Set(), 1000),
      recordDemand(store, id2, ["愛"], new Set(), 1001),
    ]);
    expect((await store.read()).state.rows["愛"]?.count).toBe(2);
  });
  it("deduplicates concurrent delivery of the same action", async () => {
    const store = memoryStore();
    await Promise.all([
      recordDemand(store, id, ["愛"], new Set()),
      recordDemand(store, id, ["愛"], new Set()),
    ]);
    expect((await store.read()).state.rows["愛"]?.count).toBe(1);
  });
  it("returns an error instead of claiming success after exhausted conflicts", async () => {
    const store = memoryStore();
    vi.mocked(store.write).mockRejectedValue(
      new CloudStorageError("ANALYTICS_CONFLICT", "conflict", 409),
    );
    await expect(
      recordDemand(store, id, ["愛"], new Set()),
    ).rejects.toMatchObject({ status: 429 });
    expect(store.write).toHaveBeenCalledTimes(4);
  });
  it("never overwrites unreadable counters", () =>
    expect(() =>
      validateDemandState({
        version: 1,
        rows: { 愛: { count: -1 } },
        events: {},
      }),
    ).toThrow());
  it("recomputes current missing status after a glyph is uploaded without losing demand history", async () => {
    const store = memoryStore();
    await recordDemand(store, id, ["我", "愛"], new Set(["我"]));
    const { state } = await store.read();
    expect(
      demandPage(state, new Set(["我"]), new URLSearchParams()).items.map(
        (r) => r.character,
      ),
    ).toEqual(["愛"]);
    const page = demandPage(
      state,
      new Set(["我", "愛"]),
      new URLSearchParams("status=completed"),
    );
    expect(page.completed).toBe(2);
    expect(page.items.find((r) => r.character === "愛")?.missingCount).toBe(1);
  });
  it.each(["30", "40", "50"])(
    "paginates %s rows, searches Unicode, and sorts by demand",
    (size) => {
      const state: DemandState = emptyDemand();
      for (let i = 0; i < 101; i++)
        state.rows[String.fromCodePoint(0x4e00 + i)] = {
          count: i + 1,
          missingCount: i + 1,
          lastSeen: new Date(i * 1000).toISOString(),
        };
      const page = demandPage(
        state,
        new Set(),
        new URLSearchParams(`pageSize=${size}&page=2`),
      );
      expect(page.items).toHaveLength(Number(size));
      expect(page.items[0]?.count).toBe(101 - Number(size));
      expect(
        demandPage(state, new Set(), new URLSearchParams("q=4E00.png")).total,
      ).toBe(1);
    },
  );
  it.each(["pageSize=31", "page=0", "q=a&q=b", "status=no", "sort=no"])(
    "rejects invalid pagination %s",
    (query) =>
      expect(() =>
        demandPage(emptyDemand(), new Set(), new URLSearchParams(query)),
      ).toThrow(),
  );
  it("exports Excel-friendly CSV with escaped quotes and formula protection", () => {
    const csv = csvDocument([
      ["中文字", "檔名"],
      ["愛", "611B_alt.png"],
      ["=SUM(1)", 'a"b,c\nx'],
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"\'=SUM(1)"');
    expect(csv).toContain('"a""b,c\nx"');
    expect(csv).toContain("\r\n");
  });
});
const snapshot: GlyphSnapshot = {
  glyphs: [
    {
      key: "611B_alt.png",
      filename: "611B_alt.png",
      character: "愛",
      unicode: "611B",
      variant: 1,
      url: "https://glyphs.example/611B_alt.png",
      size: 20,
      etag: '"v1"',
      lastModified: null,
    },
  ],
  generatedAt: "now",
  ignoredObjects: 0,
};
function deps() {
  return {
    authorize: vi.fn(),
    origin: () => "https://example.com",
    store: () => memoryStore(),
    snapshot: vi.fn(async () => snapshot),
    limit: vi.fn(),
  };
}
describe("demand APIs over HTTP", () => {
  it("rejects unauthenticated analytics and CSV before reading R2", async () => {
    for (const action of ["list", "csv"] as const) {
      const d = deps();
      d.authorize.mockImplementation(() => {
        throw new CloudStorageError("UNAUTHORIZED", "login", 401);
      });
      const base = await serve(createDemandHandler(action, d));
      expect((await fetch(base)).status).toBe(401);
      expect(d.snapshot).not.toHaveBeenCalled();
    }
  });
  it("rejects other origins and malformed JSON before reading R2", async () => {
    const d = deps(),
      base = await serve(createDemandHandler("record", d));
    expect(
      (
        await fetch(base, {
          method: "POST",
          headers: {
            Origin: "https://bad.example",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ eventId: id, characters: "愛" }),
        })
      ).status,
    ).toBe(403);
    expect(d.snapshot).not.toHaveBeenCalled();
  });
  it("records an action, lists its missing characters and supports dedup over HTTP", async () => {
    const d = deps(),
      store = memoryStore();
    d.store = () => store;
    const base = await serve(createDemandHandler("record", d));
    const send = () =>
      fetch(base + "?view=demand", {
        method: "POST",
        headers: {
          Origin: "https://example.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ eventId: id, characters: "我愛" }),
      });
    expect((await send()).status).toBe(200);
    expect((await (await send()).json()).duplicate).toBe(true);
    const list = await serve(createDemandHandler("list", d));
    const page = await (await fetch(list + "?view=demand")).json();
    expect(page.items[0].character).toBe("我");
    expect(page.items[0].count).toBe(1);
  });
  it("exports ALL glyphs independent of the current list page, including variants", async () => {
    const d = deps(),
      base = await serve(createDemandHandler("csv", d));
    const response = await fetch(base + "?view=csv");
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(await response.text()).toContain("611B_alt.png");
    expect(d.authorize).toHaveBeenCalled();
  });
  it("keeps statistics errors explicit", async () => {
    const d = deps();
    d.store = () => {
      throw new CloudStorageError("ANALYTICS_NOT_CONFIGURED", "configure", 503);
    };
    const base = await serve(createDemandHandler("list", d));
    expect((await fetch(base)).status).toBe(503);
  });
  it("returns only requested characters from a large server-side glyph snapshot", async () => {
    const glyphs = Array.from({ length: 20000 }, (_, i) => {
      const character = String.fromCodePoint(0x4e00 + i),
        unicode = character.codePointAt(0)!.toString(16).toUpperCase();
      return {
        ...snapshot.glyphs[0]!,
        character,
        unicode,
        key: `${unicode}.png`,
        filename: `${unicode}.png`,
      };
    });
    const d = {
      snapshot: vi.fn(async () => ({ ...snapshot, glyphs })),
      health: vi.fn(async () => ({
        ok: true as const,
        service: "r2" as const,
        checkedAt: "now",
      })),
    };
    const base = await serve(createGlyphHandler("index", d));
    const response = await fetch(
      base + "?chars=" + encodeURIComponent("我愛你我"),
    );
    const result = await response.json();
    expect(result.totalCharacters).toBe(3);
    expect(result.entries).toHaveLength(3);
    expect(JSON.stringify(result).length).toBeLessThan(3000);
    const missing = await (
      await fetch(base + "?chars=" + encodeURIComponent("𠮷"))
    ).json();
    expect(missing.entries).toEqual([]);
    expect(
      (await fetch(base + "?chars=" + encodeURIComponent("愛".repeat(101))))
        .status,
    ).toBe(400);
  });
});
it("exports every currently missing demanded character, excluding completed glyphs and retaining counts", async () => {
  const d = deps(),
    storage = memoryStore();
  const { state, etag } = await storage.read();
  for (let index = 0; index < 65; index++)
    state.rows[String.fromCodePoint(0x4e00 + index)] = {
      count: index + 1,
      missingCount: index + 1,
      lastSeen: "2026-11-25T00:00:00.000Z",
    };
  state.rows["愛"] = {
    count: 100,
    missingCount: 10,
    lastSeen: "2026-11-25T00:00:00.000Z",
  };
  await storage.write(state, etag);
  d.store = () => storage;
  const base = await serve(createDemandHandler("csv", d));
  const response = await fetch(base + "?view=csv&scope=missing");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-disposition")).toContain(
    "missing-glyphs.csv",
  );
  const csv = await response.text();
  expect(csv.split("\r\n").filter(Boolean)).toHaveLength(66);
  expect(csv).toContain("4E00.png");
  expect(csv).toContain("4E40.png");
  expect(csv).not.toContain("611B.png");
  expect(csv).toContain('"需求次數"');
});
it.each([
  "scope=all",
  "scope=missing&scope=missing",
  "scope=missing&page=1",
  "scope=missing&q=愛",
])(
  "rejects unsupported CSV filters rather than silently exporting a partial list: %s",
  async (query) => {
    const d = deps(),
      base = await serve(createDemandHandler("csv", d));
    expect((await fetch(base + "?view=csv&" + encodeURI(query))).status).toBe(
      400,
    );
    expect(d.snapshot).not.toHaveBeenCalled();
  },
);
