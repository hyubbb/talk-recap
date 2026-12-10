import type { AnalysisSnapshot } from "@/hooks/useAnalyzeWorker";
import type { MemberGroup } from "@/lib/kakao/members";
import { spanDays } from "@/lib/legal/business";

export function validatePreflight(
  snapshot: AnalysisSnapshot,
  groups: MemberGroup[],
  limits: { maxBytes: number; maxChunks: number },
  maxDays: number,
) {
  const people = groups.filter((group) => !group.isBot);
  if (!people.length || people.length > 12)
    throw new Error("분석할 멤버는 1명 이상, 12명 이내로 골라 주세요.");
  if (
    people.some(
      (group) => (group.displayName.trim() || group.names[0]).length > 60,
    )
  )
    throw new Error("멤버 이름은 60자 이내로 적어 주세요.");
  if (!snapshot.chunks.length || snapshot.chunks.length > limits.maxChunks)
    throw new Error("선택한 대화량이 상품 한도를 넘어요. 기간을 줄여 주세요.");
  let total = 0;
  for (const chunk of snapshot.chunks) {
    const bytes = new TextEncoder().encode(chunk.text).length;
    if (bytes > 400_000)
      throw new Error(
        "한 구간의 대화가 너무 커요. 아주 긴 메시지가 있는 날을 제외하고 기간을 골라 주세요.",
      );
    total += bytes;
  }
  if (
    total > limits.maxBytes ||
    spanDays(snapshot.stats.start, snapshot.stats.end) > maxDays
  )
    throw new Error(
      "선택한 기간이나 대화량이 상품 한도를 넘어요. 기간을 줄여 주세요.",
    );
}
