import { useEffect, useRef, useState } from "react";
import { useAtom, useAtomValue, useStore, useSetAtom } from "jotai";
import { useQuery } from "@tanstack/react-query";
import { IAP } from "@apps-in-toss/web-framework";
import { Dropzone } from "@/components/upload/Dropzone";
import { RangePicker } from "@/components/upload/RangePicker";
import { MemberEditor } from "@/components/upload/MemberEditor";
import { StatsPreview } from "@/components/upload/StatsPreview";
import { AiTeaser } from "@/components/upload/AiTeaser";
import { AnalysisOverlay } from "@/components/analysis/AnalysisOverlay";
import { useAnalyzeWorker } from "@/hooks/useAnalyzeWorker";
import { useRunAnalysis } from "@/hooks/useRunAnalysis";
import { analysisAtom } from "@/state/analysis";
import {
  aliasesAtom,
  consentAtom,
  groupsAtom,
  metaAtom,
  phaseAtom,
  rangeAtom,
  chunksAtom,
} from "@/state/upload";
import { loadPending, savePending } from "@/lib/pay/pending";
import { productById, productForDays, spanDays } from "@/lib/legal/business";
import { api, apiJson } from "./config";
import {
  markDone,
  acknowledge,
  purchase,
  recoverOrders,
  paymentError,
  type Grant,
  type Catalog,
  type Draft,
} from "./payments";
import { validatePreflight } from "./preflight";
import Link, { navigate, lockNavigation } from "./Link";

export function Upload() {
  const store = useStore();
  const setMeta = useSetAtom(metaAtom);
  const setGroups = useSetAtom(groupsAtom);
  const setAliases = useSetAtom(aliasesAtom);
  const setRange = useSetAtom(rangeAtom);
  const worker = useAnalyzeWorker();
  const phase = useAtomValue(phaseAtom);
  const meta = useAtomValue(metaAtom);
  const range = useAtomValue(rangeAtom);
  const groups = useAtomValue(groupsAtom);
  const chunks = useAtomValue(chunksAtom);
  const [consent, setConsent] = useAtom(consentAtom);
  const files = useRef<File[]>([]);
  const [active, setActive] = useState<Grant | null>(null);
  const restore = useRef<{ grant: Grant; draft: Draft } | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [bound, setBound] = useState(false);
  const run = useRunAnalysis(
    worker.chunkTexts,
    worker.contexts,
    api("/analyze"),
    async (order) => {
      markDone(order.orderNo);
      await acknowledge(order);
    },
  );
  const analysis = useAtomValue(analysisAtom);
  const catalog = useQuery({
    queryKey: ["ait-products"],
    retry: false,
    queryFn: async () => {
      const [config, products] = await Promise.all([
        apiJson<Catalog>("/config"),
        IAP.getProductItemList(),
      ]);
      if (!products)
        throw new Error("최신 토스 앱에서 결제 상품을 확인해 주세요.");
      return { config, products: products.products };
    },
  });
  const span = range ?? (meta ? { from: meta.firstTs, to: meta.lastTs } : null);
  const days = span ? spanDays(span.from, span.to) : 0;
  const product =
    bound && active ? productById(active.plan) : productForDays(days);
  const item =
    product &&
    catalog.data?.products.find(
      (item) => item.sku === catalog.data.config.products[product.id],
    );
  const running = run.isPending || analysis.kind === "running";
  const limits = product
    ? (catalog.data?.config.limits?.[product.id] as
        | { maxBytes: number; maxChunks: number }
        | undefined)
    : undefined;
  const bytes = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
  const tooLarge =
    !product ||
    Boolean(
      limits && (chunks.length > limits.maxChunks || bytes > limits.maxBytes),
    ) ||
    groups.filter((group) => !group.isBot).length > 12;

  async function recover() {
    setBusy(true);
    setError("");
    setNotice("");
    setRecoveryReady(false);
    try {
      const recovered = await recoverOrders();
      setGrants(recovered);
      setRecoveryReady(true);
      setNotice(
        recovered.length
          ? `사용할 수 있는 구매 ${recovered.length}건을 찾았어요.`
          : "이어갈 구매가 없어요.",
      );
    } catch (error) {
      setError(paymentError(error));
    } finally {
      setBusy(false);
    }
  }
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    store.set(analysisAtom, { kind: "idle" });
    store.set(phaseAtom, { kind: "idle" });
    setMeta(null);
    setConsent(false);
    void recover();
    // Recovery is tied to entering the screen, not changes to worker callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (analysis.kind === "done") {
      lockNavigation(false);
      navigate(`/r/${analysis.reportId}`, true);
    }
  }, [analysis]);
  useEffect(() => {
    if (phase.kind !== "ready" || !restore.current) return;
    const { draft } = restore.current;
    restore.current = null;
    setGroups(draft.groups);
    setAliases(draft.aliases);
    setRange(draft.range);
    worker.recompute(draft.groups, draft.aliases, draft.range);
    setBound(true);
  }, [phase, store, worker, setAliases, setGroups, setRange]);
  useEffect(() => {
    lockNavigation(busy || running);
    return () => lockNavigation(false);
  }, [busy, running]);
  const draft = (): Draft => ({
    files: files.current,
    groups: store.get(groupsAtom),
    aliases: store.get(aliasesAtom),
    range: store.get(rangeAtom),
  });
  async function bindGrant(grant: Grant) {
    setError("");
    const pending = await loadPending(grant.orderNo);
    if (pending?.reportId) return navigate(`/r/${pending.reportId}`);
    if (pending?.files.length) {
      setActive(grant);
      restore.current = { grant, draft: pending };
      files.current = pending.files;
      worker.parse(pending.files, pending.aliases);
      setConsent(true);
      setConfirmed(true);
      setNotice(
        "결제할 때의 대화와 설정을 불러왔어요. 이어서 분석을 눌러 주세요.",
      );
      return;
    }
    if (grant.started) {
      setError(
        "이미 시작한 분석의 대화가 이 기기에 없어요. 다시 결제하지 말고 고객센터에 주문번호를 알려 주세요.",
      );
      return;
    }
    if (phase.kind !== "ready" || !files.current.length) {
      setError(
        "먼저 분석할 대화 파일을 올려 주세요. 이 구매를 그대로 사용할 수 있어요.",
      );
      return;
    }
    if (!product || (grant.plan === "lite" && product.id === "full")) {
      setError("구매한 상품에 맞게 100일 이내로 기간을 줄여 주세요.");
      return;
    }
    setActive(grant);
    setBound(true);
    setNotice("기존 구매로 분석해요. 다시 결제하지 않아요.");
    await savePending({
      ...draft(),
      orderNo: grant.orderNo,
      secret: grant.secret,
    });
  }
  async function start() {
    if (
      !consent ||
      !confirmed ||
      !files.current.length ||
      tooLarge ||
      busy ||
      running
    )
      return;
    setBusy(true);
    setError("");
    try {
      // Check exact masked payload before any charge, since displayed chunk metadata can lag edits.
      const currentGroups = store
        .get(groupsAtom)
        .map((group) => ({
          ...group,
          displayName: group.displayName.trim() || group.names[0],
        }));
      const snapshot = await worker.chunkTexts({
        groups: currentGroups,
        aliases: store.get(aliasesAtom),
        range: store.get(rangeAtom),
      });
      if (!limits || !product)
        throw new Error("상품 정보를 먼저 확인해 주세요.");
      validatePreflight(snapshot, currentGroups, limits, product.days);
      let grant = active;
      if (!grant) {
        if (!item || !recoveryReady)
          throw new Error("상품과 이전 구매 확인을 먼저 완료해 주세요.");
        const recovered = await recoverOrders();
        setGrants(recovered);
        if (recovered.length)
          throw new Error(
            "이전에 구매한 분석이 있어요. 아래 구매 이어가기를 눌러 주세요.",
          );
        grant = await purchase(item.sku, draft());
        setActive(grant);
        setBound(true);
      }
      if (!grant.started)
        await savePending({
          ...draft(),
          orderNo: grant.orderNo,
          secret: grant.secret,
        });
      run.mutate(grant);
    } catch (error) {
      setError(paymentError(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-[560px] px-5 pb-12">
      <header className="flex justify-between py-5">
        <Link href="/">Talk Recap</Link>
        <Link href="/info" className="text-sm text-haze">
          이용 안내
        </Link>
      </header>
      <h1 className="mt-3 text-[28px] font-extrabold">우리 방 대화 올리기</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-haze">
        무료 통계는 기기에서 바로 계산해요. AI 분석은 아래에서 상품과 가격을
        확인한 뒤 결제해요.
      </p>
      <div className="mt-6">
        <Dropzone
          busy={busy || running || bound || phase.kind === "working"}
          onFiles={(next) => {
            files.current = next;
            setConsent(false);
            setConfirmed(false);
            worker.parse(next);
          }}
        />
      </div>
      <div className="mt-5 rounded-2xl bg-dusk p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">결제한 분석이 있나요?</p>
          <button
            disabled={busy || running}
            className="min-h-11 px-2 text-sm font-bold text-spark disabled:opacity-50"
            onClick={recover}
          >
            구매 복구
          </button>
        </div>
        {notice && (
          <p role="status" className="mt-2 text-sm text-haze">
            {notice}
          </p>
        )}
        {grants.map((grant) => (
          <button
            key={grant.orderId}
            disabled={busy || running || bound}
            onClick={() =>
              bindGrant(grant).catch((error) => setError(paymentError(error)))
            }
            className="ait-button ait-secondary mt-3"
          >
            {grant.plan === "lite" ? "라이트" : "1년"} 구매 이어가기
          </button>
        ))}
      </div>
      {phase.kind === "working" && (
        <p className="mt-4" role="status">
          대화를 읽고 있어요…
        </p>
      )}
      {phase.kind === "error" && (
        <p className="mt-4 text-danger" role="alert">
          {phase.message}
        </p>
      )}
      {phase.kind === "ready" && meta && (
        <>
          <p className="mt-4 text-sm text-haze">
            메시지 {meta.messageCount.toLocaleString()}개 · 파일{" "}
            {meta.files.length}개
          </p>
          <fieldset
            disabled={bound || busy || running}
            className="disabled:opacity-60"
          >
            <h2 className="mt-9 mb-4 text-xl font-bold">분석할 기간</h2>
            <RangePicker
              onChange={(next) => {
                setConfirmed(false);
                worker.recompute(
                  store.get(groupsAtom),
                  store.get(aliasesAtom),
                  next,
                );
              }}
            />
            <h2 className="mt-9 mb-4 text-xl font-bold">멤버 확인</h2>
            <MemberEditor
              onChange={(next, aliases) => {
                setConfirmed(false);
                worker.recompute(next, aliases, store.get(rangeAtom));
              }}
            />
          </fieldset>
          <h2 className="mt-9 mb-3 text-xl font-bold">무료로 보는 우리 방</h2>
          <StatsPreview />
          <AiTeaser />
          <section className="mt-8 rounded-[20px] border border-dusk-2 p-5">
            <h2 className="text-xl font-bold">AI로 더 자세히 분석해요</h2>
            <p className="mt-2 text-sm leading-relaxed text-haze">
              멤버 분석, 궁합, MBTI 추론, 가방과 어워드를 리포트 한 건으로
              받아요.
            </p>
            <div className="my-5 flex justify-between gap-3 font-bold">
              <span>
                {product?.name ?? "기간을 줄여 주세요"} · {days}일
              </span>
              <span>{item?.displayAmount ?? "가격 확인 필요"}</span>
            </div>
            <p className="text-sm text-haze">
              한 번 결제로 리포트 1건 · 최대 12명
              <br />
              {limits
                ? `대화 ${Math.floor(limits.maxBytes / 1000)}KB / ${limits.maxChunks}개 구간 이내`
                : "상품 정보를 불러와 주세요."}
            </p>
            {tooLarge && (
              <p className="mt-3 text-sm text-danger">
                최대 1년, 12명 이내로 선택하고 대화량 한도를 확인해 주세요.
                기간을 줄이면 계속할 수 있어요.
              </p>
            )}
            {catalog.isError && (
              <p className="mt-3 text-sm text-danger" role="alert">
                상품에 연결하지 못했어요. 무료 통계는 계속 볼 수 있어요.
              </p>
            )}
            <button
              className="mt-3 min-h-11 text-sm font-bold text-spark"
              disabled={catalog.isFetching || busy}
              onClick={() => catalog.refetch()}
            >
              상품·연결 다시 확인
            </button>
            <label className="mt-4 flex gap-3 text-sm leading-relaxed">
              <input
                className="mt-1 size-5 shrink-0 accent-spark"
                type="checkbox"
                checked={consent}
                disabled={busy || running}
                onChange={(event) => setConsent(event.target.checked)}
              />
              방 멤버들에게 알리고 동의를 받았어요. 민감정보를 가린 대화 구간을
              해외 AI 서비스로 보내 분석해요.
            </label>
            <label className="mt-4 flex gap-3 text-sm leading-relaxed">
              <input
                className="mt-1 size-5 shrink-0 accent-spark"
                type="checkbox"
                checked={confirmed}
                disabled={busy || running}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              선택한 기간과 가격, 리포트 1건 제공 내용을 확인했어요. 분석 복구용
              대화를 이 기기에 임시 저장해요.
            </label>
            <button
              className="ait-button mt-5"
              disabled={
                !consent ||
                !confirmed ||
                !limits ||
                tooLarge ||
                busy ||
                running ||
                (!bound && (!item || !recoveryReady))
              }
              onClick={start}
            >
              {busy
                ? "결제를 확인하고 있어요…"
                : bound
                  ? "구매한 분석 이어서 시작"
                  : `${item?.displayAmount ?? ""} 결제하고 AI 분석 시작`}
            </button>
            <p className="mt-3 text-xs leading-relaxed text-haze">
              결제가 취소되면 AI 분석은 시작하지 않아요. 결제 내역·환불은 토스앱
              또는 결제한 앱 마켓에서 확인해 주세요.
            </p>
          </section>
        </>
      )}
      {error && (
        <p
          className="mt-5 rounded-2xl bg-dusk p-4 text-sm text-danger"
          role="alert"
        >
          {error}
        </p>
      )}
      <AnalysisOverlay
        pending={run.isPending}
        onRetry={() => {
          if (active) run.mutate(active);
        }}
      />
    </main>
  );
}
