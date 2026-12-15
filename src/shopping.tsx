import { profile } from "./discover";
import { useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ShoppingBag,
  BookOpen,
} from "lucide-react";
import {
  releaseVolume,
  api,
  languages,
  validCode,
  series,
  type Collection,
  type Release,
} from "./books";

export function StoreSettings({
  stores,
  region,
  saved,
}: {
  stores: Record<string, string>;
  region: string;
  saved: (region: string) => void;
}) {
  const [draft, setDraft] = useState(region);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="store-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        setError("");
        try {
          const result = await api<{ region: string }>("marketplace", {
            method: "PUT",
            body: JSON.stringify({ region: draft }),
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(10000),
          });
          saved(result.region);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setSaving(false);
        }
      }}
    >
      <label className="field">
        Amazon marketplace
        <select
          value={draft}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
        >
          {Object.entries(stores)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([code, country]) => (
              <option key={code} value={code}>
                {country} · Amazon.{code}
              </option>
            ))}
        </select>
      </label>
      <p>
        Applies across your devices. Amazon and Google searches on Libristo.es
        use your edition’s ISBN. Check the language and format on the listing
        before ordering.
      </p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={saving || draft === region}>
        {saving ? "Saving…" : "Save marketplace"}
      </button>
    </form>
  );
}

function OrderLink({
  entry,
  language,
  region,
}: {
  entry: Release;
  language: string;
  region: string;
}) {
  if (!language || !validCode(entry.isbn)) return null;
  const shops = [
    {
      name: "Amazon." + region,
      url: "https://www.amazon." + region + "/s?k=" + entry.isbn,
    },
    {
      name: "Libristo",
      url:
        "https://www.google.com/search?" +
        new URLSearchParams({ q: "site:libristo.es " + entry.isbn }),
    },
  ];
  return (
    <>
      {shops.map(({ name, url }) => {
        const hint =
          name === "Libristo" ? " · Google search on Libristo.es" : "";
        return (
          <a
            key={name}
            className="order-link"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={
              "Find volume " +
              releaseVolume(entry) +
              " in " +
              language +
              " on " +
              name +
              " by ISBN " +
              entry.isbn +
              hint
            }
            title={language + " · ISBN " + entry.isbn + hint}
          >
            <ShoppingBag />
            {name}
            <ArrowUpRight />
          </a>
        );
      })}
    </>
  );
}

export function ShoppingOptions({
  group,
  region,
}: {
  group: Collection;
  region: string;
}) {
  const [selected, setSelected] = useState(0);
  const language = languages[group.first.language || ""];
  const options = [...group.missing, ...group.upcoming].filter((v) =>
    validCode(v.isbn),
  );
  const entry = options.find((v) => v.number === selected) ?? options[0];
  if (!language || !entry) return null;
  return (
    <div className="shop-edition">
      <select
        aria-label="Volume to find in stores"
        value={entry.number}
        onChange={(e) => setSelected(Number(e.target.value))}
      >
        {options.map((v) => (
          <option value={v.number} key={v.number}>
            Vol. {releaseVolume(v)} · {language}
            {group.upcoming.includes(v) ? " · Upcoming" : ""}
          </option>
        ))}
      </select>
      <OrderLink entry={entry} language={language} region={region} />
      <span>ISBN {entry.isbn}</span>
    </div>
  );
}

function ReleaseArt({ entry }: { entry: Release }) {
  const [failed, setFailed] = useState("");
  const cover =
    entry.cover ||
    (validCode(entry.isbn)
      ? "https://covers.openlibrary.org/b/isbn/" +
        entry.isbn +
        "-M.jpg?default=false"
      : "");
  return (
    <span className="release-art">
      {cover && failed !== cover ? (
        <img
          alt=""
          src={cover}
          referrerPolicy="no-referrer"
          onError={() => setFailed(cover)}
        />
      ) : (
        <BookOpen />
      )}
    </span>
  );
}

export function ReleaseTray({
  groups,
  region,
}: {
  groups: Collection[];
  region: string;
}) {
  const [all, setAll] = useState(false);
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem("releases-folded") === "yes";
    } catch {
      return false;
    }
  });
  const today = new Date();
  const end = new Date(today);
  end.setDate(end.getDate() + 90);
  const day = (d: Date) =>
    [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  const start = day(today),
    limit = day(end);
  const future = groups
    .flatMap((g) =>
      g.upcoming
        .filter((v) => v.date >= start)
        .map((entry) => ({ group: g, entry })),
    )
    .sort(
      (a, b) =>
        a.entry.date.localeCompare(b.entry.date) ||
        a.group.first.title.localeCompare(b.group.first.title),
    );
  if (!future.length) return null;
  const soon = future.filter(({ entry }) => entry.date <= limit);
  const showAll = all || !soon.length;
  const list = showAll ? future : soon;
  return (
    <section className="release-tray" aria-label="Release calendar">
      <div className="tray-heading">
        <h2>
          <button
            aria-expanded={!folded}
            aria-controls="release-list"
            onClick={() => {
              setFolded(!folded);
              try {
                localStorage.setItem("releases-folded", folded ? "no" : "yes");
              } catch {}
            }}
          >
            <CalendarDays />
            {showAll ? "Upcoming releases" : "Releasing soon"}{" "}
            <span>{list.length}</span>
            <ChevronDown />
          </button>
        </h2>
        {!folded && soon.length > 0 && future.length > soon.length && (
          <button className="release-range" onClick={() => setAll(!all)}>
            {all ? "Next 90 days" : "All dates · " + future.length}
          </button>
        )}
      </div>
      <div id="release-list" hidden={folded} className="release-list">
        {list.map(({ group, entry }) => {
          const book = group.first;
          const language = languages[book.language || ""];
          const info = profile(book);
          return (
            <article className="release-item" key={series(book) + entry.number}>
              <ReleaseArt entry={entry} />
              <div className="release-copy">
                <a
                  href={entry.url}
                  target="_blank"
                  rel="noreferrer"
                  title={"View " + group.report?.source + " listing"}
                >
                  <strong>{book.title}</strong>{" "}
                  <b>Vol. {releaseVolume(entry)}</b>
                </a>
                <span>
                  {info.mature && (
                    <b className="adult-text">{info.rating} · </b>
                  )}
                  {language} ·{" "}
                  {book.inferred || book.edition || group.report?.source}
                </span>
                <div className="release-order">
                  <time dateTime={entry.date}>
                    {new Date(entry.date + "T12:00:00Z").toLocaleDateString(
                      "en-GB",
                      {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        timeZone: "UTC",
                      },
                    )}
                  </time>
                  <OrderLink
                    entry={entry}
                    region={region}
                    language={language}
                  />
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
