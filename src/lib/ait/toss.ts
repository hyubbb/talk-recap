import "server-only";
import { request } from "node:https";
import { z } from "zod";
import { aitConfig } from "./config";
import { AitError, unavailable } from "./http";

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 64_000;

/** Fixed official host, verified TLS and a client certificate. No redirects or caller-controlled URLs. */
export async function tossRequest(
  path: string,
  body: object,
  anonKey?: string,
): Promise<unknown> {
  const cfg = aitConfig();
  if (!cfg) throw unavailable();
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: "apps-in-toss-api.toss.im",
        port: 443,
        path,
        method: "POST",
        cert: cfg.cert,
        key: cfg.key,
        rejectUnauthorized: true,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...(anonKey ? { "x-anon-key": anonKey } : {}),
        },
      },
      (res) => {
        const parts: Buffer[] = [];
        let bytes = 0;
        res.on("data", (part: Buffer) => {
          bytes += part.length;
          if (bytes > MAX_RESPONSE_BYTES) req.destroy(unavailable());
          else parts.push(part);
        });
        res.on("error", () => reject(unavailable()));
        res.on("end", () => {
          if (res.statusCode !== 200 || bytes > MAX_RESPONSE_BYTES)
            return reject(unavailable());
          try {
            resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
          } catch {
            reject(unavailable());
          }
        });
      },
    );
    // A wall-clock deadline also bounds DNS, TCP and TLS setup, not only socket inactivity.
    const timer = setTimeout(() => req.destroy(unavailable()), TIMEOUT_MS);
    req.on("close", () => clearTimeout(timer));
    req.on("error", () => reject(unavailable()));
    req.end(payload);
  });
}

export async function exchangeCode(code: string): Promise<string> {
  const response = await tossRequest(
    "/api-partner/v1/apps-in-toss/users/anon-key/exchange",
    { code },
  );
  const result = z
    .object({
      resultType: z.literal("SUCCESS"),
      success: z.object({
        anonKey: z
          .string()
          .min(1)
          .max(512)
          .regex(/^[\x21-\x7e]+$/),
      }),
    })
    .safeParse(response);
  if (!result.success)
    throw new AitError(401, "사용자 인증을 다시 시도해 주세요.");
  return result.data.success.anonKey;
}

export async function orderStatus(orderId: string, anonKey: string) {
  const response = await tossRequest(
    "/api-partner/v1/apps-in-toss/order/get-order-status",
    { orderId },
    anonKey,
  );
  const parsed = z
    .object({
      resultType: z.literal("SUCCESS"),
      success: z.object({
        orderId: z.string(),
        sku: z.string(),
        status: z.string(),
        purchaserMatched: z.boolean(),
      }),
    })
    .safeParse(response);
  if (!parsed.success) throw unavailable();
  const status = parsed.data.success;
  if (
    status.orderId.toLowerCase() !== orderId ||
    status.purchaserMatched !== true
  ) {
    throw new AitError(403, "구매한 사용자를 확인하지 못했어요.");
  }
  return status;
}
