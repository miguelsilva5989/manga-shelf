import { t } from "./i18n";
import { StoreLinks } from "./store-links";
import { useEffect, useState } from "react";
import { Heart, Check, Plus, Trash2, Search, BookOpen } from "lucide-react";
import {
  api,
  series,
  vol,
  validCode,
  standaloneLabel,
  languages,
  catalogName,
  type Book,
} from "./books";
import { Modal } from "./modal";

export function useWishlist() {
  const [items, setItems] = useState<Book[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = () =>
    api<Book[]>("wishlist")
      .then((list) => {
        setItems(list);
        setError("");
      })
      .catch(() => setError("Could not load wishlist."));
  useEffect(() => {
    const update = () => void reload();
    update();
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, []);
  const find = (b: Book) =>
    items.find(
      (x) =>
        (!!b.isbn && x.isbn === b.isbn) ||
        (series(b) === series(x) &&
          vol(x.volume) === vol(b.volume) &&
          !!x.standalone === !!b.standalone),
    );
  async function save(b: Book, remove = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const {
        title,
        volume,
        edition,
        kind,
        binding,
        isbn,
        language,
        standalone,
      } = b;
      const data = await api<Book[]>("wishlist" + (remove ? "/" + b.id : ""), {
        method: remove ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: remove
          ? undefined
          : JSON.stringify({
              title,
              volume,
              edition,
              kind,
              binding,
              isbn,
              language,
              standalone,
            }),
      });
      setItems(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { items, busy, error, reload, save, find };
}
export type Wishes = ReturnType<typeof useWishlist>;
export function WishButton({
  book,
  wishes,
  compact = false,
}: {
  book: Book;
  wishes: Wishes;
  compact?: boolean;
}) {
  const saved = wishes.find(book);
  const label = saved ? "On wishlist" : "Add to wishlist";
  return (
    <button
      type="button"
      className="wish-button"
      title={label}
      aria-label={
        label +
        " · " +
        book.title +
        (book.volume ? " · Vol. " + book.volume : "")
      }
      aria-pressed={!!saved}
      disabled={
        wishes.busy ||
        !!saved ||
        !book.title.trim() ||
        (!!book.isbn && !validCode(book.isbn))
      }
      onClick={() => wishes.save(book)}
    >
      {saved ? <Check /> : <Heart />}
      {!compact && label}
    </button>
  );
}
function WishCover({ book }: { book: Book }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="pick-cover">
      {failed ? (
        <BookOpen aria-label="Cover unavailable" />
      ) : (
        <img
          src={"/api/wishlist/" + book.id + "/cover"}
          alt={book.title + " cover"}
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

export function Wishlist({
  region,
  wishes,
  close,
  review,
  search,
}: {
  wishes: Wishes;
  close: () => void;
  region: string;
  review: (b: Book) => void;
  search: () => void;
}) {
  const [query, setQuery] = useState("");
  const items = wishes.items.filter((b) =>
    catalogName(b.title + b.isbn).includes(catalogName(query)),
  );
  return (
    <Modal title={t("Wishlist")} close={close} wide>
      <div className="wish-list">
        <div className="wish-head">
          <label className="search">
            <Search />
            <input
              placeholder={t("Filter wishlist")}
              aria-label={t("Filter wishlist")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button onClick={search}>
            <Plus />
            {t("Find a book")}
          </button>
        </div>
        {wishes.error && <p role="alert">{wishes.error}</p>}
        {!items.length && (
          <p>
            {query
              ? "No matching wishes."
              : "Save books from search or recommendations with the heart. They stay separate from your shelf."}
          </p>
        )}
        {items.map((b) => (
          <article key={b.id}>
            <WishCover book={b} />
            <div className="wish-details">
              <strong>{b.title}</strong>
              <p>
                {[
                  b.volume
                    ? "Vol. " + b.volume
                    : b.standalone
                      ? standaloneLabel(b)
                      : "Series",
                  languages[b.language || ""],
                  b.edition,
                  b.kind,
                  b.isbn,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="pick-actions">
              <div className="book-links">
                <StoreLinks book={b} region={region} />
              </div>
              <button onClick={() => review({ ...b, id: undefined })}>
                <Plus />
                {t("Review & add")}
              </button>
              <button
                className="icon"
                aria-label={"Remove from wishlist · " + b.title}
                disabled={wishes.busy}
                onClick={() => wishes.save(b, true)}
              >
                <Trash2 />
              </button>
            </div>
          </article>
        ))}
      </div>
    </Modal>
  );
}
