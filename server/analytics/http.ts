import type { ServerResponse } from "node:http";
import { requireAdmin, readAdminConfig } from "../admin/auth.js";
import { createMutationLimiter } from "../admin/rateLimit.js";
import {
  failure,
  json,
  readJson,
  requireMethod,
  type ApiRequest,
} from "../admin/request.js";
import { CloudStorageError } from "../errors.js";
import { getCloudGlyphSnapshot } from "../glyphStorage.js";
import { getDemandStore, recordDemand, type DemandStore } from "./store.js";
import { demandCharacters, type DemandList } from "../../shared/glyphDemand.js";
import { csvDocument } from "../../shared/csv.js";
interface Dependencies {
  authorize(request: ApiRequest): unknown;
  origin(): string;
  store(): DemandStore;
  snapshot: typeof getCloudGlyphSnapshot;
  limit(ip: string): void;
}
const perIp = createMutationLimiter(Date.now, 30),
  total = createMutationLimiter(Date.now, 120);
const defaults: Dependencies = {
  authorize: (request) => requireAdmin(request),
  origin: () => readAdminConfig().origin,
  store: getDemandStore,
  snapshot: getCloudGlyphSnapshot,
  limit: (ip) => {
    perIp(ip);
    total("all");
  },
};
export function validateDemandInput(body: Record<string, unknown>) {
  if (
    Object.keys(body).some((key) => !["eventId", "characters"].includes(key)) ||
    typeof body.eventId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      body.eventId,
    ) ||
    typeof body.characters !== "string" ||
    !body.characters ||
    Array.from(body.characters).length > 20 ||
    demandCharacters(body.characters).join("") !== body.characters
  )
    throw new CloudStorageError(
      "INVALID_DEMAND",
      "請提供有效操作編號及 1–20 個不重複中文字。",
      400,
    );
  return { eventId: body.eventId, chars: demandCharacters(body.characters) };
}
function demandRows(
  state: Awaited<ReturnType<DemandStore["read"]>>["state"],
  available: Set<string>,
) {
  return Object.entries(state.rows).map(([character, row]) => {
    const unicode = character.codePointAt(0)!.toString(16).toUpperCase();
    return {
      character,
      unicode,
      filename: `${unicode}.png`,
      ...row,
      available: available.has(character),
    };
  });
}
export function demandPage(
  state: Awaited<ReturnType<DemandStore["read"]>>["state"],
  available: Set<string>,
  params: URLSearchParams,
): DemandList {
  const allowed = ["q", "page", "pageSize", "status", "sort"];
  for (const name of params.keys())
    if (!allowed.includes(name) || params.getAll(name).length !== 1)
      throw new CloudStorageError("INVALID_QUERY", "統計查詢參數不正確。", 400);
  const q = (params.get("q") ?? "").trim(),
    size = params.get("pageSize") ?? "30",
    page = params.get("page") ?? "1",
    status = params.get("status") ?? "missing",
    sort = params.get("sort") ?? "count";
  if (
    q.length > 100 ||
    !["30", "40", "50"].includes(size) ||
    !/^[1-9][0-9]*$/.test(page) ||
    !Number.isSafeInteger(Number(page)) ||
    !["missing", "completed", "all"].includes(status) ||
    !["count", "recent"].includes(sort)
  )
    throw new CloudStorageError("INVALID_QUERY", "統計查詢參數不正確。", 400);
  const rows = demandRows(state, available);
  const search = q.toUpperCase().replace(/^U\+/, "");
  const matched = rows.filter(
    (r) =>
      (status === "all" || (status === "completed") === r.available) &&
      (!q ||
        r.character.includes(q) ||
        r.filename.toUpperCase().includes(search)),
  );
  matched.sort(
    (a, b) =>
      (sort === "count"
        ? b.count - a.count
        : b.lastSeen.localeCompare(a.lastSeen)) ||
      a.character.codePointAt(0)! - b.character.codePointAt(0)!,
  );
  return {
    items: matched.slice(
      (Number(page) - 1) * Number(size),
      Number(page) * Number(size),
    ),
    total: matched.length,
    totalTracked: rows.length,
    missing: rows.filter((r) => !r.available).length,
    completed: rows.filter((r) => r.available).length,
    page: Number(page),
    pageSize: Number(size),
    totalPages: Math.ceil(matched.length / Number(size)),
  };
}
export function createDemandHandler(
  action: "record" | "list" | "csv",
  deps: Dependencies = defaults,
) {
  return async (request: ApiRequest, response: ServerResponse) => {
    try {
      requireMethod(request, response, action === "record" ? "POST" : "GET");
      if (action !== "record") deps.authorize(request);
      const params = new URL(request.url ?? "/", "http://localhost")
        .searchParams;
      if (
        params.getAll("view").length > 1 ||
        (params.has("view") &&
          params.get("view") !== (action === "csv" ? "csv" : "demand"))
      )
        throw new CloudStorageError("INVALID_QUERY", "查詢格式不正確。", 400);
      params.delete("view");
      const missingCsv = action === "csv" && params.get("scope") === "missing";
      if (action === "csv" && params.has("scope")) {
        if (params.getAll("scope").length !== 1 || !missingCsv)
          throw new CloudStorageError(
            "INVALID_QUERY",
            "CSV scope 僅支援 missing。",
            400,
          );
        params.delete("scope");
      }
      if (action !== "list" && params.size)
        throw new CloudStorageError("INVALID_QUERY", "不支援的查詢參數。", 400);
      if (action === "record") {
        if (request.headers.origin !== deps.origin())
          throw new CloudStorageError(
            "INVALID_ORIGIN",
            "請求來源不被允許。",
            403,
          );
        const input = validateDemandInput(await readJson(request, 2048));
        const forwarded =
          request.headers["x-vercel-forwarded-for"] ??
          request.headers["x-forwarded-for"];
        deps.limit(
          typeof forwarded === "string"
            ? forwarded.split(",")[0]!.trim()
            : (request.socket?.remoteAddress ?? "local"),
        );
        const snapshot = await deps.snapshot();
        json(
          response,
          200,
          await recordDemand(
            deps.store(),
            input.eventId,
            input.chars,
            new Set(snapshot.glyphs.map((g) => g.character)),
          ),
        );
      } else if (action === "csv") {
        const snapshot = await deps.snapshot();
        const available = new Set(snapshot.glyphs.map((g) => g.character));
        const missingRows = missingCsv
          ? demandRows((await deps.store().read()).state, available)
              .filter((row) => !row.available)
              .sort(
                (a, b) =>
                  b.count - a.count ||
                  a.character.codePointAt(0)! - b.character.codePointAt(0)!,
              )
          : [];
        const csv = csvDocument(
          missingCsv
            ? [
                [
                  "中文字",
                  "Unicode",
                  "需要建立的檔名",
                  "需求次數",
                  "曾缺字次數",
                  "最近使用",
                ],
                ...missingRows.map((row) => [
                  row.character,
                  row.unicode,
                  row.filename,
                  row.count,
                  row.missingCount,
                  row.lastSeen,
                ]),
              ]
            : [
                [
                  "中文字",
                  "Unicode",
                  "檔名",
                  "版本",
                  "R2 Key",
                  "圖片網址",
                  "大小 bytes",
                  "更新時間",
                ],
                ...snapshot.glyphs.map((g) => [
                  g.character,
                  g.unicode,
                  g.filename,
                  g.variant,
                  g.key,
                  g.url,
                  g.size,
                  g.lastModified,
                ]),
              ],
        );
        if (Buffer.byteLength(csv, "utf8") > 4_000_000)
          throw new CloudStorageError(
            "CSV_TOO_LARGE",
            "字庫 CSV 超過目前回應上限，請管理者調整匯出策略。",
            503,
          );
        response.statusCode = 200;
        response.setHeader("Content-Type", "text/csv; charset=utf-8");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader(
          "Content-Disposition",
          `attachment; filename="${missingCsv ? "missing-glyphs" : "glyph-library"}.csv"`,
        );
        response.end(csv);
      } else {
        // Validate query before touching R2.
        demandPage({ version: 1, rows: {}, events: {} }, new Set(), params);
        const [snapshot, { state }] = await Promise.all([
          deps.snapshot(),
          deps.store().read(),
        ]);
        json(
          response,
          200,
          demandPage(
            state,
            new Set(snapshot.glyphs.map((g) => g.character)),
            params,
          ),
        );
      }
    } catch (error) {
      failure(response, error);
    }
  };
}
