import "server-only";
import { getSupabase } from "@/lib/supabase/server";
import { verifyToken } from "@/lib/share/token";
import { DAY_MS } from "@/lib/legal/business";
import { budgetFor } from "@/lib/pay/usage";
import type { AnalysisUse } from "@/lib/pay/gate";
import {
  AIT_ORDER_RE,
  assertUsable,
  readOrder,
  verifyPaid,
  orderUnavailable,
} from "./orders";
import { aitConfig } from "./config";
import { decryptIdentity } from "./identity";
import { aitInput } from "./analyze";
import { AIT_LIMITS, AIT_RETRY_ALLOWANCE } from "./limits";
import { AitError, unavailable } from "./http";

export async function checkAitPayment(
  req: Request,
  use: AnalysisUse,
): Promise<Response | null> {
  try {
    if (!aitConfig()) throw unavailable();
    const input = aitInput(req);
    if (input === undefined)
      throw new AitError(403, "앱에서 분석을 다시 시작해 주세요.");
    const orderNo = req.headers.get("x-order") ?? "";
    const match = AIT_ORDER_RE.exec(orderNo);
    if (!match) throw new AitError(402, "주문을 찾을 수 없어요.");
    const order = await readOrder(orderNo);
    if (
      !order ||
      !verifyToken(req.headers.get("x-order-secret"), order.owner_token_hash)
    )
      throw new AitError(402, "주문을 찾을 수 없어요.");
    assertUsable(order);
    const paid = await verifyPaid(
      match[1],
      decryptIdentity(order.ait_anon_key_encrypted, orderNo),
    );
    if (paid.plan !== order.plan || paid.sku !== order.ait_sku)
      throw new AitError(402, "분석 상품이 맞지 않아요.");
    const limits = AIT_LIMITS[order.plan];
    const budget = budgetFor(order.plan);
    if (!limits || !budget) throw unavailable();
    if (use.kind === "chunk" && (!input || input.total > limits.maxChunks))
      throw new AitError(413, "결제한 상품의 분석량을 넘었어요.");
    const db = getSupabase();
    if (!db) throw unavailable();
    const day = (ts: number) => Math.floor(ts / DAY_MS) * DAY_MS;
    const { data, error } = await db.rpc("consume_ait_order", {
      p_id: orderNo,
      p_kind: use.kind,
      p_bytes: use.kind === "chunk" ? use.bytes : 0,
      p_from: use.kind === "chunk" ? day(use.start) : 0,
      p_to: use.kind === "chunk" ? day(use.end) : 0,
      p_max_bytes: limits.maxBytes,
      p_max_chunks: limits.maxChunks,
      p_retries: AIT_RETRY_ALLOWANCE,
      p_max_span: budget.maxSpan,
      p_index: input?.index ?? 0,
      p_total: input?.total ?? 0,
      p_hash: input?.hash ?? "",
    });
    if (error) throw unavailable();
    if (data === "unavailable") throw orderUnavailable();
    if (data !== "ok")
      throw new AitError(
        402,
        data === "input"
          ? "처음 분석한 파일로 다시 시도해 주세요."
          : "결제한 분석량이나 재시도 횟수를 넘었어요.",
      );
    return null;
  } catch (error) {
    const known = error instanceof AitError ? error : unavailable();
    return Response.json(
      { error: known.message, ...(known.code ? { code: known.code } : {}) },
      { status: known.status },
    );
  }
}
