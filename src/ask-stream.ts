import type { Book } from "./books";
import type { Scope } from "./ask-context";

export type Row = Book & {
  status?: string;
  checked?: string;
  source?: string;
  partial?: boolean;
  catalog?: string;
  owned?: number;
  verifiedMissing?: number;
  costCents?: number;
  priceBasis?: "series" | "publisher" | "format" | "default";
  listUSDCents?: number;
  date?: string;
};
export type Evidence = {
  tool: string;
  result: {
    items?: Row[];
    total?: number;
    nextOffset?: number;
    books?: number;
    editions?: number;
    editionsWithReport?: number;
    partialReports?: number;
    isbnConflicts?: number;
    verifiedMissing?: number;
    upcoming?: number;
    currency?: string;
    totalCents?: number;
    pageCostCents?: number;
    budgetCents?: number;
  };
};
export type Exchange = {
  question: string;
  answer: string;
  sources: Evidence[];
  via: string;
  quick: boolean;
};
export type Thread = { id: string; scope?: Scope; turns: Exchange[] };

type Frame = {
  text?: string;
  source?: Evidence;
  done?: boolean;
  error?: string;
};
export async function readReply(
  payload: object,
  headers: Record<string, string>,
  signal: AbortSignal,
  receive: (frame: Frame) => void,
) {
  const res = await fetch("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shelf": "1", ...headers },
    body: JSON.stringify(payload),
    signal,
  });
  if (res.status === 401) window.location.replace("/");
  if (!res.ok || !res.body)
    throw new Error(
      (await res.json().catch(() => null))?.error ||
        "Could not reach Ask Shelf.",
    );
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        const frame: Frame = JSON.parse(line);
        if (frame.error) throw new Error(frame.error);
        if (frame.done) return;
        receive(frame);
      }
    }
    throw new Error("The reply was interrupted. Try again.");
  } finally {
    await reader.cancel().catch(() => {});
  }
}

const historyKey = "ask-shelf-recent";
export function recent(): Thread[] {
  try {
    const data = JSON.parse(sessionStorage.getItem(historyKey) || "[]");
    if (Array.isArray(data))
      return data
        .filter((c) => c?.turns?.[0]?.question && Array.isArray(c.turns))
        .slice(0, 10);
  } catch {}
  return [];
}
export function saveRecent(list: Thread[]) {
  try {
    sessionStorage.setItem(historyKey, JSON.stringify(list));
  } catch {
    try {
      sessionStorage.removeItem(historyKey);
    } catch {}
  }
}

// Keep references like "the second one" meaningful after a local shortcut.
// Only include the titles and volume labels the user was shown.
export function recentTurns(thread: Thread) {
  return thread.turns.slice(-4).map(({ question, answer, quick, sources }) => {
    const rows = quick ? sources[0]?.result.items : undefined;
    if (rows?.length) {
      answer +=
        "\n" +
        rows
          .map((row) =>
            [row.title, row.volume, row.edition, row.language]
              .filter(Boolean)
              .join(" · "),
          )
          .join("\n");
    }
    return { question, answer: answer.slice(0, 1600) };
  });
}
