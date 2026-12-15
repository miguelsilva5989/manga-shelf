import {
  catalogName,
  group,
  languages,
  releaseVolume,
  validCode,
  vol,
  type Book,
} from "../../../packages/core/books";
import type { Snapshot } from "./cache";

export type ShelfTab = "owned" | "missing" | "wishlist";
export type ShelfEntry = {
  key: string;
  tab: ShelfTab;
  book: Book;
  search: string;
  catalogISBN?: string;
};

const normalize = (value: string) => catalogName(value.normalize("NFD"));

export function indexShelf(snapshot: Snapshot) {
  const tabs: Record<ShelfTab, ShelfEntry[]> = {
    owned: [],
    missing: [],
    wishlist: [],
  };
  function add(tab: ShelfTab, book: Book, catalogISBN?: string) {
    const { title, volume, edition, language, kind, binding, label } = book;
    const search = normalize(
      [
        title,
        volume && "Vol. " + volume,
        edition,
        language && languages[language],
        kind,
        binding,
        label,
      ].join(" "),
    );
    tabs[tab].push({
      key: tab + "-" + tabs[tab].length,
      tab,
      book,
      search,
      catalogISBN,
    });
  }
  for (const { first, items, report, missing } of group(snapshot.books)) {
    const codes = new Map(
      report?.releases.map((r) => [vol(releaseVolume(r)), r.isbn]),
    );
    for (const book of items) {
      // Keep publisher matches distinct from barcodes confirmed on the book.
      add("owned", book, book.isbn ? undefined : codes.get(vol(book.volume)));
    }
    for (const release of missing) {
      const { title, edition, language, kind, binding } = first;
      add("missing", {
        title,
        edition,
        language,
        kind,
        binding,
        volume: releaseVolume(release),
        isbn: release.isbn,
      });
    }
  }
  for (const book of snapshot.wishlist) add("wishlist", book);
  return tabs;
}

export function searchShelf(
  tabs: ReturnType<typeof indexShelf>,
  tab: ShelfTab,
  query: string,
) {
  const code = query.replace(/[\s\-‐–—]/g, "");
  if (/^\d{13}$/.test(code)) {
    if (!validCode(code)) return { entries: [], invalid: true };
    const entries = [...tabs.owned, ...tabs.wishlist, ...tabs.missing].filter(
      (entry) => (entry.book.isbn || entry.catalogISBN) === code,
    );
    return { entries, isbn: code };
  }
  if (/^\d{5,12}$/.test(code)) {
    return {
      entries: tabs[tab].filter(({ book, catalogISBN }) =>
        (book.isbn || catalogISBN)?.includes(code),
      ),
    };
  }
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  return {
    entries: terms.length
      ? tabs[tab].filter((entry) =>
          terms.every((term) => entry.search.includes(term)),
        )
      : tabs[tab],
  };
}

export function wishlistText(wishes: Book[]) {
  const lines = wishes.map((book) =>
    [
      book.title,
      book.volume && "Vol. " + book.volume,
      book.language && (languages[book.language] || book.language),
      book.edition,
      book.isbn,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  return ["My Manga Shelf wishlist", ...lines].join("\n");
}
