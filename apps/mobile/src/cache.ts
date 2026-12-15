import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import type { Book } from "../../../packages/core/books";

export type Snapshot = { books: Book[]; wishlist: Book[]; savedAt: number };

let connection: Promise<SQLiteDatabase> | undefined;
async function setup() {
  const db = await openDatabaseAsync("manga-shelf.db");
  await db.execAsync(`
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS offline_shelves (
      scope TEXT PRIMARY KEY NOT NULL,
      saved_at INTEGER NOT NULL,
      contents TEXT NOT NULL
    );
  `);
  return db;
}

function database(scope: string) {
  if (!scope.trim()) throw new Error("Missing library identity.");
  return (connection ??= setup().catch((error) => {
    connection = undefined;
    throw error;
  }));
}

function validSnapshot(data: Snapshot) {
  return (
    Number.isSafeInteger(data?.savedAt) &&
    [data.books, data.wishlist].every(
      (list) =>
        Array.isArray(list) &&
        list.every(
          (book) =>
            typeof book?.title === "string" &&
            typeof book.volume === "string" &&
            typeof book.isbn === "string" &&
            typeof book.edition === "string" &&
            (!book.report || Array.isArray(book.report.releases)),
        ),
    )
  );
}

// The scope identifies a server and account. Never use a session token as a key.
export async function loadSnapshot(scope: string): Promise<Snapshot | null> {
  const db = await database(scope);
  const row = await db.getFirstAsync<{ contents: string }>(
    "SELECT contents FROM offline_shelves WHERE scope = ?",
    scope,
  );
  if (!row) return null;
  try {
    const data: Snapshot = JSON.parse(row.contents);
    return validSnapshot(data) ? data : null;
  } catch {
    return null;
  }
}

export async function saveSnapshot(
  scope: string,
  snapshot: Snapshot,
): Promise<void> {
  if (!validSnapshot(snapshot)) throw new Error("Invalid library snapshot.");
  const db = await database(scope);
  const { books, wishlist, savedAt } = snapshot;
  // A single atomic replacement keeps the last usable copy if a sync fails.
  await db.runAsync(
    `INSERT INTO offline_shelves (scope, saved_at, contents) VALUES (?, ?, ?)
     ON CONFLICT(scope) DO UPDATE SET saved_at = excluded.saved_at, contents = excluded.contents
     WHERE excluded.saved_at >= offline_shelves.saved_at`,
    scope,
    savedAt,
    JSON.stringify({ books, wishlist, savedAt }),
  );
}

export async function clearSnapshot(scope: string): Promise<void> {
  const db = await database(scope);
  await db.runAsync("DELETE FROM offline_shelves WHERE scope = ?", scope);
}
