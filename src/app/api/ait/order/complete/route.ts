import { getSupabase } from "@/lib/supabase/server";
import { verifyToken } from "@/lib/share/token";
import { AIT_ORDER_RE, readOrder, orderUnavailable } from "@/lib/ait/orders";
import { aitRoute, preflight, AitError, unavailable } from "@/lib/ait/http";

export const OPTIONS = preflight;
export async function POST(req: Request) {
  return aitRoute(req, async () => {
    const id = req.headers.get("x-order") ?? "";
    if (!AIT_ORDER_RE.test(id))
      throw new AitError(402, "주문을 찾을 수 없어요.");
    const order = await readOrder(id);
    if (
      !order ||
      !verifyToken(req.headers.get("x-order-secret"), order.owner_token_hash)
    )
      throw new AitError(402, "주문을 찾을 수 없어요.");
    const db = getSupabase();
    if (!db) throw unavailable();
    const { data, error } = await db.rpc("complete_ait_order", { p_id: id });
    if (error) throw unavailable();
    if (data !== "ok") throw orderUnavailable();
    return Response.json({ completed: true });
  });
}
