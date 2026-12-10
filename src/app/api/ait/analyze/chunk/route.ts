import { POST as analyzeChunk } from "@/app/api/analyze/chunk/route";
import { analyzeRoute } from "@/lib/ait/analyze";
import { preflight } from "@/lib/ait/http";

export const maxDuration = 300;
export const OPTIONS = preflight;
export async function POST(req: Request) {
  return analyzeRoute(req, "chunk", analyzeChunk);
}
