export const API_ORIGIN = (
  import.meta.env.VITE_API_ORIGIN || "https://talk-recap.vercel.app"
).replace(/\/$/, "");
export const APP_NAME = import.meta.env.VITE_AIT_APP_NAME || "talk-recap";
export const api = (path: string) => `${API_ORIGIN}/api/ait${path}`;

export async function apiJson<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    api(path),
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(
      new Error(data.error || "연결을 확인하고 다시 시도해 주세요."),
      { code: data.code, status: response.status },
    );
  return data as T;
}
