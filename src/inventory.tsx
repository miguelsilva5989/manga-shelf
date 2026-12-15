import { t, quantity } from "./i18n";
import { locationsChanged } from "./locations";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, MapPin, ScanBarcode } from "lucide-react";
import {
  api,
  group,
  languages,
  normal,
  ownedRelease,
  standaloneLabel,
  type Book,
} from "./books";
import { Barcode } from "./camera";
import "./inventory.css";

type Copy = Book & { id: number };
type Locations = Record<number, string>;
const auditKey = "shelf.audit.checked";
const byTitle = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
const name = (b: Book) =>
  b.title + " · " + (b.volume ? "Vol. " + b.volume : standaloneLabel(b));
const countBooks = (n: number) => quantity(n, "{count} book", "{count} books");

function resumeAudit(): Set<number> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(auditKey) || "[]"));
  } catch {
    return new Set();
  }
}

function AuditBook({ book, location }: { book: Copy; location?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <span className="audit-cover">
        {!failed && (book.cover || book.artwork) ? (
          <img
            alt=""
            loading="lazy"
            src={
              "/api/books/" +
              book.id +
              "/cover?v=" +
              (book.cover || (book.fallbackArt ? "fallback" : "catalog"))
            }
            onError={() => setFailed(true)}
          />
        ) : (
          <BookOpen size={17} />
        )}
      </span>
      <span className="audit-copy">
        <strong>{name(book)}</strong>
        <span>
          {[t(languages[book.language || ""] || ""), book.edition, book.binding]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span>
          <MapPin size={12} />
          {location || t("Unassigned")}
        </span>
      </span>
    </>
  );
}

export function Inventory({ books }: { books: Book[] }) {
  const [locations, setLocations] = useState<Locations>();
  const [checked, setChecked] = useState(resumeAudit);
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("all");
  const [status, setStatus] = useState("All");
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState<Copy[]>();
  const [destination, setDestination] = useState("");
  const [clear, setClear] = useState(false);
  const [saving, setSaving] = useState(false);
  const copies = useMemo(
    () =>
      books
        .filter((b): b is Copy => !!b.id)
        .sort(
          (a, b) =>
            byTitle.compare(a.title, b.title) ||
            byTitle.compare(a.volume, b.volume),
        ),
    [books],
  );

  function load() {
    setError("");
    api<Locations>("inventory")
      .then(setLocations)
      .catch((e) => setError(e.message));
  }
  useEffect(load, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(auditKey, JSON.stringify([...checked]));
    } catch {
      /* Private browsing may disable storage. */
    }
  }, [checked]);

  if (!locations)
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button className="full" onClick={load}>
          {t("Try again")}
        </button>
      </>
    ) : (
      <p role="status">{t("Loading locations…")}</p>
    );
  if (!copies.length)
    return (
      <p className="muted">{t("Add books to your shelf to start an audit.")}</p>
    );

  const places = [...new Set(Object.values(locations))].sort(byTitle.compare);
  const query = normal(search);
  const isbnQuery = query.replace(/[\s-]/g, "") || query;
  const matches = copies.filter(
    (b) =>
      (scope === "all" || (locations[b.id] || "") === scope.slice(1)) &&
      (!query ||
        normal(
          [
            b.title,
            b.volume,
            b.label,
            b.edition,
            b.kind,
            languages[b.language || ""],
            locations[b.id],
          ].join(" "),
        ).includes(query) ||
        (!!b.isbn && b.isbn.includes(isbnQuery))),
  );
  const found = matches.filter((b) => checked.has(b.id));
  const visible =
    status === "All"
      ? matches
      : status === "Checked"
        ? found
        : matches.filter((b) => !checked.has(b.id));
  const allChecked =
    visible.length > 0 && visible.every((b) => checked.has(b.id));

  function mark(items: number[], value: boolean) {
    setChecked((prev) => {
      const next = new Set(prev);
      for (const id of items) {
        if (value) next.add(id);
        else next.delete(id);
      }
      return next;
    });
    setNotice("");
  }

  if (scanning)
    return (
      <div className="shelf-audit">
        <button className="audit-back" onClick={() => setScanning(false)}>
          <ArrowLeft /> {t("Back to audit")}
        </button>
        <Barcode
          inventory
          onRead={(code) => {
            setScanning(false);
            const book =
              copies.find((b) => b.isbn === code) ||
              ownedRelease(code, group(copies));
            if (!book?.id) {
              setNotice(
                "No unique match for " +
                  code +
                  ". Find the book by title and check it manually.",
              );
              return;
            }
            if (!checked.has(book.id)) mark([book.id], true);
            setNotice(
              (checked.has(book.id) ? "Already checked · " : "Checked · ") +
                name(book) +
                " · " +
                (locations[book.id] || t("Unassigned")) +
                (book.isbn ? "" : " · Matched by release ISBN"),
            );
          }}
        />
      </div>
    );

  if (review) {
    const next = clear ? "" : destination.trim().replace(/\s+/g, " ");
    const changed =
      !clear && !next
        ? review
        : review.filter((b) => (locations[b.id] || "") !== next);
    return (
      <form
        className="shelf-audit"
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving || (!clear && !next) || !changed.length) return;
          setSaving(true);
          try {
            const result = await api<{ updated: number; location: string }>(
              "inventory",
              {
                method: "PUT",
                body: JSON.stringify({
                  books: changed.map((b) => ({
                    id: b.id,
                    location: locations[b.id] || "",
                  })),
                  location: next,
                }),
              },
            );
            const updated = { ...locations };
            for (const book of changed) {
              if (result.location) updated[book.id] = result.location;
              else delete updated[book.id];
            }
            setLocations(updated);
            locationsChanged();
            setNotice(
              result.location
                ? "Moved " +
                    countBooks(result.updated) +
                    " to " +
                    result.location +
                    "."
                : "Cleared locations for " + countBooks(result.updated) + ".",
            );
            setReview(undefined);
            if (
              scope !== "all" &&
              scope !== "-" &&
              !Object.values(updated).includes(scope.slice(1))
            )
              setScope("all");
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="audit-actions">
          <button
            type="button"
            className="audit-back"
            disabled={saving}
            onClick={() => {
              setReview(undefined);
              setError("");
            }}
          >
            <ArrowLeft />
            {t("Back")}
          </button>
          <strong>
            {t("Review")} {countBooks(review.length)}
          </strong>
        </div>
        <div className="audit-list">
          {review.map((book) => (
            <div className="audit-row" key={book.id}>
              <AuditBook book={book} location={locations[book.id]} />
            </div>
          ))}
        </div>
        <label className="audit-field">
          {t("New physical location")}
          <input
            disabled={saving || clear}
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            maxLength={100}
            placeholder={t("Bookcase A · Shelf 2")}
            list="audit-places"
          />
          <datalist id="audit-places">
            {places.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        {review.some((b) => locations[b.id]) && (
          <label className="audit-clear">
            <input
              type="checkbox"
              checked={clear}
              disabled={saving}
              onChange={(e) => setClear(e.target.checked)}
            />
            {t("Clear locations instead")}
          </label>
        )}
        <p>
          {!changed.length
            ? "All selected books are already here."
            : changed.length < review.length
              ? "Skipping " +
                countBooks(review.length - changed.length) +
                " already at this location."
              : t("Custom shelf groups stay the same.")}
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          className="primary"
          disabled={saving || (!next && !clear) || !changed.length}
        >
          {saving
            ? t("Saving…")
            : clear
              ? "Clear location for " + countBooks(changed.length)
              : t("Move") + " " + countBooks(changed.length)}
        </button>
      </form>
    );
  }

  return (
    <div className="shelf-audit">
      <div className="audit-actions">
        <strong>
          {t("{found} of {total} checked", {
            found: found.length,
            total: matches.length,
          })}
        </strong>
        <select
          aria-label={t("Physical location")}
          value={scope}
          onChange={(e) => {
            setScope(e.target.value);
            setNotice("");
          }}
        >
          <option value="all">{t("All locations")}</option>
          <option value="-">{t("Unassigned")}</option>
          {places.map((p) => (
            <option key={p} value={"-" + p}>
              {p}
            </option>
          ))}
        </select>
      </div>
      <progress
        aria-label="Shelf audit progress"
        value={found.length}
        max={matches.length || 1}
      />
      <div className="audit-actions">
        <input
          type="search"
          aria-label={t("Search audit")}
          placeholder={t("Title, shelf or ISBN")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setNotice("");
          }}
        />
        <button onClick={() => setScanning(true)}>
          <ScanBarcode /> {t("Scan")}
        </button>
      </div>
      <div className="audit-status">
        {["All", "Checked", "Not checked"].map((filter) => (
          <button
            key={t(filter)}
            aria-pressed={status === filter}
            onClick={() => setStatus(filter)}
          >
            {t(filter)}
          </button>
        ))}
      </div>
      {notice && <p role="status">{notice}</p>}
      <div className="audit-actions">
        <span>{countBooks(visible.length)}</span>
        <button
          className="audit-back"
          disabled={!visible.length}
          onClick={() =>
            mark(
              visible.map((b) => b.id),
              !allChecked,
            )
          }
        >
          {allChecked ? t("Uncheck all shown") : t("Check all shown")}
        </button>
      </div>
      <div className="audit-list">
        {visible.map((book) => (
          <label key={book.id} className="audit-row">
            <input
              type="checkbox"
              checked={checked.has(book.id)}
              onChange={(e) => mark([book.id], e.target.checked)}
            />
            <AuditBook book={book} location={locations[book.id]} />
          </label>
        ))}
        {!visible.length && (
          <p>
            {status === "Not checked" && matches.length
              ? t("Every book in this search is checked.")
              : t("No books match these filters.")}
          </p>
        )}
      </div>
      <p>
        {found.length
          ? t(
              "Only checked books in this search will move. Checks stay in this tab.",
            )
          : t(
              "Check books as you find them, then assign a physical location. Checks stay in this tab.",
            )}
      </p>
      <button
        className="primary"
        disabled={!found.length}
        onClick={() => {
          setDestination("");
          setClear(false);
          setReview(found);
        }}
      >
        <MapPin />
        {found.length
          ? t("Review move") + " · " + countBooks(found.length)
          : t("Move checked books")}
      </button>
    </div>
  );
}
