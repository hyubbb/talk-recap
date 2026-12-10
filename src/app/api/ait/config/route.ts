import { aitConfig } from "@/lib/ait/config";
import { AIT_LIMITS } from "@/lib/ait/limits";
import { aitRoute, preflight } from "@/lib/ait/http";
import { checkReadiness } from "@/lib/ait/readiness";

export const OPTIONS = preflight;
export async function GET(req: Request) {
  return aitRoute(req, async () => {
    await checkReadiness();
    return Response.json({
      products: aitConfig()!.products,
      limits: AIT_LIMITS,
    });
  });
}
