import { useEffect, useRef } from "react";
import { api, validCode, type Book } from "./books";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (value: string) => void };
  }
}

export const inApp = window.top === window && !!window.ReactNativeWebView;
export function tellPhone(type: string, data: object = {}) {
  if (inApp)
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...data }));
}

// Keep full-size covers, publisher URLs, settings and private notes off the bridge.
function portable(book: Book): Book {
  const {
    id,
    title,
    volume,
    edition,
    isbn,
    language,
    kind,
    binding,
    label,
    standalone,
    inferred,
    report,
  } = book;
  return {
    id,
    title,
    volume,
    edition,
    isbn,
    language,
    kind,
    binding,
    label,
    standalone,
    inferred,
    report: report && {
      checked: report.checked,
      partial: report.partial,
      source: report.source,
      url: "",
      releases: report.releases.map(
        ({ number, volume, date, isbn, published }) => ({
          number,
          volume,
          date,
          isbn,
          published,
          url: "",
        }),
      ),
    },
  };
}

async function thumbnail(path: string, signal: AbortSignal) {
  const response = await fetch(path, { signal });
  if (!response.ok) return;
  const image = await createImageBitmap(await response.blob());
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 72;
    canvas.height = 108;
    canvas.getContext("2d")!.drawImage(image, 0, 0, 72, 108);
    return canvas.toDataURL("image/jpeg", 0.72);
  } finally {
    image.close();
  }
}

async function copyShelf(request: number, signal: AbortSignal) {
  const [books, wishlist] = await Promise.all([
    api<Book[]>("books", { signal }),
    api<Book[]>("wishlist", { signal }),
  ]);
  // Bounded parallelism and time. A slow or absent cover never blocks the list.
  const art = AbortSignal.any([signal, AbortSignal.timeout(8500)]);
  const queue: (() => Promise<void>)[] = [];
  function prepare(list: Book[], path: string) {
    return list.map((book) => {
      const item = portable(book);
      if (book.id && (path === "wishlist" || book.cover || book.artwork))
        queue.push(async () => {
          item.thumbnail = await thumbnail(
            "/api/" + path + "/" + book.id + "/cover",
            art,
          );
        });
      return item;
    });
  }
  const wishes = prepare(wishlist, "wishlist"),
    owned = prepare(books, "books");
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length && !art.aborted)
        await queue.shift()!().catch(() => {});
    }),
  );
  if (signal.aborted) return;
  // Split the transfer so large collections fit Android's message buffer.
  for (const [list, items] of [
    ["books", owned],
    ["wishlist", wishes],
  ] as const) {
    for (let i = 0; i < items.length; i += 20)
      tellPhone("page", { request, list, items: items.slice(i, i + 20) });
  }
  tellPhone("saved", { request, books: owned.length, wishlist: wishes.length });
}

export function usePhone(actions: {
  lookup: (code: string) => void;
  openBook: (id: number) => void;
  type: () => void;
}) {
  const callbacks = useRef(actions);
  callbacks.current = actions;
  useEffect(() => {
    if (!inApp) return;
    let active: AbortController | undefined;
    function receive(event: Event) {
      const data = (event as CustomEvent).detail;
      if (data?.type === "sync" && Number.isSafeInteger(data.request)) {
        active?.abort();
        active = new AbortController();
        const signal = active.signal;
        void copyShelf(data.request, signal).catch(() => {
          if (!signal.aborted) tellPhone("failed", { request: data.request });
        });
        return;
      }
      if (document.querySelector("dialog[open]")) {
        tellPhone("busy");
        return;
      }
      if (data?.type === "lookup" && validCode(data.code))
        callbacks.current.lookup(data.code);
      if (data?.type === "book" && Number.isSafeInteger(data.id))
        callbacks.current.openBook(data.id);
      if (data?.type === "type") callbacks.current.type();
    }
    window.addEventListener("manga-shelf", receive);
    tellPhone("ready");
    return () => {
      active?.abort();
      window.removeEventListener("manga-shelf", receive);
    };
  }, []);
}
