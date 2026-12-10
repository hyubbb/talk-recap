import { describe, expect, it } from "vitest";
import { validatePreflight } from "./preflight";
import type { AnalysisSnapshot } from "@/hooks/useAnalyzeWorker";
import type { MemberGroup } from "@/lib/kakao/members";
const groups = [
  { id: "1", names: ["도토리"], displayName: "도토리", isBot: false },
] as MemberGroup[];
function snapshot(texts: string[], days = 101) {
  return {
    chunks: texts.map((text, index) => ({ text, index, start: 0, end: 1 })),
    stats: { start: 0, end: (days - 1) * 86_400_000 },
  } as AnalysisSnapshot;
}
const full = { maxBytes: 700_000, maxChunks: 3 };
describe("before native charging", () => {
  it("rejects a 450KB single message even within full plan total limit", () => {
    expect(() =>
      validatePreflight(snapshot(["가".repeat(150000)]), groups, full, 365),
    ).toThrow("한 구간");
  });
  it("accepts legitimate full plan chunks up to total budget", () => {
    expect(() =>
      validatePreflight(
        snapshot(["a".repeat(350000), "b".repeat(350000)]),
        groups,
        full,
        365,
      ),
    ).not.toThrow();
  });
  it("measures UTF8 rather than character count", () => {
    expect(() =>
      validatePreflight(
        snapshot(["가".repeat(110000)], 100),
        groups,
        { maxBytes: 300000, maxChunks: 2 },
        100,
      ),
    ).toThrow("대화량");
  });
  it("rejects period, participant, and display-name violations before charging", () => {
    expect(() =>
      validatePreflight(snapshot(["hello"], 101), groups, full, 100),
    ).toThrow("기간");
    expect(() =>
      validatePreflight(
        snapshot(["hello"]),
        Array(13).fill(groups[0]),
        full,
        365,
      ),
    ).toThrow("12명");
    expect(() =>
      validatePreflight(
        snapshot(["hello"]),
        [{ ...groups[0], displayName: "가".repeat(61) }],
        full,
        365,
      ),
    ).toThrow("60자");
  });
});
