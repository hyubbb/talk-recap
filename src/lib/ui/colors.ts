// CSS @theme과 같은 값. 이미지 렌더러와 스토리 색 계산에서도 사용한다.
export const NIGHT = "#101620";
export const MOON = "#f3f5f7";
export const HAZE = "#aab8c7";

/** 멤버 고유색: 다크 배경 위에서 4.5:1 이상 나오도록 고른 8색 */
export const MEMBER_COLORS = [
  "#FF6B5E", // coral
  "#FFC53D", // amber
  "#4ADE80", // green
  "#38BDF8", // sky
  "#A78BFA", // violet
  "#F472B6", // pink
  "#2DD4BF", // teal
  "#FB923C", // orange
] as const;

export function memberColor(index: number): string {
  return MEMBER_COLORS[index % MEMBER_COLORS.length];
}

export function memberLabelColor(color = "var(--color-haze)"): string {
  return `color-mix(in srgb, ${color} var(--member-label-intensity, 100%), var(--color-moon))`;
}

/** 칩에 함께 보여줄 이니셜 (색만으로 구분하지 않기 위해) */
export function initialOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  const nick = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  return nick.slice(0, 1).toUpperCase();
}
