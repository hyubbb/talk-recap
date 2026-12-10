import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(),
  status: "PAYMENT_COMPLETED",
  matched: true as boolean | undefined,
  sku: "sku-lite",
  anon: "fictional-purchaser",
  rpc: vi.fn(),
  failExchange: false,
  networkError: false,
  hung: false,
  dbError: false,
  calls: [] as {
    path: string;
    headers: Record<string, unknown>;
    cert: string;
    key: string;
    rejectUnauthorized: boolean;
    body: string;
  }[],
}));
vi.mock("server-only", () => ({}));
vi.mock("node:https", () => ({
  request: (
    options: Record<string, unknown>,
    callback: (response: EventEmitter & { statusCode: number }) => void,
  ) => {
    const req = new EventEmitter() as EventEmitter & {
      end: (body: string) => void;
      destroy: (error: Error) => void;
    };
    req.destroy = (error) => {
      req.emit("error", error);
      req.emit("close");
    };
    req.end = (body) => {
      state.calls.push({ ...options, body } as (typeof state.calls)[number]);
      if (state.hung) return;
      queueMicrotask(() => {
        if (state.networkError) return req.destroy(new Error("offline"));
        const response = Object.assign(new EventEmitter(), { statusCode: 200 });
        callback(response);
        const success = String(options.path).endsWith("exchange")
          ? { anonKey: state.anon }
          : {
              orderId: JSON.parse(body).orderId,
              sku: state.sku,
              status: state.status,
              purchaserMatched: state.matched,
            };
        response.emit(
          "data",
          Buffer.from(
            JSON.stringify({
              resultType: state.failExchange ? "FAIL" : "SUCCESS",
              success,
            }),
          ),
        );
        response.emit("end");
        req.emit("close");
      });
    };
    return req;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabase: () => ({
    rpc: state.rpc,
    from: () => {
      let patch: Record<string, unknown> | undefined;
      const filters: [string, unknown][] = [];
      const query = {
        select: () => query,
        limit: () => query,
        eq: (key: string, value: unknown) => {
          filters.push([key, value]);
          return query;
        },
        is: (key: string, value: unknown) => {
          filters.push([key, value]);
          return query;
        },
        update: (value: Record<string, unknown>) => {
          patch = value;
          return query;
        },
        upsert: async (
          value: Record<string, unknown>,
          options: { ignoreDuplicates: boolean },
        ) => {
          if (!options.ignoreDuplicates)
            throw new Error("must not overwrite grants");
          if (!state.rows.has(String(value.id)))
            state.rows.set(String(value.id), {
              ...value,
              used_at: null,
              ait_completed_at: null,
              chunk_bytes: 0,
            });
          return { error: state.dbError ? { code: "DB_DOWN" } : null };
        },
        maybeSingle: async () => result(),
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve(result()).then(resolve),
      };
      const result = () => {
        const row = [...state.rows.values()].find((row) =>
          filters.every(([key, value]) => row[key] === value),
        );
        if (row && patch) Object.assign(row, patch);
        return {
          data: row ? { ...row } : null,
          error: state.dbError ? { code: "DB_DOWN" } : null,
        };
      };
      return query;
    },
  }),
}));

import { POST as grant } from "../../app/api/ait/order/grant/route";
import { GET as config } from "../../app/api/ait/config/route";
import { POST as complete } from "../../app/api/ait/order/complete/route";
import { POST as chunkRoute } from "../../app/api/ait/analyze/chunk/route";
import { POST as check } from "../../app/api/ait/order/check/route";
import { preflight } from "./http";
import { analyzeRoute } from "./analyze";
import { checkAnalysisPayment } from "../pay/gate";
import { decryptIdentity } from "./identity";
import { tossRequest } from "./toss";

const ORDER_ID = "0198c000-68c3-7d2b-8000-2c00000005ec";
const ORIGIN = "https://talk-recap.apps.tossmini.com";
const req = (
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(`https://example.test/api/ait/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const grantReq = () =>
  req("order/grant", { code: "single-use-code", orderId: ORDER_ID });
const validChunk = {
  index: 0,
  total: 1,
  period: "12/1",
  members: ["도토리"],
  text: "12/1 12:00 도토리: 안녕",
  start: Date.UTC(2026, 11, 1),
  end: Date.UTC(2026, 11, 1),
};
const fixtureDir = mkdtempSync(join(tmpdir(), "ait-test-cert-"));
let cert: string;
let key: string;
try {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-keyout",
      join(fixtureDir, "key.pem"),
      "-out",
      join(fixtureDir, "cert.pem"),
      "-days",
      "1",
      "-nodes",
      "-subj",
      "/CN=fictional-test-only",
    ],
    { stdio: "ignore" },
  );
  cert = readFileSync(join(fixtureDir, "cert.pem"), "utf8");
  key = readFileSync(join(fixtureDir, "key.pem"), "utf8");
} finally {
  rmSync(fixtureDir, { recursive: true, force: true });
}

beforeEach(() => {
  for (const [key, value] of Object.entries({
    AIT_APP_NAME: "talk-recap",
    AIT_LITE_SKU: "sku-lite",
    AIT_FULL_SKU: "sku-full",
    AIT_MTLS_CERT: "test-certificate",
    AIT_MTLS_KEY: "test-key",
    AIT_ORDER_SECRET: "fictional-test-secret-at-least-32-characters",
    OPENAI_API_KEY: "test-only",
    LLM_PROVIDER: "openai",
    SUPABASE_URL: "https://database.invalid",
    SUPABASE_SECRET_KEY: "test-only",
    PAYMENT_REQUIRED: "1",
  }))
    vi.stubEnv(key, value);
  vi.stubEnv("AIT_MTLS_CERT", cert);
  vi.stubEnv("AIT_MTLS_KEY", key);
  state.rows.clear();
  state.calls.length = 0;
  state.status = "PAYMENT_COMPLETED";
  state.matched = true;
  state.sku = "sku-lite";
  state.anon = "fictional-purchaser";
  state.failExchange = false;
  state.networkError = false;
  state.hung = false;
  state.dbError = false;
  state.rpc
    .mockReset()
    .mockImplementation(async (name: string) => ({
      data: name === "ait_ready" ? true : "ok",
      error: null,
    }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Apps-in-Toss paid server boundary", () => {
  it("publishes exact product/limit config with only production and QR CORS", async () => {
    const response = await config(req("config"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      products: { lite: "sku-lite", full: "sku-full" },
      limits: {
        lite: { maxBytes: 300000, maxChunks: 2 },
        full: { maxBytes: 700000, maxChunks: 3 },
      },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(
      preflight(
        req("config", undefined, {
          origin: "https://talk-recap.private-apps.tossmini.com",
        }),
      ).status,
    ).toBe(204);
    for (const origin of [
      "null",
      "https://evil.apps.tossmini.com",
      "https://talk-recap.apps.tossmini.com.evil.test",
      "http://localhost:5173",
    ]) {
      const denied = await config(req("config", undefined, { origin }));
      expect(denied.status).toBe(403);
      expect(denied.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it.each([
    "AIT_APP_NAME",
    "AIT_LITE_SKU",
    "AIT_FULL_SKU",
    "AIT_MTLS_CERT",
    "AIT_MTLS_KEY",
    "AIT_ORDER_SECRET",
    "OPENAI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "PAYMENT_REQUIRED",
  ])("fails closed when %s is missing", async (name) => {
    vi.stubEnv(name, "");
    expect((await config(req("config"))).status).toBe(503);
    expect((await grant(grantReq())).status).toBe(503);
    expect(state.calls).toHaveLength(0);
  });

  it.each(["PAYMENT_COMPLETED", "PURCHASED"])(
    "grants %s after one-time-code exchange and authenticated order lookup",
    async (status) => {
      state.status = status;
      const response = await grant(grantReq());
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(result).toMatchObject({
        orderNo: `AIT-${ORDER_ID}`,
        plan: "lite",
        started: false,
      });
      expect(result.secret).toMatch(/^[0-9a-f]{64}$/);
      expect(state.calls[0].path).toBe(
        "/api-partner/v1/apps-in-toss/users/anon-key/exchange",
      );
      expect(JSON.parse(state.calls[0].body)).toEqual({
        code: "single-use-code",
      });
      expect(state.calls[1].headers["x-anon-key"]).toBe(state.anon);
      expect(state.calls[1].rejectUnauthorized).toBe(true);
      expect(state.calls[1].cert).toBe(cert);
      expect(state.calls[1].key).toBe(key);
      const stored = state.rows.get(result.orderNo)!;
      expect(JSON.stringify(stored)).not.toContain(state.anon);
      expect(
        decryptIdentity(String(stored.ait_anon_key_encrypted), result.orderNo),
      ).toBe(state.anon);
      expect(() =>
        decryptIdentity(
          String(stored.ait_anon_key_encrypted),
          "AIT-other-order",
        ),
      ).toThrow();
    },
  );

  it.each([
    "FAILED",
    "ORDER_IN_PROGRESS",
    "NOT_FOUND",
    "MINIAPP_MISMATCH",
    "ERROR",
    "COMPLETED",
  ])("rejects non-paid status %s", async (status) => {
    state.status = status;
    expect((await grant(grantReq())).status).toBe(402);
    expect(state.rows.size).toBe(0);
  });
  it("rejects refunds, absent/mismatched purchaser, unknown SKU and claimed anonymous keys", async () => {
    state.status = "REFUNDED";
    expect((await grant(grantReq())).status).toBe(409);
    state.status = "PURCHASED";
    state.matched = false;
    expect((await grant(grantReq())).status).toBe(403);
    state.matched = undefined;
    expect((await grant(grantReq())).status).toBe(503);
    state.matched = true;
    state.sku = "other-product";
    expect((await grant(grantReq())).status).toBe(402);
    expect(
      (
        await grant(
          req("order/grant", {
            code: "code",
            orderId: ORDER_ID,
            anonKey: "claimed",
          }),
        )
      ).status,
    ).toBe(400);
    expect(state.rows.size).toBe(0);
  });
  it("restores idempotently without resetting used status, budget or credential", async () => {
    const first = await (await grant(grantReq())).json();
    const row = state.rows.get(first.orderNo)!;
    Object.assign(row, {
      status: "used",
      used_at: new Date().toISOString(),
      chunk_bytes: 12345,
      synth_calls: 1,
    });
    const second = await (await grant(grantReq())).json();
    expect(second).toEqual({ ...first, started: true });
    expect(row.chunk_bytes).toBe(12345);
    expect(row.synth_calls).toBe(1);
    state.anon = "different-purchaser";
    expect((await grant(grantReq())).status).toBe(403);
    expect(row.owner_token_hash).toBe(
      state.rows.get(first.orderNo)!.owner_token_hash,
    );
  });
  it("rejects completed and expired grants without resetting them", async () => {
    const first = await (await grant(grantReq())).json();
    const row = state.rows.get(first.orderNo)!;
    Object.assign(row, {
      status: "used",
      used_at: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    });
    let response = await grant(grantReq());
    expect(response.status).toBe(409);
    expect(await response.json()).toHaveProperty("code", "ORDER_UNAVAILABLE");
    Object.assign(row, {
      used_at: new Date().toISOString(),
      ait_completed_at: new Date().toISOString(),
    });
    response = await grant(grantReq());
    expect(response.status).toBe(409);
  });
  it("fails closed on exchange, network, or database failure", async () => {
    state.failExchange = true;
    expect((await grant(grantReq())).status).toBe(401);
    state.failExchange = false;
    state.networkError = true;
    expect((await grant(grantReq())).status).toBe(503);
    state.networkError = false;
    state.dbError = true;
    expect((await grant(grantReq())).status).toBe(503);
  });
  it("terminates a stalled official API request at its wall-clock deadline", async () => {
    vi.useFakeTimers();
    state.hung = true;
    const pending = tossRequest(
      "/api-partner/v1/apps-in-toss/users/anon-key/exchange",
      { code: "unused" },
    );
    const rejected = expect(pending).rejects.toMatchObject({ status: 503 });
    await vi.advanceTimersByTimeAsync(10000);
    await rejected;
  });
  it("blocks malformed certificates and missing deployed SQL before payment", async () => {
    vi.stubEnv("AIT_MTLS_CERT", "invalid-pem");
    expect((await config(req("config"))).status).toBe(503);
    vi.stubEnv("AIT_MTLS_CERT", cert);
    state.dbError = true;
    expect((await config(req("config"))).status).toBe(503);
    state.dbError = false;
    state.rpc.mockResolvedValueOnce({ data: false, error: null });
    expect((await config(req("config"))).status).toBe(503);
    expect((await check(req("order/check", { code: "new-code" }))).status).toBe(
      200,
    );
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0].path).toContain("anon-key/exchange");
    expect(state.rows.size).toBe(0);
  });
  it("blocks mock, unpaid analysis and legacy-route bypass", async () => {
    expect((await chunkRoute(req("analyze/chunk", validChunk))).status).toBe(
      402,
    );
    vi.stubEnv("LLM_PROVIDER", "mock");
    expect((await chunkRoute(req("analyze/chunk", validChunk))).status).toBe(
      503,
    );
    vi.stubEnv("LLM_PROVIDER", "openai");
    const issued = await (await grant(grantReq())).json();
    const bypass = await checkAnalysisPayment(
      req("analyze/chunk", validChunk, {
        "x-order": issued.orderNo,
        "x-order-secret": issued.secret,
      }),
      { kind: "synth" },
    );
    expect(bypass?.status).toBe(403);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("rechecks refunds and uses the atomic budget with bounded retries", async () => {
    const issued = await (await grant(grantReq())).json();
    const headers = {
      "x-order": issued.orderNo,
      "x-order-secret": issued.secret,
    };
    const invoke = () =>
      analyzeRoute(
        req("analyze/chunk", validChunk, headers),
        "chunk",
        async (request) =>
          (await checkAnalysisPayment(request, {
            kind: "chunk",
            bytes: Buffer.byteLength(validChunk.text),
            start: validChunk.start,
            end: validChunk.end,
          })) ?? Response.json({ notes: [] }),
      );
    expect((await invoke()).status).toBe(200);
    expect(state.rpc).toHaveBeenLastCalledWith(
      "consume_ait_order",
      expect.objectContaining({
        p_max_bytes: 300000,
        p_max_chunks: 2,
        p_retries: 3,
        p_total: 1,
        p_index: 0,
      }),
    );
    state.rpc.mockResolvedValueOnce({ data: "bytes", error: null });
    expect((await invoke()).status).toBe(402);
    state.rpc.mockResolvedValueOnce({ data: null, error: { code: "DB_DOWN" } });
    expect((await invoke()).status).toBe(503);
    state.status = "REFUNDED";
    expect((await invoke()).status).toBe(409);
    expect(state.rows.get(issued.orderNo)!.status).toBe("refunded");
  });
  it("bounds members and streamed body size before upstream calls", async () => {
    const issued = await (await grant(grantReq())).json();
    const headers = {
      "x-order": issued.orderNo,
      "x-order-secret": issued.secret,
    };
    expect(
      (
        await chunkRoute(
          req(
            "analyze/chunk",
            { ...validChunk, members: Array(13).fill("도토리") },
            headers,
          ),
        )
      ).status,
    ).toBe(400);
    const handler = vi.fn();
    expect(
      (
        await analyzeRoute(
          req(
            "analyze/synthesize",
            { members: ["도토리"], notes: "x".repeat(200000) },
            headers,
          ),
          "synth",
          handler,
        )
      ).status,
    ).toBe(413);
    expect(handler).not.toHaveBeenCalled();
  });
  it("completion requires the credential and succeeds idempotently through the atomic RPC", async () => {
    const issued = await (await grant(grantReq())).json();
    expect(
      (
        await complete(
          req(
            "order/complete",
            {},
            { "x-order": issued.orderNo, "x-order-secret": "wrong" },
          ),
        )
      ).status,
    ).toBe(402);
    for (let i = 0; i < 2; i++)
      expect(
        (
          await complete(
            req(
              "order/complete",
              {},
              { "x-order": issued.orderNo, "x-order-secret": issued.secret },
            ),
          )
        ).status,
      ).toBe(200);
    expect(state.rpc).toHaveBeenLastCalledWith("complete_ait_order", {
      p_id: issued.orderNo,
    });
  });
});
