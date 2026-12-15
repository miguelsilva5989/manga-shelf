import {t} from "./i18n";
import { useEffect, useState } from "react";
import { BookOpen, Check, ChevronDown, HandHeart, Star } from "lucide-react";
import { api, languages, standaloneLabel, type Book } from "./books";
import "./tracking.css";

const statuses = {
  reading: "Reading",
  completed: "Read",
  unread: "Unread",
};
type Status = keyof typeof statuses;
const filters = { ...statuses, loan: "On loan", rated: "Rated" };
type Filter = keyof typeof filters;
type Progress = { status: Status; page: number };
type Loan = { borrower: string; lentOn: string };
type Entry = Progress & Loan & { id: number; stars: number; review: string };
const initial = {
  status: "unread",
  page: 0,
  borrower: "",
  lentOn: "",
  stars: 0,
  review: "",
} as const;

const changed = "shelf-tracking-changed";

// Only mounted panels and open dialogs hold loan data. Never put it in
// local storage or in the book objects passed to exports and search providers.
export function useTracking(active: boolean) {
  const [entries, setEntries] = useState<Map<number, Entry>>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) {
      setEntries(undefined);
      return;
    }
    let pending: AbortController | undefined;
    function load() {
      pending?.abort();
      pending = new AbortController();
      const { signal } = pending;
      setError("");
      api<Entry[]>("tracking", { signal })
        .then((rows) => {
          if (!signal.aborted) {
            pending = undefined;
            setEntries(new Map(rows.map((row) => [row.id, row])));
          }
        })
        .catch(() => {
          if (!signal.aborted)
            setError("Could not load reading progress and loans.");
        });
    }
    function updated(event: Event) {
      const row = (event as CustomEvent<Entry>).detail;
      if (pending && !pending.signal.aborted) {
        pending.abort();
        load();
      }
      setEntries((current) => current && new Map(current).set(row.id, row));
    }
    load();
    window.addEventListener("focus", load);
    window.addEventListener(changed, updated);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", load);
      window.removeEventListener(changed, updated);
    };
  }, [active, attempt]);
  return { entries, error, retry: () => setAttempt((n) => n + 1) };
}

function TrackingMessage({
  tracking,
}: {
  tracking: ReturnType<typeof useTracking>;
}) {
  if (tracking.error)
    return (
      <p role="alert">
        {tracking.error} <button onClick={tracking.retry}>{t("Try again")}</button>
      </p>
    );
  return (
    <p role="status" className="muted">
      Loading progress…
    </p>
  );
}

function readingLabel({ status, page }: Progress) {
  return status === "reading" && page ? t("Page")+" " + page : t(statuses[status]);
}

export function TrackingBadge({ entry }: { entry?: Entry }) {
  if (!entry || (entry.status === "unread" && !entry.borrower && !entry.stars))
    return null;
  return (
    <span className="tracking-badge">
      {entry.status !== "unread" && (
        <span>
          {entry.status === "completed" ? <Check /> : <BookOpen />}
          {readingLabel(entry)}
        </span>
      )}
      {entry.stars > 0 && (
        <span>
          <Star fill="currentColor" />
          {entry.stars}/5
        </span>
      )}
      {entry.borrower && (
        <span>
          <HandHeart /> {t("On loan")}
        </span>
      )}
    </span>
  );
}

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function loanSummary(entry: Loan) {
  return (
    entry.borrower +
    " · " +
    new Date(entry.lentOn + "T00:00:00").toLocaleDateString(undefined, {
      dateStyle: "medium",
    })
  );
}

export function TrackingControls({
  id,
  tracking,
  onSaved,
}: {
  id: number;
  tracking: ReturnType<typeof useTracking>;
  onSaved?: (message: string) => void;
}) {
  if (!tracking.entries || tracking.error)
    return <TrackingMessage tracking={tracking} />;
  const entry = tracking.entries.get(id) || { ...initial, id };
  return <Editor key={JSON.stringify(entry)} entry={entry} onSaved={onSaved} />;
}

function Editor({
  entry,
  onSaved,
}: {
  entry: Entry;
  onSaved?: (message: string) => void;
}) {
  const [status, setStatus] = useState(entry.status);
  const [page, setPage] = useState(entry.page ? String(entry.page) : "");
  const [borrower, setBorrower] = useState("");
  const [lentOn, setLentOn] = useState(today);
  const [stars, setStars] = useState(entry.stars);
  const [review, setReview] = useState(entry.review);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bookmark = status === "reading" ? Number(page) : 0;
  const progressChanged = status !== entry.status || bookmark !== entry.page;
  const reviewChanged = stars !== entry.stars || review.trim() !== entry.review;
  const lending = !!borrower.trim();
  const dirty = progressChanged || reviewChanged || lending;
  async function save(returned = false) {
    setBusy(true);
    setError("");
    try {
      const result = await api<Entry>("books/" + entry.id + "/tracking", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(progressChanged && { status, page: bookmark }),
          ...(reviewChanged && { stars, review }),
          ...(lending && { borrower: borrower.trim(), lentOn }),
          ...(returned && { borrower: "", lentOn: "" }),
        }),
      });
      window.dispatchEvent(new CustomEvent(changed, { detail: result }));
      onSaved?.(returned ? "Book returned." : "Changes saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your changes.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="tracking-editor"
      aria-label="Reading, review and lending"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !busy) void save();
      }}
    >
      <div className="tracking-fields">
        <label>
          {t("Reading status")}
          <select
            value={status}
            disabled={busy}
            onChange={(e) => setStatus(e.target.value as Status)}
          >
            {Object.entries(statuses).map(([key, label]) => (
              <option key={key} value={key}>
                {t(label)}
              </option>
            ))}
          </select>
        </label>
        {status === "reading" && (
          <label>
            {t("Current page")}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={99999}
              placeholder={t("Optional")}
              value={page}
              disabled={busy}
              onChange={(e) => setPage(e.target.value)}
            />
          </label>
        )}
      </div>
      <div className="tracking-stars" role="group" aria-label="Your rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            type="button"
            key={n}
            disabled={busy}
            aria-pressed={n === stars}
            aria-label={n === 1 ? "1 star" : n + " stars"}
            onClick={() => setStars(stars === n ? 0 : n)}
          >
            <Star fill={n <= stars ? "currentColor" : "none"} />
          </button>
        ))}
        {stars > 0 && (
          <button type="button" disabled={busy} onClick={() => setStars(0)}>
            {t("Clear")}
          </button>
        )}
      </div>
      <details open={!!entry.review}>
        <summary>{t("Private review")}</summary>
        <textarea
          disabled={busy}
          aria-label={t("Private review")}
          rows={3}
          maxLength={1000}
          value={review}
          placeholder={t("What did you think?")}
          onChange={(e) => setReview(e.target.value)}
        />
      </details>
      {entry.borrower ? (
        <div className="tracking-return">
          <span>{t("On loan to")} {loanSummary(entry)}</span>
          <button
            type="button"
            disabled={busy || dirty}
            onClick={() => void save(true)}
          >
            {t("Mark returned")}
          </button>
        </div>
      ) : (
        <details>
          <summary>{t("Lend this book")}</summary>
          <div className="tracking-fields">
            <label>
              {t("Borrower")}
              <input
                autoComplete="off"
                maxLength={100}
                placeholder={t("Name")}
                value={borrower}
                disabled={busy}
                onChange={(e) => setBorrower(e.target.value)}
              />
            </label>
            <label>
              {t("Lent on")}
              <input
                type="date"
                required={lending}
                max={today()}
                value={lentOn}
                disabled={busy}
                onChange={(e) => setLentOn(e.target.value)}
              />
            </label>
          </div>
        </details>
      )}
      {dirty && (
        <button className="primary" disabled={busy}>
          <Check /> {t("Save changes")}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function useLoanCount(bookCount: number) {
  const [count, setCount] = useState<number>();
  useEffect(() => {
    let request: AbortController;
    const refresh = () => {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      // Older servers return all entries even when a count is requested.
      api<number | Entry[]>("tracking?count=loans", { signal })
        .then((n) => {
          if (!signal.aborted)
            setCount(
              Array.isArray(n) ? n.filter((entry) => entry.borrower).length : n,
            );
        })
        .catch(() => {
          if (!signal.aborted) setCount(undefined);
        });
    };
    refresh();
    window.addEventListener(changed, refresh);
    window.addEventListener("focus", refresh);
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    return () => {
      clearInterval(timer);
      request.abort();
      window.removeEventListener(changed, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [bookCount]);
  return count;
}
export function TrackingPanel({ books,loans }: { books: Book[]; loans?:boolean }) {
  const tracking = useTracking(true);
  const [filter, setFilter] = useState<Filter>(loans?"loan":"reading");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number>();
  const [notice, setNotice] = useState("");
  if (!tracking.entries || tracking.error)
    return <TrackingMessage tracking={tracking} />;
  const byFilter: Record<Filter, Book[]> = {
    reading: [],
    completed: [],
    unread: [],
    loan: [],
    rated: [],
  };
  for (const book of books) {
    if (!book.id) continue;
    const entry = tracking.entries.get(book.id);
    byFilter[entry?.status ?? "unread"].push(book);
    if (entry?.borrower) byFilter.loan.push(book);
    if (entry?.stars) byFilter.rated.push(book);
  }
  const current = byFilter[filter];
  const search = query.trim().toLowerCase();
  const matches = current.filter((book) =>
    [
      book.title,
      book.volume,
      book.isbn,
      book.edition,
      tracking.entries?.get(book.id!)?.borrower,
    ]
      .join(" ")
      .toLowerCase()
      .includes(search),
  );
  return (
    <div className="tracking-panel">
      <div
        className="tracking-filters"
        role="group"
        aria-label="Filter by reading status or loan"
      >
        {(Object.keys(filters) as Filter[]).map((key) => (
          <button
            key={key}
            aria-pressed={key === filter}
            onClick={() => {
              setFilter(key);
              setOpen(undefined);
              setNotice("");
              setQuery("");
            }}
          >
            <strong>{byFilter[key].length}</strong>
            {t(filters[key])}
          </button>
        ))}
      </div>
      {!!current.length && (
        <input
          type="search"
          autoComplete="off"
          aria-label={t("Search books or borrowers")}
          placeholder={t("Search title, ISBN or borrower")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setNotice("");
          }}
        />
      )}
      {notice && (
        <p role="status" className="tracking-notice">
          {notice}
        </p>
      )}
      {!matches.length && (
        <p className="muted">
          {search
            ? t("No matches in this list.") : filter==="loan"?t("No books on loan.")
            : t("No books here yet. Open a volume on your shelf to update its reading status or lend it out.")}
        </p>
      )}
      {matches.map((book) => {
        const id = book.id!;
        const entry = tracking.entries?.get(id) || initial;
        return (
          <div key={id} className="tracking-item">
            <button
              aria-expanded={id === open}
              onClick={() => {
                setOpen(id === open ? undefined : id);
                setNotice("");
              }}
            >
              {book.cover || book.artwork ? (
                <img
                  loading="lazy"
                  src={
                    "/api/books/" + id + "/cover?v=" + (book.cover || "catalog")
                  }
                  alt=""
                />
              ) : (
                <BookOpen />
              )}
              <span>
                <strong>{book.title}</strong>
                <span>
                  {[
                    book.volume ? "Vol. " + book.volume : standaloneLabel(book),
                    t(languages[book.language || ""] || ""),
                    book.inferred || book.edition,
                    readingLabel(entry),
                    entry.stars ? "★ " + entry.stars + "/5" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {entry.review && (
                  <span className="tracking-review">{entry.review}</span>
                )}
                {entry.borrower && <span>{t("On loan to")} {loanSummary(entry)}</span>}
              </span>
              <ChevronDown />
            </button>
            {id === open && (
              <TrackingControls
                id={id}
                tracking={tracking}
                onSaved={setNotice}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
