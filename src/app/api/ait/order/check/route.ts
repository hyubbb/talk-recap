import { z } from "zod";
import { exchangeCode } from "@/lib/ait/toss";
import { checkReadiness } from "@/lib/ait/readiness";
import { aitRoute, preflight, readBody, AitError } from "@/lib/ait/http";

export const OPTIONS = preflight;
export async function POST(req: Request) {
  return aitRoute(req, async () => {
    const raw = await readBody(req, 4096);
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new AitError(400, "요청 형식이 올바르지 않아요.");
    }
    const parsed = z
      .object({ code: z.string().min(1).max(2048) })
      .strict()
      .safeParse(json);
    if (!parsed.success)
      throw new AitError(400, "요청 형식이 올바르지 않아요.");
    await checkReadiness();
    await exchangeCode(parsed.data.code);
    return Response.json({ ready: true });
  });
}
