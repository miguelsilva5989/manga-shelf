import type { Snapshot } from "./cache";
import type { Book } from "../../../packages/core/books";

// Accept a server origin only. Never persist credentials, paths or pairing tokens.
export function serverOrigin(input: string) {
  const clean = input
    .trim()
    .replace(/^https:\/\//i, "")
    .replace(/\/$/, "");
  if (!/^(?:[a-z0-9][a-z0-9.-]*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i.test(clean))
    return null;
  try {
    const url = new URL("https://" + clean.toLowerCase());
    return url.origin || null;
  } catch {
    return null;
  }
}

export function linkType(url: string, origin: string) {
  if (!/^https:\/\//i.test(url) || /[\s\\]/.test(url)) return "blocked";
  try {
    const target = new URL(url);
    if (target.username || target.password) return "blocked";
    if (target.origin !== origin) return "external";
    return target.pathname === "/" ? "library" : "blocked";
  } catch {
    return "blocked";
  }
}

export async function verifyServer(origin: string) {
  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), 10000);
  try {
    const response = await fetch(origin + "/api/mobile/info", {
      signal: cancel.signal,
      credentials: "omit",
    });
    if (
      !response.ok ||
      (response.url && new URL(response.url).origin !== origin)
    )
      return false;
    const info = await response.json();
    return info?.app === "manga-shelf" && info.version === 1;
  } finally {
    clearTimeout(timer);
  }
}

// A refresh is atomic. An interrupted or superseded transfer can't replace a good copy.
export class Transfer {
  books: Book[] = [];
  wishlist: Book[] = [];
  constructor(readonly request: number) {}
  receive(data: {
    type: string;
    list?: string;
    items?: Book[];
    books?: number;
    wishlist?: number;
    request: number;
  }): Snapshot | undefined {
    if (data.request !== this.request) return;
    if (
      data.type === "page" &&
      (data.list === "books" || data.list === "wishlist") &&
      Array.isArray(data.items) &&
      data.items.length <= 20
    ) {
      this[data.list].push(...data.items);
      return;
    }
    if (
      data.type === "saved" &&
      this.books.length === data.books &&
      this.wishlist.length === data.wishlist
    )
      return {
        books: this.books,
        wishlist: this.wishlist,
        savedAt: Date.now(),
      };
    throw new Error("Incomplete transfer");
  }
}
