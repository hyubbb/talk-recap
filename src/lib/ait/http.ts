import "server-only";
import { aitConfig } from "./config";

export class AitError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const unavailable = () =>
  new AitError(503, "결제 분석을 준비 중이에요. 잠시 후 다시 시도해 주세요.");

function allowedOrigin(req: Request): string | null {
  const appName = process.env.AIT_APP_NAME ?? "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(appName)) return null;
  const origin = req.headers.get("origin");
  return origin === `https://${appName}.apps.tossmini.com` ||
    origin === `https://${appName}.private-apps.tossmini.com`
    ? origin
    : null;
}

export function withCors(req: Request, response: Response): Response {
  const origin = allowedOrigin(req);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Vary", "Origin");
  if (origin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    response.headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, X-Order, X-Order-Secret",
    );
  }
  return response;
}

export function preflight(req: Request): Response {
  return withCors(
    req,
    new Response(null, { status: allowedOrigin(req) ? 204 : 403 }),
  );
}

export async function aitRoute(
  req: Request,
  run: () => Promise<Response>,
): Promise<Response> {
  try {
    if (!aitConfig()) throw unavailable();
    if (!allowedOrigin(req))
      throw new AitError(403, "허용되지 않은 요청이에요.");
    return withCors(req, await run());
  } catch (error) {
    const known = error instanceof AitError ? error : unavailable();
    return withCors(
      req,
      Response.json(
        { error: known.message, ...(known.code ? { code: known.code } : {}) },
        { status: known.status },
      ),
    );
  }
}

/** Bound streamed bodies too; Content-Length is supplied by the caller. Never persist request text. */
export async function readBody(req: Request, limit: number): Promise<string> {
  if (
    !req.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    throw new AitError(415, "JSON 형식으로 보내 주세요.");
  }
  if (Number(req.headers.get("content-length")) > limit)
    throw new AitError(413, "요청이 너무 커요.");
  const reader = req.body?.getReader();
  if (!reader) throw new AitError(400, "요청 형식이 올바르지 않아요.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new AitError(413, "요청이 너무 커요.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}
