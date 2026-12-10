import { POST as synthesize } from "@/app/api/analyze/synthesize/route";
import { analyzeRoute } from "@/lib/ait/analyze";
import { preflight } from "@/lib/ait/http";

export const maxDuration = 300;
export const OPTIONS = preflight;
export async function POST(req: Request) {
  return analyzeRoute(req, "synth", synthesize);
}
