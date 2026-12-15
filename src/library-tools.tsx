import { useEffect, useState } from "react";
import {
  Bell,
  BellRing,
  ArrowLeftRight,
  Wallet,
  Trophy,
  Download,
  Check,
  PawPrint,
} from "lucide-react";
import {
  api,
  series,
  languages,
  vol,
  type Book,
  type Collection,
} from "./books";
import { Modal } from "./modal";
import { ShelfKitten } from "./collection";
import { Alerts, releaseAlerts } from "./notifications";

const presets = {
  EUR: [12, 20, 24, 50],
  USD: [12, 20, 25, 50],
  GBP: [10, 16, 20, 42],
  CAD: [16, 26, 32, 65],
  AUD: [20, 32, 39, 80],
};
type Currency = keyof typeof presets;
export type Valuation = { currency: Currency; prices: Record<string, number> };
const formats = [
  "Paperback / unknown",
  "Omnibus",
  "Hardcover",
  "Deluxe hardcover",
];
function formatIndex(b: Book) {
  if (b.binding === "Deluxe hardcover" || /\bdeluxe\b/i.test(b.title)) return 3;
  if (b.binding === "Hardcover") return 2;
  if (/\bomnibus\b/i.test(b.title) || /^\d+[-–]\d+$/.test(b.volume)) return 1;
  return 0;
}
function estimate(groups: Collection[], { currency, prices }: Valuation) {
  let total = 0,
    custom = 0,
    listed = 0,
    estimated = 0;
  const money = (cents: number) =>
    new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  const rates = formats.map(
    (_, i) => prices[currency + i] ?? presets[currency][i] * 100,
  );
  const rows = groups
    .map((g) => {
      const key = currency + series(g.first);
      const costs = new Map(
        g.report?.releases.map((v) => [String(v.number), v.usd]),
      );
      let subtotal = 0;
      for (const b of g.items) {
        const list = currency === "USD" ? costs.get(b.volume) : undefined;
        if (prices[key] != null) {
          subtotal += prices[key];
          custom++;
        } else if (list) {
          subtotal += list;
          listed++;
        } else {
          subtotal += rates[formatIndex(b)];
          estimated++;
        }
      }
      total += subtotal;
      return { key, group: g, subtotal };
    })
    .sort((a, b) => a.group.first.title.localeCompare(b.group.first.title));
  return { total, money, custom, listed, estimated, rows };
}

function ValueEditor({
  groups,
  value,
  done,
}: {
  groups: Collection[];
  value: Valuation;
  done: (v: Valuation) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { currency, prices } = draft;
  const { total, money, custom, listed, estimated, rows } = estimate(
    groups,
    draft,
  );
  function field(key: string, name: string, placeholder: string) {
    return (
      <input
        key={key}
        type="number"
        step=".01"
        min="0"
        max="999999.99"
        inputMode="decimal"
        aria-label={name}
        defaultValue={prices[key] != null ? prices[key] / 100 : ""}
        placeholder={placeholder}
        onChange={(e) => {
          const updated = { ...prices };
          if (e.target.value === "") delete updated[key];
          else updated[key] = Math.round(e.target.valueAsNumber * 100);
          setDraft({ ...draft, prices: updated });
        }}
      />
    );
  }
  return (
    <form
      className="utility"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          done(
            await api<Valuation>("valuation", {
              method: "PUT",
              body: JSON.stringify(draft),
            }),
          );
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="value-head">
        <strong>{money(total)}</strong>
        <select
          aria-label="Currency"
          value={currency}
          onChange={(e) =>
            setDraft({ ...draft, currency: e.target.value as Currency })
          }
        >
          {Object.keys(presets).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <small>
        {estimated} by format · {custom} custom · {listed} publisher prices
      </small>
      <p>
        Estimated replacement cost. Adjust the sample prices per physical book.
        Currency choices have separate rates. USD uses available print list
        prices first.
      </p>
      {formats.map((f, i) => (
        <label className="rate" key={f}>
          <span>{f}</span>
          {field(currency + i, f, String(presets[currency][i]))}
        </label>
      ))}
      <details>
        <summary>Set prices by series · {rows.length}</summary>
        <p>
          These prices override all other rates. Clear a field to restore
          automatic estimates.
        </p>
        {rows.map(({ key, group: g, subtotal }) => (
          <label key={key} className="rate">
            <span>
              {g.first.title}
              <small>
                {[
                  languages[g.first.language || ""],
                  g.first.inferred || g.first.edition,
                  g.items.length + " books",
                  money(subtotal),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
            {field(key, g.first.title + " unit price", "Auto")}
          </label>
        ))}
      </details>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>
        Save prices
      </button>
    </form>
  );
}

function Transfer({
  books,
  done,
}: {
  books: Book[];
  done: (msg: string) => void;
}) {
  const [selected, setSelected] = useState<{
    file: File;
    items: Book[];
    skipped: number;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function preview(file?: File) {
    setSelected(undefined);
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      const list = await api<Book[]>("import?preview=1", {
        method: "POST",
        body: file,
      });
      const keys = new Set<string>(),
        codes = new Set<string>();
      const add = (b: Book) => {
        const key = series({ ...b, inferred: undefined }) + ":" + vol(b.volume);
        if (keys.has(key) || (b.isbn && codes.has(b.isbn))) return false;
        keys.add(key);
        codes.add(b.isbn);
        return true;
      };
      books.forEach(add);
      const items = list.filter(add);
      setSelected({ file, items, skipped: list.length - items.length });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const { added } = await api<{ added: number }>("import", {
        method: "POST",
        body: selected.file,
      });
      done(
        added +
          " added · " +
          (selected.items.length + selected.skipped - added) +
          " skipped",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="utility">
      <h3>Export {books.length} books</h3>
      <p>
        Book details and shelf labels only. Photos, price settings and accounts
        stay here. Catalog covers download again after import.
      </p>
      <div className="file-links">
        {["JSON", "CSV"].map((f) => (
          <a key={f} href={"/api/export?format=" + f.toLowerCase()} download>
            <Download />
            {f}
          </a>
        ))}
      </div>
      <h3>Import a library</h3>
      <p>
        Choose an exported file or a CSV with title and volume columns. Leave
        volume blank for one-shots. Existing books are kept.
      </p>
      <input
        type="file"
        aria-label="Import file"
        accept=".json,.csv"
        disabled={busy}
        onChange={(e) => preview(e.target.files?.[0])}
      />
      {selected && (
        <>
          <strong>
            {selected.items.length} new · {selected.skipped}{" "}
            {selected.skipped === 1 ? "duplicate" : "duplicates"} skipped
          </strong>
          <ol>
            {selected.items.slice(0, 5).map((b, i) => (
              <li key={i}>
                {b.title} · {b.volume ? "Vol. " + b.volume : "One-shot"}
              </li>
            ))}
          </ol>
          {selected.items.length > 5 && (
            <small>and {selected.items.length - 5} more</small>
          )}
          <button
            className="primary"
            disabled={busy || !selected.items.length}
            onClick={save}
          >
            Import {selected.items.length}{" "}
            {selected.items.length === 1 ? "book" : "books"}
          </button>
        </>
      )}
      {busy && <p role="status">Reading library…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function achievements(books: Book[], groups: Collection[]) {
  return [
    ["First paw print", books.length, 1, "books"],
    ["Shelf explorer", groups.length, 10, "collections"],
    ["One-shot wonder", books.filter((b) => !b.volume).length, 2, "one-shots"],
    [
      "World reader",
      new Set(books.map((b) => b.language).filter(Boolean)).size,
      2,
      "languages",
    ],
    [
      "Long story",
      Math.max(0, ...groups.map((g) => g.items.length)),
      10,
      "books in one collection",
    ],
    ["Cozy library", books.length, 50, "books"],
    ["Century cat", books.length, 100, "books"],
    ["Grand librarian", books.length, 500, "books"],
  ] as const;
}
const headings = {
  notifications: "Release notifications",
  achievements: "Collection achievements",
  transfer: "Import / export",
  valuation: "Estimated collection value",
};
type Panel = keyof typeof headings;
export function LibraryTools({
  books,
  groups,
  initial,
  finished,
}: {
  books: Book[];
  groups: Collection[];
  initial: Valuation;
  finished: (msg: string) => void;
}) {
  const [panel, setPanel] = useState<Panel | undefined>(() =>
    location.hash === "#notifications" ? "notifications" : undefined,
  );
  const [value, setValue] = useState(initial);
  const { money, total } = estimate(groups, value);
  const awards = achievements(books, groups);
  const unlocked = awards.filter(([, n, goal]) => n >= goal).length;
  const events = releaseAlerts(groups);
  const [seen, setSeen] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("release-read") || "[]");
      return Array.isArray(ids) ? ids : [];
    } catch {
      return [];
    }
  });
  const unread = events.filter((e) => !seen.includes(e.id)).length;
  function close() {
    if (location.hash === "#notifications")
      history.replaceState(null, "", location.pathname);
    setPanel(undefined);
  }
  useEffect(() => {
    const show = () => {
      if (location.hash === "#notifications") setPanel("notifications");
    };
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, []);
  return (
    <>
      <nav className="library-tools" aria-label="Library tools">
        <button
          title="Estimated collection value"
          aria-label={"Estimated collection value " + money(total)}
          onClick={() => setPanel("valuation")}
        >
          <Wallet />
          <span>Est. value</span>
          <b>≈ {money(total)}</b>
        </button>
        <button
          title="Release notifications"
          aria-label={"Release notifications, " + unread + " unread"}
          onClick={() => setPanel("notifications")}
        >
          {unread ? <BellRing /> : <Bell />}
          <span>Releases</span>
          {unread > 0 && <b>{unread}</b>}
        </button>
        <button
          title="Collection achievements"
          aria-label={"Collection achievements, " + unlocked + " unlocked"}
          onClick={() => setPanel("achievements")}
        >
          <Trophy />
          <span>Achievements</span>
          <b>
            {unlocked}/{awards.length}
          </b>
        </button>
        <button
          title="Import / export"
          aria-label="Import / export"
          onClick={() => setPanel("transfer")}
        >
          <ArrowLeftRight />
          <span>Import / export</span>
        </button>
      </nav>
      {panel && (
        <Modal title={headings[panel]} close={close}>
          {panel === "valuation" && (
            <ValueEditor
              groups={groups}
              value={value}
              done={(v) => {
                setValue(v);
                close();
              }}
            />
          )}
          {panel === "transfer" && (
            <Transfer
              books={books}
              done={(msg) => {
                close();
                finished(msg);
              }}
            />
          )}
          {panel === "notifications" && (
            <Alerts
              events={events}
              seen={seen}
              mark={() => {
                const ids = events.map((e) => e.id);
                setSeen(ids);
                try {
                  localStorage.setItem("release-read", JSON.stringify(ids));
                } catch {}
              }}
            />
          )}
          {panel === "achievements" && (
            <section className="utility">
              <div className="awards-head">
                <ShelfKitten />
                <strong>
                  {unlocked} of {awards.length} unlocked
                </strong>
              </div>
              {awards.map(([name, n, goal, unit]) => (
                <div key={name} className="award" data-complete={n >= goal}>
                  {n >= goal ? <Check /> : <PawPrint />}
                  <div>
                    <strong>{name}</strong>
                    <small>
                      {Math.min(n, goal)} / {goal} {unit}
                    </small>
                    <progress
                      aria-label={name}
                      max={goal}
                      value={Math.min(n, goal)}
                    />
                  </div>
                </div>
              ))}
            </section>
          )}
        </Modal>
      )}
    </>
  );
}
