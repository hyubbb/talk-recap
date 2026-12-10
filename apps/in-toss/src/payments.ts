import { IAP, User } from "@apps-in-toss/web-framework";
import { loadReport } from "@/lib/report/storage";
import { api, apiJson } from "./config";
import {
  loadPending,
  savePending,
  clearPending,
  type PendingAnalysis,
  orderHeaders,
} from "@/lib/pay/pending";

export type Grant = {
  orderId: string;
  orderNo: string;
  secret: string;
  plan: "lite" | "full";
  started?: boolean;
  done?: boolean;
  acknowledged?: boolean;
};
export type Draft = Pick<
  PendingAnalysis,
  "files" | "groups" | "aliases" | "range"
>;
export type Catalog = {
  products: { lite: string; full: string };
  limits: Record<"lite" | "full", { maxBytes: number; maxChunks: number }>;
};
const JOURNAL = "talkrecap:ait:orders";
const DRAFT = "ait:purchase-draft";

async function clearDraft() {
  try {
    await clearPending(DRAFT);
    localStorage.removeItem(`${DRAFT}:orderId`);
  } catch {
    /* Keep the checkpoint for the next recovery attempt. */
  }
}

export function readGrants(): Grant[] {
  const raw = localStorage.getItem(JOURNAL);
  return raw ? (JSON.parse(raw) as Grant[]) : [];
}
function remember(grant: Grant) {
  const grants = readGrants().filter((item) => item.orderId !== grant.orderId);
  localStorage.setItem(JOURNAL, JSON.stringify([...grants, grant]));
}
export function markDone(orderNo: string) {
  for (const grant of readGrants())
    if (grant.orderNo === orderNo) remember({ ...grant, done: true });
}
export async function acknowledge(grant: { orderNo: string; secret: string }) {
  const response = await fetch(api("/order/complete"), {
    method: "POST",
    headers: orderHeaders(grant),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok)
    throw new Error(
      "결제 기록을 갱신하지 못했어요. 구매 복구로 다시 확인해 주세요.",
    );
  const saved = readGrants().find((item) => item.orderNo === grant.orderNo);
  if (saved) remember({ ...saved, done: true, acknowledged: true });
}
export async function grantOrder(
  orderId: string,
  draft?: Draft,
): Promise<Grant> {
  const { code } = await User.createAnonymousKeyAuthCode();
  const received = await apiJson<Omit<Grant, "orderId">>("/order/grant", {
    code,
    orderId,
  });
  const grant = { ...received, orderId };
  remember(grant);
  if (draft)
    await savePending({
      ...draft,
      orderNo: grant.orderNo,
      secret: grant.secret,
    });
  return grant;
}

export async function recoverOrders(): Promise<Grant[]> {
  const pending = await IAP.getPendingOrders();
  if (!pending) throw new Error("토스 앱을 최신 버전으로 업데이트해 주세요.");
  const ids = new Set(pending.orders.map((order) => order.orderId));
  // Completed includes successfully granted but not yet used purchases, including a cleared WebView.
  let key: string | undefined;
  let pages = 0;
  do {
    if (++pages > 20)
      throw new Error(
        "구매 내역이 많아 한 번에 복구하지 못했어요. 고객센터로 문의해 주세요.",
      );
    const page = await IAP.getCompletedOrRefundedOrders(
      key ? { key } : undefined,
    );
    if (!page)
      throw new Error(
        "토스 앱을 최신 버전으로 업데이트해 구매 내역을 확인해 주세요.",
      );
    for (const order of page.orders)
      if (order.status === "COMPLETED") ids.add(order.orderId);
    key = page?.hasNext ? (page.nextKey ?? undefined) : undefined;
  } while (key);
  for (const grant of readGrants()) if (!grant.done) ids.add(grant.orderId);
  for (const grant of readGrants()) {
    if (!grant.done || !grant.orderNo || grant.acknowledged) continue;
    await acknowledge(grant).catch(() => {});
  }
  const recovered: Grant[] = [];
  for (const orderId of ids) {
    if (readGrants().find((item) => item.orderId === orderId)?.done) continue;
    try {
      const draft =
        localStorage.getItem(`${DRAFT}:orderId`) === orderId
          ? await loadPending(DRAFT)
          : null;
      const grant = await grantOrder(orderId, draft ?? undefined);
      if (pending.orders.some((order) => order.orderId === orderId)) {
        const completed = await IAP.completeProductGrant({
          params: { orderId },
        });
        if (!completed)
          throw new Error(
            "결제 복구가 아직 완료되지 않았어요. 다시 시도해 주세요.",
          );
      }
      const saved = await loadPending(grant.orderNo);
      if (saved?.reportId && loadReport(saved.reportId)) {
        markDone(grant.orderNo);
        await acknowledge(grant).catch(() => {});
      } else recovered.push(grant);
      if (draft) await clearDraft();
    } catch (error) {
      if ((error as { code?: string }).code === "ORDER_UNAVAILABLE") {
        const known = readGrants().find((grant) => grant.orderId === orderId);
        remember(
          known
            ? { ...known, done: true }
            : { orderId, orderNo: "", secret: "", plan: "lite", done: true },
        );
        continue;
      }
      throw error;
    }
  }
  return recovered;
}

export async function purchase(sku: string, draft: Draft): Promise<Grant> {
  // Fail before opening the payment sheet when this device cannot persist the recovery checkpoint.
  await savePending({ ...draft, orderNo: DRAFT, secret: "" });
  localStorage.setItem(`${DRAFT}:orderId`, "");
  const { code } = await User.createAnonymousKeyAuthCode();
  await apiJson("/order/check", { code });
  let cleanup: (() => void) | undefined;
  try {
    return await new Promise<Grant>((resolve, reject) => {
      let granted: Grant | undefined;
      cleanup = IAP.createOneTimePurchaseOrder({
        options: {
          sku,
          processProductGrant: async ({ orderId }) => {
            localStorage.setItem(`${DRAFT}:orderId`, orderId);
            granted = await grantOrder(orderId, draft);
            return true;
          },
        },
        onEvent: async (event) => {
          if (event.type !== "success") return;
          if (!granted)
            return reject(new Error("결제를 복구한 뒤 이어서 분석해 주세요."));
          await clearDraft();
          resolve(granted);
        },
        onError: async (error) => {
          if (
            (error as { code?: string })?.code === "USER_CANCELED" &&
            !localStorage.getItem(`${DRAFT}:orderId`)
          ) {
            await clearDraft();
          }
          reject(error);
        },
      });
    });
  } finally {
    cleanup?.();
  }
}
export function paymentError(error: unknown): string {
  if ((error as { code?: string })?.code === "USER_CANCELED")
    return "결제를 취소했어요. 무료 통계는 계속 볼 수 있어요.";
  if (
    error instanceof TypeError ||
    (error as { code?: string })?.code === "NETWORK_ERROR"
  )
    return "연결을 확인하고 구매 복구를 다시 눌러 주세요.";
  return error instanceof Error
    ? error.message
    : "결제를 확인하지 못했어요. 구매 복구로 확인해 주세요.";
}
