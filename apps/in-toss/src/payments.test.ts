import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  buy: vi.fn(),
  pending: vi.fn(),
  completed: vi.fn(),
  complete: vi.fn(),
  auth: vi.fn(),
  api: vi.fn(),
  save: vi.fn(),
  load: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("@apps-in-toss/web-framework", () => ({
  IAP: {
    createOneTimePurchaseOrder: mocks.buy,
    getPendingOrders: mocks.pending,
    getCompletedOrRefundedOrders: mocks.completed,
    completeProductGrant: mocks.complete,
  },
  User: { createAnonymousKeyAuthCode: mocks.auth },
}));
vi.mock("@/lib/report/storage", () => ({ loadReport: vi.fn(() => null) }));
vi.mock("./config", () => ({
  apiJson: mocks.api,
  api: (path: string) => `http://local.invalid${path}`,
}));
vi.mock("@/lib/pay/pending", () => ({
  savePending: mocks.save,
  loadPending: mocks.load,
  clearPending: mocks.clear,
  orderHeaders: () => ({}),
}));
import {
  markDone,
  paymentError,
  purchase,
  readGrants,
  recoverOrders,
} from "./payments";
const draft = { files: [], groups: [], aliases: {}, range: null };
const grant = {
  orderNo: "fixture-order",
  secret: "fixture-secret",
  plan: "lite",
  started: false,
};
let callbacks: {
  options: {
    processProductGrant: (order: { orderId: string }) => Promise<boolean>;
  };
  onEvent: (event: { type: string }) => Promise<void>;
  onError: (error: unknown) => Promise<void>;
};
let cleanup: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  const memory = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  mocks.auth.mockResolvedValue({ code: "fixture-code" });
  mocks.api.mockImplementation(async (path) =>
    path === "/order/check" ? { ready: true } : grant,
  );
  mocks.save.mockResolvedValue(undefined);
  mocks.clear.mockResolvedValue(undefined);
  mocks.load.mockResolvedValue(null);
  mocks.pending.mockResolvedValue({ orders: [] });
  mocks.completed.mockResolvedValue({ orders: [], hasNext: false });
  mocks.complete.mockResolvedValue(true);
  cleanup = vi.fn();
  mocks.buy.mockImplementation((value) => {
    callbacks = value;
    return cleanup;
  });
});
async function begin() {
  const pending = purchase("fixture-sku", draft);
  await vi.waitFor(() => expect(mocks.buy).toHaveBeenCalled());
  return { pending };
}
describe("native IAP lifecycle", () => {
  it("persists local checkpoint before opening payment, verifies grant and only resolves exact success", async () => {
    const { pending } = await begin();
    expect(mocks.save).toHaveBeenCalledBefore(mocks.buy);
    await callbacks.options.processProductGrant({ orderId: "native-order" });
    expect(mocks.auth).toHaveBeenCalledTimes(2);
    expect(mocks.api).toHaveBeenCalledWith("/order/grant", {
      code: "fixture-code",
      orderId: "native-order",
    });
    expect(mocks.save).toHaveBeenLastCalledWith({
      ...draft,
      orderNo: grant.orderNo,
      secret: grant.secret,
    });
    await callbacks.onEvent({ type: "success" });
    expect(await pending).toMatchObject({ ...grant, orderId: "native-order" });
    expect(cleanup).toHaveBeenCalledOnce();
  });
  it("rejects cancellation without grant or AI and clears temporary data", async () => {
    const { pending } = await begin();
    const rejected = expect(pending).rejects.toMatchObject({
      code: "USER_CANCELED",
    });
    await callbacks.onError({ code: "USER_CANCELED" });
    await rejected;
    expect(mocks.api).not.toHaveBeenCalledWith(
      "/order/grant",
      expect.anything(),
    );
    expect(mocks.clear).toHaveBeenCalledWith("ait:purchase-draft");
    expect(cleanup).toHaveBeenCalledOnce();
  });
  it("settles success even if optional draft cleanup fails", async () => {
    const { pending } = await begin();
    await callbacks.options.processProductGrant({ orderId: "native-order" });
    mocks.clear.mockRejectedValue(new Error("IDB cleanup failed"));
    await callbacks.onEvent({ type: "success" });
    expect(await pending).toMatchObject(grant);
    expect(cleanup).toHaveBeenCalledOnce();
  });
  it("settles cancellation even if optional draft cleanup fails", async () => {
    const { pending } = await begin();
    mocks.clear.mockRejectedValue(new Error("IDB cleanup failed"));
    const rejected = expect(pending).rejects.toMatchObject({
      code: "USER_CANCELED",
    });
    await callbacks.onError({ code: "USER_CANCELED" });
    await rejected;
  });
  it("blocks native payment if server authentication readiness fails", async () => {
    mocks.api.mockRejectedValueOnce(new Error("mTLS not ready"));
    await expect(purchase("fixture-sku", draft)).rejects.toThrow(
      "mTLS not ready",
    );
    expect(mocks.buy).not.toHaveBeenCalled();
  });
  it("blocks payment when durable checkpoint storage fails", async () => {
    mocks.save.mockRejectedValue(new Error("storage full"));
    await expect(purchase("fixture-sku", draft)).rejects.toThrow(
      "storage full",
    );
    expect(mocks.buy).not.toHaveBeenCalled();
  });
  it("keeps the native order and draft after server grant failure then recovers without another payment", async () => {
    const { pending } = await begin();
    const failure = new Error("server unavailable");
    mocks.api.mockRejectedValueOnce(failure);
    await expect(
      callbacks.options.processProductGrant({ orderId: "native-order" }),
    ).rejects.toThrow("server unavailable");
    const rejected = expect(pending).rejects.toThrow("server unavailable");
    await callbacks.onError(failure);
    await rejected;
    expect(localStorage.getItem("ait:purchase-draft:orderId")).toBe(
      "native-order",
    );
    expect(mocks.clear).not.toHaveBeenCalled();
    mocks.pending.mockResolvedValue({ orders: [{ orderId: "native-order" }] });
    mocks.load.mockResolvedValue(draft);
    expect(await recoverOrders()).toMatchObject([
      { ...grant, orderId: "native-order" },
    ]);
    expect(mocks.complete).toHaveBeenCalledWith({
      params: { orderId: "native-order" },
    });
    expect(mocks.buy).toHaveBeenCalledOnce();
  });
  it("restores unused completed orders and pages through purchase history", async () => {
    mocks.completed
      .mockResolvedValueOnce({
        orders: [{ orderId: "old", status: "REFUNDED" }],
        hasNext: true,
        nextKey: "page2",
      })
      .mockResolvedValueOnce({
        orders: [{ orderId: "unused", status: "COMPLETED" }],
        hasNext: false,
      });
    expect(await recoverOrders()).toMatchObject([
      { orderId: "unused", started: false },
    ]);
    expect(mocks.completed).toHaveBeenLastCalledWith({ key: "page2" });
    expect(mocks.buy).not.toHaveBeenCalled();
  });
  it("skips terminal grants and remembers them, preventing repeated server grants", async () => {
    mocks.completed.mockResolvedValue({
      orders: [{ orderId: "used", status: "COMPLETED" }],
      hasNext: false,
    });
    mocks.api.mockRejectedValue(
      Object.assign(new Error("used"), { code: "ORDER_UNAVAILABLE" }),
    );
    expect(await recoverOrders()).toEqual([]);
    expect(await recoverOrders()).toEqual([]);
    expect(mocks.api).toHaveBeenCalledOnce();
  });
  it("does not offer successfully saved reports as unused purchases", async () => {
    mocks.completed.mockResolvedValue({
      orders: [{ orderId: "used", status: "COMPLETED" }],
      hasNext: false,
    });
    await recoverOrders();
    markDone(grant.orderNo);
    expect(readGrants()[0].done).toBe(true);
    expect(await recoverOrders()).toEqual([]);
    expect(mocks.api).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalled();
  });
  it("fails closed when native recovery is unsupported or incomplete", async () => {
    mocks.pending.mockResolvedValue(undefined);
    await expect(recoverOrders()).rejects.toThrow("업데이트");
    mocks.pending.mockResolvedValue({ orders: [{ orderId: "pending" }] });
    mocks.complete.mockResolvedValue(false);
    await expect(recoverOrders()).rejects.toThrow("아직 완료");
  });
  it("shows cancellation as a normal recoverable state", () => {
    expect(paymentError({ code: "USER_CANCELED" })).toContain("취소");
  });
});
