import { afterAll, expect, mock, test } from "bun:test";
import { Database } from "bun:sqlite";
import { indexShelf, searchShelf, wishlistText } from "../src/offlineIndex.ts";

// Exercise our actual SQL against a disposable SQLite database on the host.
const db = new Database(":memory:");
mock.module("expo-sqlite", () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, ...args) => db.run(sql, ...args),
    getFirstAsync: async (sql, ...args) => db.query(sql).get(...args),
  }),
}));
const { loadSnapshot, saveSnapshot, clearSnapshot } =
  await import("../src/cache.ts");
afterAll(() => {
  db.close();
  mock.restore();
});

const book = {
  title: "Spy × Family",
  edition: "VIZ",
  volume: "1",
  language: "en",
  isbn: "9781421594880",
};
const wish = {
  ...book,
  title: "Nue’s Exorcist",
  edition: "Ivrea",
  language: "es",
  isbn: "9781975321635",
};
const snapshot = { savedAt: 1234, books: [book], wishlist: [wish] };

test("SQLite scopes, clears and atomically replaces library copies independently", async () => {
  const scope = "https://example.test/manga/'alice";
  const other = "https://example.test/manga/bob";
  expect(await loadSnapshot(scope)).toBeNull();
  await saveSnapshot(scope, { ...snapshot, unrelated: "omit" });
  expect(await loadSnapshot(scope)).toEqual(snapshot);
  expect(await loadSnapshot(other)).toBeNull();
  await saveSnapshot(other, snapshot);
  const updated = { ...snapshot, savedAt: 9999, wishlist: [] };
  await saveSnapshot(scope, updated);
  await saveSnapshot(scope, snapshot);
  await expect(
    saveSnapshot(scope, { ...updated, books: null }),
  ).rejects.toThrow();
  expect(await loadSnapshot(scope)).toEqual(updated);
  await clearSnapshot(scope);
  expect(await loadSnapshot(scope)).toBeNull();
  expect(await loadSnapshot(other)).toEqual(snapshot);
  await expect(loadSnapshot("")).rejects.toThrow();
});

test("barcode checks cross tabs and distinguish an invalid code from no local match", () => {
  const shelf = indexShelf(snapshot);
  expect(
    searchShelf(shelf, "missing", "978-1-4215-9488-0").entries[0].book,
  ).toEqual(book);
  expect(searchShelf(shelf, "owned", wish.isbn).entries[0].tab).toBe(
    "wishlist",
  );
  expect(searchShelf(shelf, "wishlist", "9781975321636").invalid).toBe(true);
  expect(searchShelf(shelf, "owned", "9781421594897")).toEqual({
    entries: [],
    isbn: "9781421594897",
  });
});

test("text search understands punctuation, languages and publisher names", () => {
  const shelf = indexShelf(snapshot);
  expect(searchShelf(shelf, "owned", "spy x family VIZ").entries).toHaveLength(
    1,
  );
  expect(searchShelf(shelf, "wishlist", "nue's Spanish").entries).toHaveLength(
    1,
  );
  expect(searchShelf(shelf, "owned", "nue's").entries).toHaveLength(0);
  expect(searchShelf(shelf, "owned", "spy vol 1").entries).toHaveLength(1);
  expect(searchShelf(shelf, "owned", "spy 2").entries).toHaveLength(0);
  expect(searchShelf(shelf, "owned", "978-1-4215").entries).toHaveLength(1);
});

test("omnibus ranges use verified releases and preserve the source of inferred ISBNs", () => {
  const report = {
    checked: "2026-03-04",
    releases: [
      { number: 1, volume: "1-2", isbn: book.isbn, published: true },
      { number: 3, volume: "3-4", isbn: "9781421594897", date: "2025-11-07" },
      { number: 5, volume: "5-6", isbn: "", date: "2027-01-30" },
    ],
  };
  const owned = { ...book, volume: "1–2", report, isbn: "" };
  const shelf = indexShelf({ ...snapshot, books: [owned] });
  expect(shelf.missing.map((entry) => entry.book.volume)).toEqual(["3-4"]);
  expect(searchShelf(shelf, "wishlist", book.isbn).entries[0].catalogISBN).toBe(
    book.isbn,
  );
  expect(owned.isbn).toBe("");
  expect(searchShelf(shelf, "owned", "9781421594897").entries[0].tab).toBe(
    "missing",
  );
  const conflict = indexShelf({
    ...snapshot,
    books: [{ ...owned, isbn: wish.isbn }],
  });
  expect(conflict.missing).toHaveLength(0);
});

test("wishlist sharing uses text only and skips volume numbers for standalone books", () => {
  expect(
    wishlistText([
      wish,
      {
        ...book,
        title: "Standalone",
        volume: "",
        standalone: true,
        thumbnail: "do-not-share",
      },
    ]),
  ).toBe(
    "My Manga Shelf wishlist\nNue’s Exorcist · Vol. 1 · Spanish · Ivrea · 9781975321635\nStandalone · English · VIZ · 9781421594880",
  );
});
