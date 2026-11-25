import { afterEach, expect, it, vi } from "vitest";
const send = vi.hoisted(() => vi.fn());
vi.mock("../server/r2", () => ({
  readR2Config: () => ({ bucket: "public-glyphs" }),
  createR2Client: () => ({ send }),
}));
afterEach(() => {
  send.mockReset();
  vi.resetModules();
  vi.unstubAllEnvs();
});
async function store() {
  vi.stubEnv("R2_ANALYTICS_BUCKET_NAME", "private-analytics");
  return (await import("../server/analytics/store")).getDemandStore();
}
it("treats a missing object as a new counter but not a missing bucket as an empty history", async () => {
  const storage = await store();
  send.mockRejectedValueOnce(
    Object.assign(new Error("object missing"), {
      name: "NoSuchKey",
      $metadata: { httpStatusCode: 404 },
    }),
  );
  expect((await storage.read()).state.rows).toEqual({});
  send.mockRejectedValueOnce(
    Object.assign(new Error("bucket missing"), {
      name: "NoSuchBucket",
      $metadata: { httpStatusCode: 404 },
    }),
  );
  await expect(storage.read()).rejects.toMatchObject({
    code: "ANALYTICS_UNAVAILABLE",
  });
});
it("writes only into the private bucket with conditional creation and ETag updates", async () => {
  const storage = await store(),
    state = { version: 1 as const, rows: {}, events: {} };
  send.mockResolvedValue({});
  await storage.write(state);
  await storage.write(state, '"revision"');
  expect(send.mock.calls[0]![0].input).toMatchObject({
    Bucket: "private-analytics",
    Key: "demand/v1.json",
    IfNoneMatch: "*",
  });
  expect(send.mock.calls[1]![0].input).toMatchObject({
    Bucket: "private-analytics",
    IfMatch: '"revision"',
  });
});
it("does not replace an invalid object and reports conditional write conflicts", async () => {
  const storage = await store();
  send.mockResolvedValueOnce({
    ETag: '"v1"',
    Body: (async function* () {
      yield Buffer.from('{"version":0}');
    })(),
  });
  await expect(storage.read()).rejects.toMatchObject({
    code: "ANALYTICS_UNAVAILABLE",
  });
  send.mockRejectedValueOnce(
    Object.assign(new Error("changed"), { $metadata: { httpStatusCode: 412 } }),
  );
  await expect(
    storage.write({ version: 1, rows: {}, events: {} }, '"v1"'),
  ).rejects.toMatchObject({ code: "ANALYTICS_CONFLICT" });
});
