import { z } from "zod";
import { grantOrder } from "@/lib/ait/orders";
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
      .object({
        code: z.string().min(1).max(2048),
        orderId: z.uuid().transform((id) => id.toLowerCase()),
      })
      .strict()
      .safeParse(json);
    if (!parsed.success)
      throw new AitError(400, "요청 형식이 올바르지 않아요.");
    return Response.json(
      await grantOrder(parsed.data.code, parsed.data.orderId),
    );
  });
}
