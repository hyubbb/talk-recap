import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { aitRoute, readBody, AitError, unavailable } from "./http";
import { AIT_MAX_MEMBERS, AIT_MAX_SYNTH_BYTES } from "./limits";
import { getSupabase } from "@/lib/supabase/server";

export interface AitInput {
  index: number;
  total: number;
  hash: string;
}
const requests = new WeakMap<Request, AitInput>();
export const aitInput = (req: Request) => requests.get(req);

/** Reuse the web handlers' schemas, prompts and quote verification after applying the stricter paid boundary. */
export async function analyzeRoute(
  req: Request,
  kind: "chunk" | "synth",
  handler: (req: Request) => Promise<Response>,
) {
  return aitRoute(req, async () => {
    if (!req.headers.get("x-order")?.startsWith("AIT-"))
      throw new AitError(402, "결제 후 분석할 수 있어요.");
    const text = await readBody(
      req,
      kind === "chunk" ? 1_000_000 : AIT_MAX_SYNTH_BYTES,
    );
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AitError(400, "요청 형식이 올바르지 않아요.");
    }
    const parsed = z
      .object({ members: z.array(z.string()).min(1).max(AIT_MAX_MEMBERS) })
      .safeParse(json);
    if (!parsed.success)
      throw new AitError(400, "분석할 멤버는 최대 12명이에요.");
    const forwarded = new Request(req.url, {
      method: "POST",
      headers: req.headers,
      body: text,
    });
    if (kind === "chunk") {
      const input = z
        .object({
          index: z.number().int().min(0).max(2),
          total: z.number().int().min(1).max(3),
          text: z.string(),
          start: z.number(),
          end: z.number(),
          members: z.array(z.string()),
          period: z.string(),
        })
        .safeParse(json);
      if (!input.success || input.data.index >= input.data.total)
        throw new AitError(400, "분석 구간 수가 맞지 않아요.");
      const { index, total } = input.data;
      requests.set(forwarded, {
        index,
        total,
        hash: createHash("sha256")
          .update(JSON.stringify(input.data))
          .digest("hex"),
      });
    } else
      requests.set(forwarded, {
        index: 0,
        total: 0,
        hash: createHash("sha256").update(text).digest("hex"),
      });
    try {
      const response = await handler(forwarded);
      if (kind === "synth" && response.ok) {
        const db = getSupabase();
        if (!db) throw unavailable();
        const { data, error } = await db
          .from("orders")
          .update({ ait_synth_ready_at: new Date().toISOString() })
          .eq("id", req.headers.get("x-order")!)
          .eq("status", "used")
          .is("ait_completed_at", null)
          .select("id")
          .maybeSingle();
        if (error || !data) throw unavailable();
      }
      return response;
    } finally {
      requests.delete(forwarded);
    }
  });
}
