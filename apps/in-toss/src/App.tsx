import { useEffect, useState, useSyncExternalStore } from "react";
import { NavigationBar, graniteEvent } from "@apps-in-toss/web-framework";
import { ReportView } from "@/components/report/ReportView";
import { Story } from "@/components/story/Story";
import { QuizRunner } from "@/components/quiz/QuizRunner";
import { ExportGuide } from "@/components/ExportGuide";
import { ImageDeliveryProvider } from "@/components/cards/SaveImageButton";
import { listReports, loadReport } from "@/lib/report/storage";
import { installSampleReport } from "@/lib/report/sample";
import { BUSINESS } from "@/lib/legal/business";
import Link, { navigate } from "./Link";
import { Upload } from "./Upload";
import { saveImage, shareApp } from "./native";

const subscribe = (fn: () => void) => {
  window.addEventListener("popstate", fn);
  return () => window.removeEventListener("popstate", fn);
};
function ShareButton() {
  const [error, setError] = useState("");
  return (
    <>
      <button
        className="ait-button ait-secondary"
        onClick={() => {
          setError("");
          shareApp().catch(() => setError("토스 앱에서 공유할 수 있어요."));
        }}
      >
        친구에게 앱 알려주기
      </button>
      {error && (
        <p role="status" className="mt-2 text-sm text-haze">
          {error}
        </p>
      )}
    </>
  );
}
function Result({ id, quiz }: { id: string; quiz: boolean }) {
  const saved = loadReport(id);
  const [story, setStory] = useState(false);
  if (!saved)
    return (
      <main className="mx-auto max-w-[560px] p-5 py-12">
        <h1 className="text-2xl font-bold">이 기기에 결과가 없어요</h1>
        <Link className="ait-button mt-6" href="/">
          처음으로
        </Link>
      </main>
    );
  if (quiz) return <QuizRunner saved={saved} shareId={null} />;
  return (
    <>
      <ReportView
        saved={saved}
        actions={
          <div className="mt-5 grid gap-3">
            <p className="text-sm font-semibold text-haze">
              {id === "sample"
                ? "지어낸 대화로 만든 샘플 결과예요."
                : "AI 분석이 포함된 결과예요. 근거를 함께 확인해 주세요."}
            </p>
            <button className="ait-button" onClick={() => setStory(true)}>
              스토리 보기
            </button>
            <Link className="ait-button ait-secondary" href={`/r/${id}/quiz`}>
              우리 방 퀴즈 풀기
            </Link>
            <ShareButton />
            <p className="text-sm text-haze">
              결과는 이 기기에 저장돼요. 카드의 이미지 저장 버튼으로 친구에게
              보여 주세요.
            </p>
          </div>
        }
      />
      {story && (
        <Story
          saved={saved}
          onClose={() => setStory(false)}
          onQuiz={() => navigate(`/r/${id}/quiz`)}
          teaser={
            id === "sample" ? { onUpload: () => navigate("/new") } : undefined
          }
        />
      )}
    </>
  );
}
function Home() {
  const [error, setError] = useState("");
  return (
    <main className="mx-auto max-w-[560px] px-5 pb-12">
      <header className="flex items-center justify-between py-6">
        <strong>Talk Recap</strong>
        <Link href="/info" className="text-sm text-haze">
          이용 안내
        </Link>
      </header>
      <section className="py-8">
        <h1 className="text-[34px] leading-tight font-extrabold tracking-tight">
          매일 나눈 대화에
          <br />
          우리만의 이야기가 있어요
        </h1>
        <p className="mt-5 text-base leading-relaxed text-haze">
          누가 가장 많이 웃었는지, 누구와 말이 통하는지.
          <br />
          숫자로 먼저 보고, AI로 더 자세히 알아봐요.
        </p>
        <div className="my-8 space-y-3 rounded-[20px] bg-dusk p-5">
          <p className="text-xs text-haze">지어낸 대화로 보는 예시</p>
          <p className="text-sm">
            <strong>도토리</strong> 오늘도 모일 사람?
          </p>
          <p className="ml-5 rounded-xl bg-night p-3 text-sm">
            <strong>고등어</strong> 나 벌써 도착했어 ㅋㅋ
          </p>
          <p className="border-t border-dusk-2 pt-3 text-sm">
            <strong className="text-spark">첫 마디 담당</strong> 도토리가 오늘도
            대화를 열었어요.
          </p>
        </div>
        <Link className="ait-button" href="/new">
          대화 파일 올리기
        </Link>
        <button
          className="ait-button ait-secondary mt-3"
          onClick={() =>
            installSampleReport()
              .then(() => navigate("/r/sample"))
              .catch(() =>
                setError("샘플을 불러오지 못했어요. 다시 시도해 주세요."),
              )
          }
        >
          샘플 결과 먼저 보기
        </button>
        <p className="mt-3 text-center text-sm text-haze">
          통계와 샘플은 무료 · AI 분석은 1회 결제
        </p>
        {error && <p role="alert">{error}</p>}
      </section>
      {listReports().length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-xl font-bold">지난 결과</h2>
          {listReports().map((r) => (
            <Link
              key={r.id}
              className="mb-2 block rounded-2xl bg-dusk p-4"
              href={`/r/${r.id}`}
            >
              {r.title}
            </Link>
          ))}
        </section>
      )}
      <section>
        <h2 className="text-xl font-bold">대화 파일은 이렇게 꺼내요</h2>
        <ExportGuide />
      </section>
      <div className="mt-8">
        <ShareButton />
      </div>
    </main>
  );
}
function Info() {
  return (
    <main className="mx-auto max-w-[560px] space-y-6 px-5 py-8">
      <h1 className="text-2xl font-bold">이용 안내</h1>
      <section className="space-y-2">
        <h2 className="font-bold">무료 통계와 유료 AI 분석</h2>
        <p>
          파일 읽기와 숫자 통계는 기기에서 무료로 처리해요. AI 분석은 토스
          결제창에 표시된 가격으로 리포트 1건을 구매해요. 선택 기간과 대화량에
          맞는 상품만 구매할 수 있어요.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-bold">대화와 개인정보</h2>
        <p>
          방 멤버의 동의를 받은 대화만 올려 주세요. AI 분석을 시작하면
          전화번호·이메일 등 민감정보를 가린 구간을 서버와 해외 OpenAI API로
          보내요. 서버에는 대화 원문을 저장하지 않아요.
        </p>
        <p>
          결제와 분석 복구를 위해 파일을 이 기기에 임시 저장하고, 분석이 끝나면
          지워요. 결과와 인용은 이 기기에 저장돼요. 카드를 이미지로 공유하기 전
          내용을 확인해 주세요.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="font-bold">결제 복구와 환불</h2>
        <p>
          결제 후 종료되면 대화 올리기의 구매 복구를 눌러 주세요. 이미 시작한
          분석은 원래 대화가 이 기기에 남아 있을 때 이어갈 수 있어요. 새로
          결제하지 말고 오류가 계속되면 고객센터로 문의해 주세요.
        </p>
        <p>
          결제 내역과 환불은 토스앱의 인앱결제 구매내역 또는 결제한 앱 마켓에서
          확인해 주세요.
        </p>
      </section>
      <section>
        <h2 className="mb-2 font-bold">문의</h2>
        <p>
          {BUSINESS.tradeName} · {BUSINESS.email}
        </p>
        <p className="mt-2 text-sm text-haze">
          문의할 때 주문번호와 오류 화면을 알려 주세요. 대화 원문은 보내지
          마세요.
        </p>
      </section>
      <Link href="/" className="ait-button ait-secondary">
        처음으로
      </Link>
    </main>
  );
}
export function App() {
  const pathname = useSyncExternalStore(
    subscribe,
    () => window.location.pathname,
  );
  useEffect(() => {
    NavigationBar.setOptions({
      theme: "light",
      withBackButton: pathname !== "/",
      withHomeButton: true,
    }).catch(() => {});
  }, [pathname]);
  useEffect(() => {
    const back = graniteEvent.addEventListener("backEvent", {
      onEvent: () => {
        if (location.pathname !== "/")
          navigate(
            location.pathname.endsWith("/quiz")
              ? location.pathname.replace(/\/quiz$/, "")
              : "/",
          );
      },
    });
    const home = graniteEvent.addEventListener("homeEvent", {
      onEvent: () => navigate("/"),
    });
    return () => {
      back();
      home();
    };
  }, []);
  const result = pathname.match(/^\/r\/([^/]+)(\/quiz)?$/);
  return (
    <ImageDeliveryProvider value={saveImage}>
      {result ? (
        <Result
          key={`${result[1]}${result[2] || ""}`}
          id={decodeURIComponent(result[1])}
          quiz={Boolean(result[2])}
        />
      ) : pathname === "/new" ? (
        <Upload />
      ) : pathname === "/info" ? (
        <Info />
      ) : (
        <Home />
      )}
    </ImageDeliveryProvider>
  );
}
