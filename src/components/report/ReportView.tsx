"use client";

import Link from "next/link";
import type { SavedReport } from "@/lib/report/storage";
import type { Quote, StoryBlock } from "@/lib/llm/schema";
import type { PhraseSample } from "@/lib/report/context";
import { isSensitive } from "@/lib/quiz/sensitive";
import { funFacts } from "@/lib/kakao/fun";
import { recordFacts } from "@/lib/kakao/records";
import { TileGrid, factTiles } from "./FunFacts";
import { MyRecords } from "./MyRecords";
import { Dictionary } from "./Dictionary";
import { Calendar, HoursMap, LaughChart, OriginSpread, RecordTiles, Responders, dutyTiles, hiddenTiles } from "./RoomRecords";
import { topOrigin, topResponders } from "@/lib/story/slides";
import { ContextsProvider, ContextView, QuoteList } from "./Quotes";
import { initialOf, memberLabelColor, NIGHT } from "@/lib/ui/colors";
import { useRef, useState } from "react";
import { ObjectionSlot } from "@/components/objection/ObjectionSlot";
import { BagCard } from "@/components/bag/BagCard";
import { MemberCard } from "@/components/cards/MemberCard";
import { SaveImageButton } from "@/components/cards/SaveImageButton";
import { PastReportsMenu } from "./PastReportsMenu";
import { SAMPLE_ID } from "@/lib/report/sample";
import { Locked } from "@/components/Locked";
// [보류] 이미지 만들기 프롬프트 — 다시 켜려면 이 import와 아래 "이미지 만들기 프롬프트" 섹션 주석을 풀기 (docs/TASKS.md "보류 중인 기능")
// import { ImagePrompts } from "@/components/prompts/ImagePrompts";
import type { Report } from "@/lib/llm/schema";

const fmt = (ts: number) => {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
};

interface Props {
  saved: SavedReport;
  /** 공유 링크(/s/[id])로 열었을 때 */
  shared?: { expiresAt: string };
  /** 결과 제목 아래에 붙는 영역 (공유 버튼 등) */
  actions?: React.ReactNode;
  /** 공유 링크에서 "나는 누구?"로 고른 이름 */
  me?: string | null;
}

const REPORT_LINKS = [
  ["my-records", "내 기록"],
  ["story", "줄거리"],
  ["members", "멤버"],
  ["chemistry", "궁합"],
  ["mbti", "MBTI 추론"],
  ["bag", "가방"],
  ["awards", "어워드"],
] as const;

export function ReportView({ saved, shared, actions, me }: Props) {
  const { report, stats, members } = saved;
  const byName = new Map(members.map((m) => [m.name, m]));
  const color = (name: string) => byName.get(name)?.color ?? "var(--color-haze)";
  const pairs = [...report.pairs].sort((a, b) => b.score - a.score);
  const isMock = saved.provider === "mock";
  // 샘플 결과는 맛보기만: AI 분석 칸은 앞쪽 몇 개만 보여주고 나머지는 잠근다 (통계 칸은 그대로)
  const teaser = saved.id === SAMPLE_ID && !shared;
  const upto = <T,>(arr: T[], n: number) => (teaser ? arr.slice(0, n) : arr);
  const more = (arr: unknown[], n: number, what: string) =>
    teaser && arr.length > n ? (
      <Locked className={n ? "mt-3" : ""} title={n ? `${what} ${arr.length - n}개 더` : `${what} ${arr.length}개`} />
    ) : null;
  const idOf = new Map(members.map((m) => [m.name, m.id]));
  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? "누군가";
  const memberColor = (id: string) => members.find((m) => m.id === id)?.color ?? "var(--color-haze)";
  const tiles = factTiles(funFacts(stats.fun, memberName), recordFacts(stats.records, stats.replies, memberName));
  const hidden = hiddenTiles(stats, stats.fun);
  const hasOrigin = !!stats.fun && !!topOrigin(stats.fun);
  const hasLaughChart = (stats.fun?.laughLength.length ?? 0) >= 2;
  // 말버릇: 분석 때 뽑은 장면이 있으면 그걸, 예전 결과면 통계의 말버릇만 (장면 없이)
  const phrasesOf = (name: string): PhraseSample[] => {
    const id = idOf.get(name);
    if (!id) return [];
    if (saved.phrases?.[id]) return saved.phrases[id];
    const st = stats.members.find((x) => x.id === id);
    return (st?.catchphrases ?? [])
      .filter((p) => !isSensitive(p.text))
      .slice(0, 4)
      .map((p) => ({ ...p, context: null }));
  };

  return (
    <ContextsProvider value={saved.contexts ?? {}}>
    <main className="mx-auto flex w-full max-w-[560px] flex-col px-5 pb-24">
      <header className="flex items-center justify-between py-5">
        <Link href="/" className="font-pixel text-[15px]">
          Talk Recap
        </Link>
        <div className="flex items-center gap-4">
          {!shared && <PastReportsMenu currentId={saved.id} />}
          <Link href="/new" className="text-[14px] text-haze hover:text-moon">
            새로 분석
          </Link>
        </div>
      </header>

      {shared && (
        <p className="mb-6 text-[13px] text-haze">
          공유된 결과예요 · {new Date(shared.expiresAt).toLocaleDateString("ko-KR")}까지 볼 수 있어요
        </p>
      )}

      {saved.id === SAMPLE_ID && !shared && (
        <div className="mb-6 flex flex-col gap-3 rounded-[14px] bg-dusk p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[14px] leading-[1.55] text-haze">
            지어낸 샘플 대화로 만든 <b className="font-semibold text-moon">예시 결과</b>예요. 우리 방 대화를 올리면 이렇게 나와요.
          </p>
          <Link href="/new" className="shrink-0 rounded-full bg-spark px-4 py-2 text-center text-[14px] font-bold text-spark-ink">
            내 대화로 분석하기
          </Link>
        </div>
      )}

      {isMock && !shared && (
        <p className="mb-6 rounded-[14px] bg-dusk p-4 text-[14px] leading-[1.55] text-haze">
          지금은 목업 결과예요. <code className="text-moon">.env.local</code>에 <code className="text-moon">OPENAI_API_KEY</code>를
          넣고 서버를 다시 켜면 진짜 분석이 나와요.
        </p>
      )}

      <section className="pt-4">
        <p className="tabular text-[14px] text-haze">
          {fmt(stats.start)} ~ {fmt(stats.end)} · {stats.days}일 · 메시지 {stats.totalMessages.toLocaleString()}개
        </p>
        <h1 className="mt-2 text-[32px] leading-[1.2] font-extrabold tracking-[-0.03em]">{report.title}</h1>
        <p className="mt-3 text-[17px] leading-[1.6]">{report.oneLiner}</p>
      </section>

      {actions}

      <nav aria-label="리포트 바로가기" className="mt-8 border-y border-dusk-2 py-2">
        <ul className="flex flex-wrap gap-x-5">
          {REPORT_LINKS.map(([id, label]) => (
            <li key={id}>
              <a href={`#${id}`} className="inline-flex min-h-11 items-center text-[14px] font-semibold text-haze hover:text-moon">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <Section id="my-records" title="내 기록">
        <MyRecords stats={stats} members={members} me={me} />
      </Section>

      {(tiles.length > 0 || hasOrigin || hasLaughChart) && (
        <Section title="숫자로 본 우리 방">
          <div className="flex flex-col gap-2.5">
            {tiles.length > 0 && <TileGrid tiles={tiles} nameOf={memberName} colorOf={memberColor} />}
            {stats.fun && <OriginSpread fun={stats.fun} nameOf={memberName} colorOf={memberColor} />}
            {stats.fun && <LaughChart fun={stats.fun} />}
          </div>
          <CountedNote />
        </Section>
      )}

      <Section id="story" title="줄거리">
        <ol className="flex flex-col gap-4">
          {report.acts.map((a, i) => (
            <li key={i} className="flex gap-3">
              <span className="font-pixel tabular mt-0.5 w-10 shrink-0 text-spark">{i + 1}막</span>
              <div>
                <p className="text-[16px] font-bold">{a.title}</p>
                <p className="text-[13px] text-haze">{a.period}</p>
                <p className="mt-1 text-[15px] leading-[1.6]">{a.summary}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      {(report.dictionary?.length ?? 0) > 0 && (
        <Section title="우리 방 사전">
          <Dictionary saved={saved} limit={teaser ? 1 : undefined} />
          {more(report.dictionary ?? [], 1, "우리 방 말")}
          <p className="mt-3 text-[12px] text-haze">말은 대화에서 직접 골랐고, 뜻풀이는 AI가 썼어요</p>
        </Section>
      )}

      <Section id="members" title="멤버">
        <div className="flex flex-col gap-10">
          {upto(report.members, 1).map((m) => (
            <article key={m.name} className="border-t border-dusk-2 pt-6">
              <header className="flex items-start gap-3">
                <span
                  className="mt-1 grid size-10 shrink-0 place-items-center rounded-full text-[16px] font-bold"
                  style={{ background: color(m.name), color: NIGHT }}
                  aria-hidden
                >
                  {initialOf(m.name)}
                </span>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold" style={{ color: memberLabelColor(color(m.name)) }}>
                    {m.name}
                  </h3>
                  <p className="mt-1 text-[26px] leading-[1.25] font-extrabold tracking-[-0.02em] text-balance sm:text-[30px]">
                    {m.archetype}
                  </p>
                </div>
              </header>
              {m.oneLiner && <p className="mt-4 text-[17px] leading-[1.6] font-semibold text-balance">{m.oneLiner}</p>}
              <p className="mt-3 text-[15px] leading-[1.8] text-haze">{m.summary}</p>
              <div className="mt-6 flex flex-col gap-6 text-[15px] leading-[1.6]">
                <Phrases samples={phrasesOf(m.name)} />
                <Evidence quotes={m.quotes} />
                <MoreStories scenes={m.scenes} sections={m.sections} />
                <ObjectionSlot target={`member:${m.name}`} owner={m.name} />
                <MemberCardSave member={m} color={color(m.name)} />
              </div>
            </article>
          ))}
        </div>
        {more(report.members, 1, "멤버 분석")}
      </Section>

      <Section id="chemistry" title="궁합">
        <PreviewList limit={1} label="궁합" entries={upto(pairs, 0).map((p, i) => (
            <li key={`${p.a}-${p.b}`} className={i === 0 ? "rounded-[var(--radius-card)] bg-dusk p-4" : "border-b border-dusk-2 py-4"}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[15px] font-semibold">
                  <span style={{ color: memberLabelColor(color(p.a)) }}>{p.a}</span>
                  <span className="text-haze"> × </span>
                  <span style={{ color: memberLabelColor(color(p.b)) }}>{p.b}</span>
                </p>
                <span className="tabular text-[18px] font-bold text-spark">{p.score}</span>
              </div>
              <p className="mt-1 text-[14px] font-semibold">{p.label}</p>
              <p className="mt-1 text-[14px] leading-[1.55] text-haze">{p.reason}</p>
            </li>
        ))} />
        {more(pairs, 0, "궁합")}
      </Section>

      {topResponders(stats).length > 0 && (
        <Section title="누가 누구 말을 받나">
          <Responders stats={stats} nameOf={memberName} colorOf={memberColor} />
        </Section>
      )}

      <Section title="언제 떠드나">
        <div className="flex flex-col gap-2.5">
          {stats.records && <Calendar records={stats.records} busiest={stats.busiestDay} />}
          <HoursMap stats={stats} nameOf={memberName} colorOf={memberColor} />
          <RecordTiles tiles={dutyTiles(stats)} nameOf={memberName} colorOf={memberColor} />
        </div>
      </Section>

      {hidden.length > 0 && (
        <Section title="숨은 기록">
          <RecordTiles tiles={hidden} nameOf={memberName} colorOf={memberColor} />
          <CountedNote />
        </Section>
      )}

      <Section id="mbti" title="MBTI 추론">
        <div className="flex flex-col gap-3">
          {upto(report.members, 0).map((m) => (
            <details key={m.name} className="rounded-[var(--radius-card)] bg-dusk p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <span className="text-[15px] font-semibold" style={{ color: memberLabelColor(color(m.name)) }}>
                  {m.name}
                </span>
                <span className="flex items-baseline gap-2">
                  {m.mbti.claimed && (
                    <span className="text-[13px] text-haze">
                      본인 주장 <s>{m.mbti.claimed}</s>
                    </span>
                  )}
                  <span className="font-pixel text-[20px]">{m.mbti.type}</span>
                  <span className="tabular text-[12px] text-haze">{Math.round(m.mbti.confidence * 100)}%</span>
                </span>
              </summary>
              <ul className="mt-3 flex flex-col gap-2 text-[14px] leading-[1.55]">
                {(["ei", "sn", "tf", "jp"] as const).map((k) => (
                  <li key={k} className="flex gap-3">
                    <span className="font-pixel w-4 shrink-0 text-spark">{m.mbti[k].letter}</span>
                    <span className="text-haze">{m.mbti[k].reason}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3">
                <ObjectionSlot target={`mbti:${m.name}`} owner={m.name} />
              </div>
            </details>
          ))}
        </div>
        {more(report.members, 0, "MBTI 추론")}
      </Section>

      <Section id="bag" title="What's in my bag">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {upto(report.members, 1).map((m) => (
            <BagItem key={m.name} member={m} color={color(m.name)} />
          ))}
        </div>
        {more(report.members, 1, "가방")}
      </Section>

      <Section id="awards" title="어워드">
        <PreviewList limit={2} label="어워드" entries={upto(report.awards, 2).map((a, i) => (
            <li key={a.title} className="flex flex-col gap-2 border-b border-dusk-2 py-4">
              <p className="font-pixel text-[14px] text-spark">{a.title}</p>
              <p className="mt-1 text-[17px] font-bold" style={{ color: memberLabelColor(color(a.winner)) }}>
                {a.winner}
              </p>
              <p className="mt-1 text-[14px] leading-[1.55] text-haze">{a.reason}</p>
              {a.quotes.length > 0 && (
                <div className="mt-1">
                  <QuoteList quotes={a.quotes} />
                </div>
              )}
              <ObjectionSlot target={`award:${i}`} owner={a.winner} />
            </li>
        ))} />
        {more(report.awards, 2, "어워드")}
      </Section>

      {/* [보류] 이미지 만들기 프롬프트 — 다시 켤 때 주석 해제 (docs/TASKS.md "보류 중인 기능")
      <Section title="이미지 만들기 프롬프트">
        <ImagePrompts report={report} colorOf={color} />
      </Section>
      */}

      <Section title="총평">
        <p className="text-[17px] leading-[1.7]">{report.closing}</p>
      </Section>

      <p className="mt-12 rounded-[14px] bg-dusk px-4 py-3 text-[13px] leading-[1.6] text-haze">
        MBTI·궁합·가방은 AI가 대화만 훔쳐보고 찍은 놀이용 결과예요. 맞으면 &ldquo;소름&rdquo;, 틀리면 &ldquo;역시
        AI&rdquo; 하고 웃어 넘겨 주세요. 진지하게 받아들이면 단톡방에 평화가 사라져요.
      </p>
    </main>
    </ContextsProvider>
  );
}

function CountedNote() {
  return <p className="mt-3 text-[12px] text-haze">AI가 아니라 대화에서 직접 센 숫자예요</p>;
}

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} tabIndex={id ? -1 : undefined} className="mt-12 scroll-mt-5">
      <h2 className="mb-4 text-[22px] font-bold tracking-[-0.02em]">{title}</h2>
      {children}
    </section>
  );
}

function PreviewList({ entries, limit, label }: { entries: React.ReactNode[]; limit: number; label: string }) {
  if (!entries.length) return null;
  return (
    <>
      <ul>{entries.slice(0, limit)}</ul>
      {entries.length > limit && (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-3 text-[14px] font-semibold text-haze hover:text-moon">
            {label} {entries.length - limit}개 더 보기
          </summary>
          <ul>{entries.slice(limit)}</ul>
        </details>
      )}
    </>
  );
}

function Evidence({ quotes }: { quotes: Quote[] }) {
  if (!quotes.length) return null;
  return (
    <div>
      <p className="mb-3 text-[14px] font-semibold">대화 속 근거</p>
      <QuoteList quotes={quotes.slice(0, 1)} />
      {quotes.length > 1 && (
        <details className="mt-3">
          <summary className="w-fit cursor-pointer py-2 text-[14px] font-semibold text-haze hover:text-moon">
            근거 {quotes.length - 1}개 더 보기
          </summary>
          <div className="mt-2">
            <QuoteList quotes={quotes.slice(1)} />
          </div>
        </details>
      )}
    </div>
  );
}

/** 명장면·꼭지는 카드가 길어지지 않게 "더보기"를 눌러야 펼친다 */
function MoreStories({ scenes, sections }: { scenes: StoryBlock[]; sections: StoryBlock[] }) {
  const count = scenes.length + sections.length;
  if (!count) return null;
  return (
    <details className="group border-y border-dusk-2">
      <summary className="min-h-11 cursor-pointer py-3 text-[14px] font-semibold hover:text-spark">
        <span className="group-open:hidden">명장면·이야기 {count}개 더 보기</span>
        <span className="hidden group-open:inline">명장면·이야기 접기</span>
      </summary>
      <div className="flex flex-col gap-6 pt-2 pb-5">
        {scenes.map((b, i) => (
          <StoryCard key={`scene-${i}`} label="명장면" block={b} />
        ))}
        {sections.map((b, i) => (
          <StoryCard key={`sec-${i}`} block={b} />
        ))}
      </div>
    </details>
  );
}

/** 명장면·꼭지: 제목 + 이야기 + 그 장면 원문 */
function StoryCard({ label, block }: { label?: string; block: StoryBlock }) {
  return (
    <section>
      <h4 className="text-[16px] font-bold text-moon">
        {label && <span className="mr-1.5 text-haze">{label}</span>}
        {block.title}
      </h4>
      <p className="mt-2 text-[15px] leading-[1.8] text-haze">{block.text}</p>
      {block.quotes.length > 0 && (
        <div className="mt-3">
          <QuoteList quotes={block.quotes} />
        </div>
      )}
    </section>
  );
}

/** 말버릇: 실제로 친 문장 + 횟수. 누르면 그 말을 쓴 장면(앞뒤 2줄) */
function Phrases({ samples }: { samples: PhraseSample[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!samples.length) return null;
  const cur = open === null ? null : samples[open];
  return (
    <div>
      <p className="text-[14px] font-semibold">말버릇</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {samples.map((p, i) => (
          <li key={p.text} className="max-w-full">
            <button
              type="button"
              disabled={!p.context}
              onClick={() => setOpen(open === i ? null : i)}
              aria-pressed={open === i}
              className={`min-h-11 max-w-full cursor-pointer rounded-[10px] border px-3 py-2 text-left text-[14px] transition-colors disabled:cursor-default ${open === i ? "border-spark bg-spark text-spark-ink" : "border-dusk-2 enabled:hover:border-haze"}`}
            >
              <span className="font-semibold">&ldquo;{p.text}&rdquo;</span>
              <span className="tabular ml-1.5 inline-block text-[12px] opacity-70">×{p.count.toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ul>
      {cur?.context && <ContextView block={cur.context} />}
      {samples.some((p) => p.context) && open === null && (
        <p className="mt-2 text-[12px] text-haze">말버릇을 누르면 실제로 쓴 장면이 보여요</p>
      )}
    </div>
  );
}

type Member = Report["members"][number];

function BagItem({ member, color }: { member: Member; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <BagCard ref={ref} member={member} color={color} />
      <details className="rounded-[14px] bg-dusk px-4 py-3">
        <summary className="cursor-pointer text-[13px] font-semibold text-haze">왜 이 물건이?</summary>
        <ul className="mt-2 flex flex-col gap-1.5 text-[13px] leading-[1.5]">
          {member.bag.items.map((it, i) => (
            <li key={i}>
              <span className="font-semibold">{it.item}</span> <span className="text-haze">{it.reason}</span>
            </li>
          ))}
        </ul>
      </details>
      <SaveImageButton target={ref} fileName={`talk-recap-bag-${member.name}.png`} className="self-start" label="가방 카드 저장" footer />
    </div>
  );
}

/** 멤버 카드(1080×1350)는 화면 밖에 그려두고 저장만 한다 */
function MemberCardSave({ member, color }: { member: Member; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <div className="pointer-events-none fixed top-0 -left-[10000px] w-[360px]" aria-hidden>
        <MemberCard ref={ref} member={member} color={color} />
      </div>
      <SaveImageButton target={ref} fileName={`talk-recap-card-${member.name}.png`} className="self-start" label="멤버 카드 저장" />
    </>
  );
}
