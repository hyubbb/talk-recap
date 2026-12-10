import "server-only";
import { createHmac } from "node:crypto";
import { getSupabase } from "@/lib/supabase/server";
import { hashToken, verifyToken } from "@/lib/share/token";
import { productById, type ProductId } from "@/lib/legal/business";
import { aitConfig } from "./config";
import { AitError, unavailable } from "./http";
import { exchangeCode, orderStatus } from "./toss";
import { encryptIdentity } from "./identity";

export const AIT_ORDER_RE =
  /^AIT-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export interface AitOrder {
  id: string;
  plan: ProductId;
  status: string;
  owner_token_hash: string;
  ait_purchaser_hash: string;
  ait_anon_key_encrypted: string;
  ait_sku: string;
  ait_completed_at: string | null;
  used_at: string | null;
  use_expires_at: string | null;
}

export async function readOrder(id: string): Promise<AitOrder | null> {
  const db = getSupabase();
  if (!db) throw unavailable();
  const { data, error } = await db
    .from("orders")
    .select(
      "id,plan,status,owner_token_hash,ait_purchaser_hash,ait_anon_key_encrypted,ait_sku,ait_completed_at,used_at,use_expires_at",
    )
    .eq("id", id)
    .maybeSingle<AitOrder>();
  if (error) throw unavailable();
  return data;
}

export async function verifyPaid(
  orderId: string,
  anonKey: string,
): Promise<{ plan: ProductId; sku: string }> {
  const cfg = aitConfig();
  if (!cfg) throw unavailable();
  const result = await orderStatus(orderId, anonKey);
  if (result.status === "REFUNDED") {
    const db = getSupabase();
    if (!db) throw unavailable();
    const { error } = await db
      .from("orders")
      .update({ status: "refunded" })
      .eq("id", `AIT-${orderId}`)
      .eq("ait_purchaser_hash", hashToken(anonKey));
    if (error) throw unavailable();
    throw orderUnavailable();
  }
  if (result.status !== "PAYMENT_COMPLETED" && result.status !== "PURCHASED")
    throw new AitError(402, "결제가 완료되지 않았어요.");
  const plan =
    result.sku === cfg.products.lite
      ? "lite"
      : result.sku === cfg.products.full
        ? "full"
        : null;
  if (!plan) throw new AitError(402, "분석 상품을 확인하지 못했어요.");
  return { plan, sku: result.sku };
}

export async function grantOrder(code: string, orderId: string) {
  const cfg = aitConfig();
  const db = getSupabase();
  if (!cfg || !db) throw unavailable();
  const anonKey = await exchangeCode(code);
  const { plan, sku } = await verifyPaid(orderId, anonKey);
  const orderNo = `AIT-${orderId}`;
  const secret = createHmac("sha256", cfg.orderSecret)
    .update(
      JSON.stringify(["ait-order-v1", cfg.appName, orderId, anonKey, plan]),
    )
    .digest("hex");
  const now = new Date();
  // ON CONFLICT DO NOTHING: restoration must never reset usage, status, ownership or the analysis clock.
  const { error } = await db.from("orders").upsert(
    {
      id: orderNo,
      plan,
      amount: productById(plan)!.price,
      status: "paid",
      mode: "LIVE",
      pay_method: "AIT_IAP",
      owner_token_hash: hashToken(secret),
      ait_purchaser_hash: hashToken(anonKey),
      ait_anon_key_encrypted: encryptIdentity(anonKey, orderNo),
      ait_sku: sku,
      paid_at: now.toISOString(),
      use_expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
    },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw unavailable();
  const order = await readOrder(orderNo);
  if (
    !order ||
    order.ait_purchaser_hash !== hashToken(anonKey) ||
    order.plan !== plan ||
    order.ait_sku !== sku ||
    !verifyToken(secret, order.owner_token_hash)
  ) {
    throw new AitError(403, "주문 소유자를 확인하지 못했어요.");
  }
  assertUsable(order);
  return { orderNo, secret, plan, started: order.status === "used" };
}

export const orderUnavailable = () =>
  new AitError(
    409,
    "이미 사용했거나 이용 기한이 지난 결제예요.",
    "ORDER_UNAVAILABLE",
  );

export function assertUsable(order: AitOrder): void {
  if (
    (order.status !== "paid" && order.status !== "used") ||
    order.ait_completed_at ||
    !order.use_expires_at ||
    !(new Date(order.use_expires_at).getTime() > Date.now()) ||
    (order.status === "used" &&
      (!order.used_at ||
        !(new Date(order.used_at).getTime() + 3 * 60 * 60 * 1000 > Date.now())))
  )
    throw orderUnavailable();
}
