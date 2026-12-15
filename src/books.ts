export * from "../packages/core/books";

export async function api<T>(
  url: string,
  options: RequestInit = {},
  readHeaders?: (headers: Headers) => void,
): Promise<T> {
  const res = await fetch("/api/" + url, {
    ...options,
    headers: { "X-Shelf": "1", ...options.headers },
  });
  if (res.status === 401 && url !== "login") window.location.replace("/");
  const body = await res.json().catch(() => null);
  if (!res.ok || body === null)
    throw new Error(
      body?.error || "Could not reach Manga Shelf. Check your connection.",
    );
  readHeaders?.(res.headers);
  return body;
}
