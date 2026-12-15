import { ReleaseProgress, useReleaseCheck } from "./release-check";
import { AskButton } from "./ask-context";
import { t, quantity } from "./i18n";
import { hint } from "./help";
import {
  LocationField,
  VolumeLocation,
  locationsChanged,
  locationMove,
  useLocations,
} from "./locations";
import { Description, SeriesSummary } from "./description";
import { ageGroups, profile, ratings, genres, Guidance } from "./discover";
import { ShoppingOptions } from "./shopping";
import { Modal } from "./modal";
import { TrackingBadge, TrackingControls, useTracking } from "./tracking";
import { preparePhoto } from "./camera";
import { useState, useRef, useEffect } from "react";
import {
  MapPin,
  Pin,
  ShieldAlert,
  Tags,
  Sparkles,
  ImagePlus,
  Languages,
  Building2,
  FolderHeart,
  Library,
  Clock3,
  BookCopy,
  BookmarkMinus,
  Minus,
  type LucideIcon,
  LayoutGrid,
  Rows3,
  ArrowDownAZ,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  PencilLine,
  Trash2,
  FolderPen,
  RefreshCw,
  ArrowUpRight,
  Plus,
  Layers3,
} from "lucide-react";
import {
  api,
  normal,
  releaseVolume,
  vol,
  standaloneLabel,
  series,
  kinds,
  languages,
  ranges,
  type Book,
  type Collection,
  type Release,
} from "./books";
import { Spines } from "./art";

export function Classification({
  book,
  change,
}: {
  book: Book;
  change: (patch: Partial<Book>) => void;
}) {
  return (
    <div className="fields classify">
      <label>
        {t("Language")}
        <select
          value={book.language || ""}
          onChange={(e) => change({ language: e.target.value })}
        >
          <option value="">{t("Unspecified")}</option>
          {Object.entries(languages).map(([code, name]) => (
            <option key={code} value={code}>
              {t(name)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Type")}
        <select
          value={book.kind || "Manga"}
          onChange={(e) => change({ kind: e.target.value })}
        >
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
// A small calico peeks over the shelf edge.
export function ShelfKitten({ onShelf = false }: { onShelf?: boolean }) {
  return (
    <svg className="kitten" viewBox="0 0 74 40" fill="none" aria-hidden="true">
      <g
        stroke="#553631"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g className="kitten-head">
          <path
            fill="#fff5da"
            d="M12 30Q8 23 14 15L15 4Q16 1 19 3L29 10Q37 8 44 10L54 3Q57 1 58 5L59 16Q65 23 60 30Z"
          />
          <path
            stroke="none"
            fill="#eea26a"
            d="M14 16L16 4Q16 2 19 4L29 11L35 10Q29 19 14 16Z"
          />
          <path
            stroke="none"
            fill="#70504a"
            d="M44 11L55 4Q57 3 57 6L58 17Q48 16 44 11Z"
          />
          <path stroke="#ff9c8b" strokeWidth="3" d="M20 24h3m26 0h3" />
          <path d="M33 23q1 4 3-1 2 5 4 1m-5-2h2M4 23l10 1m-9 5 8-2m46-3 10-1m-9 4 8 2" />
          <path className="kitten-lids" d="M24 19q2 4 5 0m14 0q2 4 5 0" />
          {onShelf && (
            <g className="kitten-eyes" fill="#432820" stroke="none" opacity="0">
              <ellipse cx="26.5" cy="19" rx="2.6" ry="3.3" />
              <ellipse cx="45.5" cy="19" rx="2.6" ry="3.3" />
              <circle cx="25.7" cy="17.8" r="1" fill="white" />
              <circle cx="44.7" cy="17.8" r="1" fill="white" />
            </g>
          )}
        </g>
        <path fill="#fff5da" d="M17 31c0-7 12-7 12 0s-12 7-12 0Z" />
        <path strokeWidth="1.2" d="M21 33v2m4-2v2" />
        <g className="kitten-paw">
          <path fill="#fff5da" d="M43 31c0-7 12-7 12 0s-12 7-12 0Z" />
          <path className="kitten-toes" strokeWidth="1.2" d="M47 33v2m4-2v2" />
          {onShelf && (
            <g className="kitten-pads" stroke="none" fill="#fa8a8b" opacity="0">
              <ellipse cx="49" cy="32.4" rx="2.5" ry="1.8" />
              <circle cx="46.4" cy="30" r="1" />
              <circle cx="49" cy="29" r="1" />
              <circle cx="51.6" cy="30" r="1" />
            </g>
          )}
        </g>
      </g>
      <path
        className="kitten-star"
        fill="#f3a75c"
        d="M67 5q0 7 6 7-6 0-6 7 0-7-6-7 6 0 6-7Z"
      />
      {onShelf && (
        <path
          className="kitten-heart"
          opacity="0"
          fill="#ff798b"
          d="M5 14C3 12-3 8 0 5Q2 3 5 6Q8 3 10 5C13 8 7 12 5 14Z"
        />
      )}
    </svg>
  );
}
function Cover({ book, release }: { book: Book; release?: Release }) {
  const isbn = book.isbn || release?.isbn;
  const sources = [
    (book.cover || book.artwork) &&
      "/api/books/" +
        book.id +
        "/cover?v=" +
        (book.cover || (book.fallbackArt ? "fallback" : "catalog")),
    release?.cover,
    isbn &&
      "https://covers.openlibrary.org/b/isbn/" + isbn + "-M.jpg?default=false",
  ].filter((s): s is string => !!s);
  const [failed, setFailed] = useState<string[]>([]);
  const src = sources.find((s) => s && !failed.includes(s));
  return (
    <span
      className="jacket"
      data-art-book={book.kind === "Art book" || undefined}
    >
      {src ? (
        <img
          loading="lazy"
          referrerPolicy="no-referrer"
          src={src}
          onError={() => setFailed((f) => [...f, src])}
          alt={
            book.title +
            (book.volume ? ", volume " + book.volume : "") +
            " cover"
          }
        />
      ) : (
        <span className="plain-cover" title="No cover available">
          <ShelfKitten />
          <b>{book.title}</b>
          <span>{book.volume}</span>
        </span>
      )}
    </span>
  );
}
const groupNames = {
  kind: "Type",
  language: "Language",
  edition: "Publisher",
  label: "Custom shelf",
  genre: "Genre",
  all: "All series",
};
const sortNames = {
  title: "Title A–Z",
  recent: "Recently added",
  size: "Most volumes",
  missing: "Most missing",
  rating: "Age rating",
};
const groupIcons = {
  kind: Layers3,
  language: Languages,
  edition: Building2,
  label: FolderHeart,
  genre: Tags,
  all: Library,
};
const sortIcons = {
  title: ArrowDownAZ,
  recent: Clock3,
  size: BookCopy,
  missing: BookmarkMinus,
  rating: ShieldAlert,
};
const sizes = ["tiny", "small", "medium", "large"] as const;
const cardSizes = {
  tiny: "Tiny",
  small: "Small",
  medium: "Medium",
  large: "Large",
};
const layouts = { gallery: "Cover gallery", details: "Detailed cards" };
export function usePreference<T extends string>(
  key: string,
  choices: Record<T, unknown>,
  initial: NoInfer<T>,
) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved && Object.hasOwn(choices, saved)) return saved as T;
    } catch {}
    return initial;
  });
  function change(next: T) {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {}
  }
  return [value, change] as const;
}
type Props = {
  recommend: (book: Book) => void;
  groups: Collection[];
  region: string;
  refresh: () => Promise<void>;
  edit: (b: Book) => void;
  add: (b: Book) => void;
  notify: (msg: string) => void;
};
function IconChoices<T extends string>({
  name,
  options,
  icons,
  value,
  change,
}: {
  name: string;
  options: Record<T, string>;
  icons: Record<T, LucideIcon>;
  value: T;
  change: (v: T) => void;
}) {
  return (
    <div className="choices" role="group" aria-label={t(name)}>
      <span className="choice-caption">
        {t(name)} <b>{t(options[value])}</b>
      </span>
      <div className="icon-strip">
        {(Object.keys(options) as T[]).map((key) => {
          const Icon: LucideIcon = icons[key];
          const label = t(name) + " " + t(options[key]);
          return (
            <button
              key={key}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={key === value}
              onClick={() => change(key)}
            >
              <Icon />
              <span>{t(options[key])}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
function CardScale({
  size,
  change,
}: {
  size: keyof typeof cardSizes;
  change: (v: keyof typeof cardSizes) => void;
}) {
  const index = sizes.indexOf(size);
  return (
    <div className="cover-scale" role="group" aria-label="Card sizes">
      <span>{t("Card size")}</span>
      <button
        aria-label="Smaller cards"
        title="Smaller cards"
        disabled={index === 0}
        onClick={() => change(sizes[index - 1])}
      >
        <Minus />
      </button>
      <input
        aria-label={t("Card size")}
        type="range"
        min="0"
        max={sizes.length - 1}
        step="1"
        value={index}
        aria-valuetext={cardSizes[size]}
        title={cardSizes[size] + " cards"}
        onChange={(e) => change(sizes[e.target.valueAsNumber])}
      />
      <button
        aria-label="Larger cards"
        title="Larger cards"
        disabled={index === sizes.length - 1}
        onClick={() => change(sizes[index + 1])}
      >
        <Plus />
      </button>
    </div>
  );
}
type GroupBy = keyof typeof groupNames;
export type ShelfPins = Partial<Record<GroupBy, string[]>>;

export function useShelfPins(initial: ShelfPins, notify: Props["notify"]) {
  const [pins, setPins] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (saving) return;
    const controller = new AbortController();
    function sync() {
      api<ShelfPins>("pins", { signal: controller.signal })
        .then((next) => {
          if (!controller.signal.aborted) setPins(next);
        })
        .catch(() => {});
    }
    window.addEventListener("focus", sync);
    return () => {
      controller.abort();
      window.removeEventListener("focus", sync);
    };
  }, [saving]);
  async function save(by: GroupBy, name: string, pinned: boolean) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      setPins(
        await api<ShelfPins>("pins", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ by, name: normal(name), pinned }),
          signal: AbortSignal.timeout(10000),
        }),
      );
      notify(pinned ? name + " pinned to the top" : name + " unpinned");
    } catch {
      setError("Couldn’t save the pin. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return { pins, save, saving, error };
}

export function Collections({
  pinning,
  ...props
}: Props & { pinning: ReturnType<typeof useShelfPins> }) {
  const [size, setSize] = usePreference("shelf-size", cardSizes, "medium");
  const [by, setBy] = usePreference("groupBy", groupNames, "kind");
  const [order, setOrder] = usePreference("shelf-sort", sortNames, "title");
  const [layout, setLayout] = usePreference("shelf-layout", layouts, "gallery");
  const pins = pinning.pins[by] ?? [];
  function sectionRank(name: string) {
    const pinned = pins.indexOf(normal(name));
    if (pinned >= 0) return pinned;
    return pins.length + (by === "kind" && name === "Art book" ? 1 : 0);
  }
  function rank(g: Collection) {
    switch (order) {
      case "rating":
        return -ageGroups.indexOf(profile(g.first).age);
      case "recent":
        return Math.max(...g.items.map((b) => b.id || 0));
      case "size":
        return g.items.length;
      case "missing":
        return g.missing.length;
      default:
        return 0;
    }
  }
  const sections = new Map<string, Collection[]>();
  for (const g of props.groups) {
    const b = g.first;
    const label =
      by === "genre"
        ? profile(b).genre
        : by === "language"
          ? languages[b.language || ""] || "Unspecified language"
          : by === "kind"
            ? b.kind || "Manga"
            : by === "label"
              ? b.label || "Unsorted"
              : by === "edition"
                ? b.edition || "Unspecified publisher"
                : "All series";
    const name =
      [...sections.keys()].find(
        (s) => s.toLowerCase() === label.toLowerCase(),
      ) || label;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name)!.push(g);
  }
  const labels = Array.from(
    new Set(props.groups.map((g) => g.first.label).filter(Boolean)),
  );
  return (
    <div className="shelf-contents" data-size={size}>
      <datalist id="genre-names">
        {genres.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      <datalist id="shelf-names">
        {labels.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="sorting">
        <IconChoices
          icons={groupIcons}
          name="Group by"
          options={groupNames}
          value={by}
          change={setBy}
        />
        <IconChoices
          icons={sortIcons}
          name="Sort by"
          options={sortNames}
          value={order}
          change={setOrder}
        />
        <CardScale size={size} change={setSize} />
        <div className="layout-options" role="group" aria-label="Shelf layout">
          {(["gallery", "details"] as const).map((key) => (
            <button
              type="button"
              key={key}
              aria-label={t(layouts[key])}
              title={t(layouts[key])}
              aria-pressed={layout === key}
              onClick={() => setLayout(key)}
            >
              {key === "gallery" ? <LayoutGrid /> : <Rows3 />}
            </button>
          ))}
        </div>
      </div>
      {pinning.error && (
        <p className="warning" role="alert">
          {pinning.error}
        </p>
      )}
      {[...sections.entries()]
        .sort(
          ([a], [b]) => sectionRank(a) - sectionRank(b) || a.localeCompare(b),
        )
        .map(([name, groups], index) => (
          <ShelfSection
            name={name}
            key={by + ":" + normal(name)}
            pin={
              by === "all"
                ? undefined
                : {
                    pinned: pins.includes(normal(name)),
                    saving: pinning.saving,
                    change: (pinned) => pinning.save(by, name, pinned),
                  }
            }
            first={index === 0}
            layout={layout}
            groups={groups.sort(
              (a, b) =>
                rank(b) - rank(a) ||
                a.first.title.localeCompare(b.first.title, undefined, {
                  numeric: true,
                }),
            )}
            actions={props}
            dense={size === "tiny" || size === "small"}
          />
        ))}
    </div>
  );
}
function ShelfSection({
  pin,
  dense,
  name,
  groups,
  layout,
  first,
  actions,
}: {
  pin?: { pinned: boolean; saving: boolean; change: (pinned: boolean) => void };
  name: string;
  groups: Collection[];
  dense: boolean;
  layout: keyof typeof layouts;
  first: boolean;
  actions: Props;
}) {
  const [closed, setClosed] = useState(false);
  const pinLabel = pin?.pinned ? "Unpin " + name : "Pin " + name + " to top";
  const count = groups.reduce((sum, g) => sum + g.items.length, 0);
  return (
    <section className={"bucket " + layout}>
      <h3>
        <button aria-expanded={!closed} onClick={() => setClosed(!closed)}>
          <ChevronDown />
          <strong>{name}</strong>
          <span>
            {quantity(groups.length, "{count} series", "{count} series")} ·{" "}
            {quantity(count, "{count} volume", "{count} volumes")}
          </span>
        </button>
        {pin && (
          <button
            type="button"
            className="group-pin"
            aria-label={pinLabel}
            title={pinLabel}
            aria-pressed={pin.pinned}
            aria-disabled={pin.saving}
            onClick={() => pin.change(!pin.pinned)}
          >
            <Pin aria-hidden="true" />
          </button>
        )}
        <span className="shelf-rule">{first && <ShelfKitten onShelf />}</span>
      </h3>
      <div className="series-grid" hidden={closed}>
        {groups.map((g) => (
          <Series dense={dense} key={series(g.first)} {...actions} group={g} />
        ))}
      </div>
    </section>
  );
}
function date(value: string) {
  return new Date(value + "T12:00:00Z").toLocaleDateString(document.documentElement.lang, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
export function VolumeDetails({
  tracking,
  group,
  index,
  select,
  close,
  edit,
}: {
  tracking: ReturnType<typeof useTracking>;
  group: Collection;
  index: number;
  select: (book: Book) => void;
  close: () => void;
  edit: (book: Book) => void;
}) {
  const { items, report } = group;
  const book = items[index];
  const entry = report?.releases.find(
    (v) => releaseVolume(v) === vol(book.volume),
  );
  return (
    <Modal
      title={
        book.volume ? t("Volume") + " " + book.volume : t(standaloneLabel(book))
      }
      close={close}
      wide
    >
      <div className="volume-detail" aria-live="polite">
        <Cover key={book.id} book={book} release={entry} />
        <div>
          <h3>{book.title}</h3>
          <p>
            {[
              t(languages[book.language || ""] || ""),
              book.kind,
              book.binding,
              book.label,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Guidance book={book} />
          <dl>
            {(book.edition || book.inferred) && (
              <>
                <dt>{t("Edition")}</dt>
                <dd>{book.edition || book.inferred}</dd>
              </>
            )}
            <dt>{!book.isbn && entry?.isbn ? t("Catalog ISBN") : "ISBN-13"}</dt>
            <dd>{book.isbn || entry?.isbn || t("Not recorded")}</dd>
            {entry?.date && (
              <>
                <dt>{t("Release date")}</dt>
                <dd>
                  <a href={entry.url} target="_blank" rel="noreferrer">
                    {date(entry.date)}
                    <ArrowUpRight />
                  </a>
                </dd>
              </>
            )}
          </dl>
        </div>
      </div>
      <AskButton book={book} volume />
      <Description key={"description-"+book.id} book={book} release={entry} />
      {book.id && <VolumeLocation key={book.id} book={book} />}
      {book.id && <TrackingControls id={book.id} tracking={tracking} />}
      <div className="volume-nav">
        {items.length > 1 && (
          <>
            <button
              className="icon"
              aria-label="Previous owned volume"
              disabled={index === 0}
              onClick={() => select(items[index - 1])}
            >
              <ChevronLeft />
            </button>
            <span>
              {index + 1} / {items.length}
            </span>
            <button
              className="icon"
              aria-label="Next owned volume"
              disabled={index === items.length - 1}
              onClick={() => select(items[index + 1])}
            >
              <ChevronRight />
            </button>
          </>
        )}
        <button
          className="primary"
          onClick={() => {
            close();
            edit(book);
          }}
        >
          <PencilLine />
          {t("Edit volume")}
        </button>
      </div>
    </Modal>
  );
}

function Series({
  dense,
  group: g,
  recommend,
  region,
  refresh,
  edit,
  add,
  notify,
}: Props & {
  group: Collection;
  dense: boolean;
}) {
  const [confirmPrevious, setConfirmPrevious] = useState("");
  const [selectedVolume, selectVolume] = useState<number>();
  const { first, items, missing, report, possibleGaps, released, upcoming } = g;

  const [seriesOpen, setSeriesOpen] = useState(false);
  const inventory = useRef<HTMLDivElement>(null);
  const [detailId, setDetailId] = useState<number>();

  const [draft, setDraft] = useState<Book>();
  const places = useLocations(seriesOpen);
  const [destination, setDestination] = useState<string>();
  const [snapshot, setSnapshot] = useState<typeof places.locations>();
  function startOrganizing() {
    setDestination(undefined);
    setSnapshot(places.locations);
    setDraft(first);
    places.retry();
  }
  useEffect(() => {
    if (draft && destination === undefined) setSnapshot(places.locations);
  }, [places.locations, draft, destination]);
  const detailIndex =
    detailId === undefined ? -1 : items.findIndex((b) => b.id === detailId);
  const tracking = useTracking(seriesOpen || detailIndex >= 0);
  function openVolume(book: Book) {
    setConfirm(undefined);
    setDetailId(book.id);
  }
  function showAll() {
    setSeriesOpen(true);
    requestAnimationFrame(() => {
      const firstCover =
        inventory.current?.querySelector<HTMLButtonElement>(".volume-cover");
      firstCover?.focus();
    });
  }
  const [confirm, setConfirm] = useState<number>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  function closeSeries() {
    setSeriesOpen(false);
    setSnapshot(undefined);
    setDestination(undefined);
    setConfirmPrevious("");
    setConfirm(undefined);
    setDraft(undefined);
    setError("");
    selectVolume(undefined);
    setDetailId(undefined);
  }
  const language = languages[first.language || ""];
  const prefix = "books/" + first.id;
  const release = (b: Book) =>
    report?.releases.find((v) => releaseVolume(v) === vol(b.volume));
  const omnibus = report?.releases.some((v) => v.volume);
  const previous = omnibus
    ? missing
        .filter(
          (v) =>
            v.number <
            Math.max(...items.map((b) => Number(vol(b.volume).split("-")[0]))),
        )
        .map((v) => v.number)
    : g.gaps.filter((n) => !upcoming.some((v) => v.number === n));
  const previousRange = omnibus
    ? previous
        .map((n) => released.find((v) => v.number === n)?.volume)
        .join(", ")
    : ranges(previous);
  const fromRelease = (number: number, isbn = ""): Book => ({
    title: first.title,
    edition: first.inferred || first.edition,
    language: first.language,
    kind: first.kind,
    binding: first.binding,
    volume: released.find((v) => v.number === number)?.volume || String(number),
    isbn,
  });
  async function addPrevious() {
    const entries = previous.map((n) =>
      fromRelease(n, released.find((v) => v.number === n)?.isbn),
    );
    let added = 0;
    try {
      for (let i = 0; i < entries.length; i += 100) {
        const result = await api<{ added: number }>("books", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entries.slice(i, i + 100)),
          signal: AbortSignal.timeout(20000),
        });
        added += result.added;
      }
    } catch (e) {
      await refresh().catch(() => {});
      throw e;
    }
    setConfirmPrevious("");
    notify(
      added +
        " earlier volume" +
        (added === 1 ? "" : "s") +
        " added" +
        (added < entries.length ? " · Duplicates skipped" : ""),
    );
  }
  const latest =
    [...items]
      .reverse()
      .find((b) => b.cover || b.artwork || release(b)?.cover || b.isbn) ??
    items.at(-1)!;
  async function run(label: string, task: () => Promise<void>) {
    setError("");
    setBusy(label);
    try {
      await task();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy("");
    }
  }
  const guide = profile(first);
  const oneShot = items.every((b) => !b.volume);
  const owned = oneShot
    ? standaloneLabel(first)
    : quantity(items.length, "{count} volume", "{count} volumes");
  const check = useReleaseCheck(prefix, seriesOpen && !!language && !oneShot, !!report, refresh);
  const last = released.at(-1);
  const subtitle = missing.length
    ? t("Missing") +
      " · " +
      (omnibus
        ? missing.map(releaseVolume).join(", ")
        : ranges(missing.map((v) => v.number))) +
      (report?.partial && possibleGaps.length ? " · " + t("Unverified gaps") + " " + ranges(possibleGaps) : "")
    : possibleGaps.length
      ? t("Possible gaps") + " · " + ranges(possibleGaps)
      : report && !report.partial && released.length
        ? t("Up to date")
        : report?.partial
          ? t("Partial catalog")
          : "";
  const tone = [...first.title.toLowerCase()].reduce(
    (hash, c) => (hash * 31 + c.charCodeAt(0)) % 5,
    0,
  );
  const info = (
    <>
      <span className="tags">
        <span>{language ? t(language) : t("Set language")}</span>
        <span className="gallery-count">{owned}</span>
        {first.label && <span className="shelf-tag">{first.label}</span>}
      </span>

      <span className="imprint">
        <span className="imprint-name">{first.edition}</span>
        <span className="owned-count">{owned}</span>
      </span>
      {guide.mature && (
        <span className="adult-badge">
          <ShieldAlert />
          {guide.rating}
        </span>
      )}
      {!oneShot && (
        <Spines
          items={items.map((b) => b.volume)}
          open={(i) => openVolume(items[i])}
          showAll={showAll}
          gaps={possibleGaps.concat(missing.map((v) => v.number))}
        />
      )}
      {subtitle && (
        <span
          className={
            missing.length
              ? "missing"
              : possibleGaps.length
                ? "estimated"
                : "complete"
          }
        >
          {subtitle}
        </span>
      )}
    </>
  );
  return (
    <>
      <article className="collection-card">
        <div className="series" data-tone={tone}>
          <button
            className="series-toggle"
            type="button"
            aria-label={[
              first.title,
              language,
              first.edition,
              owned,
              subtitle,
              guide.mature && guide.rating,
            ]
              .filter(Boolean)
              .join(" · ")}
            aria-haspopup="dialog"
            onClick={() => setSeriesOpen(true)}
          />
          <Cover book={latest} release={release(latest)} />
          <div className="series-info">
            <strong className="book-name" title={first.title}>
              {first.title}
            </strong>
            {info}
          </div>
          <ChevronRight className="fold" />
        </div>
      </article>
      {detailIndex >= 0 && (
        <VolumeDetails
          tracking={tracking}
          group={g}
          index={detailIndex}
          select={openVolume}
          close={() => setDetailId(undefined)}
          edit={edit}
        />
      )}
      {seriesOpen && (
        <Modal
          title={first.title}
          close={closeSeries}
          className="series-dialog"
        >
          <div className="series-body" ref={inventory}>
            <div className="series-overview" data-tone={tone}>
              <Cover book={latest} release={release(latest)} />
              <div className="series-info">{info}</div>
              <div className="series-context">
                <Guidance book={first} />
                <SeriesSummary book={first} release={release(first)} />
              </div>
            </div>
            <div className="shelf-toolbar">
              <h4>
                {t("Owned")} <span>{items.length}</span>
              </h4>
              <AskButton book={first} />
              <button
                {...hint("More like this")}
                onClick={() => recommend(first)}
              >
                <Sparkles />
                {t("More like this")}
              </button>
              <button
                disabled={!!busy}
                {...hint("Organize")}
                onClick={() =>
                  draft ? setDraft(undefined) : startOrganizing()
                }
              >
                <FolderPen />
                {t("Organize")}
              </button>
              {!oneShot && (
                <button
                  className="check-catalog"
                  {...hint("Check releases")}
                  disabled={!!busy || check.status.checking}
                  onClick={language ? check.start : startOrganizing}
                >
                  <RefreshCw />
                  {t(check.status.checking ? "Checking releases…" : language ? "Check releases" : "Set language")}
                </button>
              )}
            </div>
            <ReleaseProgress status={check.status} />
            {draft && (
              <form
                className="organize"
                onSubmit={(e) => {
                  e.preventDefault();
                  run("Saving…", async () => {
                    await api(prefix + "/collection", {
                      method: "PUT",
                      body: JSON.stringify({
                        move:
                          destination !== undefined && snapshot
                            ? locationMove(items, snapshot, destination)
                            : undefined,
                        label: draft.label,
                        genre: draft.genre || "",
                        rating: draft.rating || "",
                        kind: draft.kind,
                        language: draft.language,
                      }),
                    });
                    setDraft(undefined);
                    locationsChanged();
                    notify(t("Collection updated"));
                  });
                }}
              >
                <LocationField
                  items={items}
                  draft={destination}
                  change={setDestination}
                  disabled={!!busy}
                  places={{ ...places, locations: snapshot }}
                />
                <Classification
                  book={draft}
                  change={(patch) => setDraft({ ...draft, ...patch })}
                />
                <label className="field">
                  {t("Custom shelf")}
                  <input
                    {...hint("Custom shelf")}
                    list="shelf-names"
                    maxLength={60}
                    placeholder={t("Fantasy, favorites…")}
                    value={draft.label || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, label: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  {t("Genre")}
                  <input
                    list="genre-names"
                    maxLength={48}
                    placeholder={
                      "Auto · " + profile({ ...draft, genre: "" }).genre
                    }
                    value={draft.genre || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, genre: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  {t("Age rating")}
                  <select
                    value={draft.rating || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, rating: e.target.value })
                    }
                  >
                    <option value="">
                      Auto · {t(profile({ ...draft, rating: "" }).rating)}
                    </option>
                    {ratings.map((r) => (
                      <option key={r} value={r}>{t(r)}</option>
                    ))}
                  </select>
                </label>
                <button disabled={!!busy} className="primary">
                  {t("Apply to {books}", { books: owned })}
                </button>
              </form>
            )}
            {error && <p role="alert">{error}</p>}
            <div
              className={items.length <= 3 ? "inventory compact" : "inventory"}
            >
              <div className="book-wall">
                {items.map((b) => (
                  <div
                    key={b.id}
                    className={
                      "owned-book" +
                      (dense && selectedVolume === b.id ? " volume-focus" : "")
                    }
                  >
                    <button
                      className="volume-cover"
                      type="button"
                      aria-label={
                        b.volume
                          ? "View volume " + b.volume + " details"
                          : "View " +
                            standaloneLabel(b).toLowerCase() +
                            " details"
                      }
                      aria-haspopup="dialog"
                      onClick={() => openVolume(b)}
                    >
                      <Cover book={b} release={release(b)} />
                    </button>
                    {b.id && places.locations && (
                      <button
                        type="button"
                        className="locate-copy"
                        {...hint("Physical location")}
                        onClick={() => {
  openVolume(b);
  requestAnimationFrame(()=>document.querySelector<HTMLInputElement>("dialog[open] .volume-location input")?.focus());
}}
                      >
                        <MapPin />
                        <span>
                          {places.locations[b.id] || t("Assign location")}
                        </span>
                      </button>
                    )}
                    {b.id && (
                      <TrackingBadge entry={tracking.entries?.get(b.id)} />
                    )}
                    {b.lookupIssue && (
                      <span className="cover-miss">Cover unavailable</span>
                    )}
                    {dense && (
                      <button
                        type="button"
                        className="volume-toggle"
                        aria-label={
                          b.volume
                            ? "Volume " + b.volume + " options"
                            : standaloneLabel(b) + " options"
                        }
                        aria-expanded={selectedVolume === b.id}
                        onClick={() => {
                          selectVolume(
                            selectedVolume === b.id ? undefined : b.id,
                          );
                          setConfirm(undefined);
                        }}
                      >
                        <span>
                          {b.volume ? "Vol. " + b.volume : standaloneLabel(b)}{" "}
                          <ChevronDown />
                        </span>
                      </button>
                    )}
                    {(!dense || selectedVolume === b.id) && (
                      <>
                        <div>
                          {!dense && (
                            <strong>
                              {b.volume
                                ? "Vol. " + b.volume
                                : standaloneLabel(b)}
                            </strong>
                          )}
                          <small>
                            {b.isbn || release(b)?.isbn || t("No ISBN")}
                          </small>
                        </div>
                        <div className="book-actions">
                          {confirm === b.id ? (
                            <>
                              <button
                                disabled={!!busy}
                                onClick={() => setConfirm(undefined)}
                              >
                                {t("Cancel")}
                              </button>
                              <button
                                className="primary"
                                disabled={!!busy}
                                onClick={() =>
                                  run("Removing…", async () => {
                                    await api("books/" + b.id, {
                                      method: "DELETE",
                                    });
                                    setConfirm(undefined);
                                    notify("Volume removed");
                                  })
                                }
                              >
                                {t("Remove")}
                              </button>
                            </>
                          ) : (
                            <>
                              <label
                                className="cover-picker"
                                title="Choose cover photo"
                              >
                                <ImagePlus />
                                <input
                                  type="file"
                                  accept="image/*"
                                  aria-label={
                                    b.volume
                                      ? "Choose cover for volume " + b.volume
                                      : "Choose cover for " +
                                        standaloneLabel(b).toLowerCase()
                                  }
                                  disabled={!!busy}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    if (file)
                                      run("Saving photo…", async () => {
                                        const body = await preparePhoto(
                                          file,
                                          720,
                                        );
                                        await api("books/" + b.id + "/cover", {
                                          method: "PUT",
                                          body,
                                        });
                                        notify("Cover updated");
                                      });
                                  }}
                                />
                              </label>
                              <button
                                aria-label={
                                  b.volume
                                    ? "Edit volume " + b.volume
                                    : "Edit " + standaloneLabel(b).toLowerCase()
                                }
                                onClick={() => edit(b)}
                              >
                                <PencilLine />
                              </button>
                              <button
                                aria-label={
                                  b.volume
                                    ? "Remove volume " + b.volume
                                    : "Remove " +
                                      standaloneLabel(b).toLowerCase()
                                }
                                onClick={() => setConfirm(b.id)}
                              >
                                <Trash2 />
                              </button>
                            </>
                          )}
                        </div>
                        {b.cover ? (
                          <button
                            className="link"
                            disabled={!!busy}
                            onClick={() =>
                              run("Restoring…", async () => {
                                await api("books/" + b.id + "/cover", {
                                  method: "DELETE",
                                });
                              })
                            }
                          >
                            Reset cover
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                ))}
              </div>
              {!oneShot && (
                <div className="releases">
                  <h4>{language ? t("{language} releases",{language:t(language)}) : t("Release dates")}</h4>
                  {report?.url.includes("elfen-lied-omnibus") && (
                    <p>Counting the Dark Horse omnibus edition.</p>
                  )}
                  {report ? (
                    <>
                      <p>
                        <a target="_blank" rel="noreferrer" href={report.url}>
                          {report.source}
                          <ArrowUpRight />
                        </a>{" "}
                        · {t("Checked")} {date(report.checked)}
                        {report.partial ? " · " + t("Partial catalog") : ""}
                      </p>
                      {report.alias && (
                        <p>
                          AI-assisted match · Verified as {report.alias.title} ·{" "}
                          {report.alias.edition}
                        </p>
                      )}
                      {last && (
                        <p>
                          {t("Latest verified volume")}{" "}
                          <a href={last.url} target="_blank" rel="noreferrer">
                            {releaseVolume(last)}
                          </a>{" "}
                          {last.date && " · " + date(last.date)}
                        </p>
                      )}
                      {missing.length > 0 ? (
                        <>
                          <h5>
                            {t("Released and missing")} · {missing.length}
                          </h5>
                          <div className="wanted">
                            {missing.map((v) => (
                              <button
                                key={releaseVolume(v)}
                                title={
                                  "Add volume " +
                                  releaseVolume(v) +
                                  (v.date ? " · " + date(v.date) : "")
                                }
                                aria-label={"Add volume " + releaseVolume(v)}
                                onClick={() =>
                                  add(fromRelease(v.number, v.isbn))
                                }
                              >
                                <Plus />
                                {releaseVolume(v)}
                              </button>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p>{t("No missing volumes among the verified releases.")}</p>
                      )}
                      <ShoppingOptions group={g} region={region} />
                      {upcoming.map((v) => (
                        <p key={releaseVolume(v)}>
                          {t("Upcoming")} ·{" "}
                          <a target="_blank" rel="noreferrer" href={v.url}>
                            Vol. {releaseVolume(v)}
                          </a>{" "}
                          · {date(v.date)}
                        </p>
                      ))}
                    </>
                  ) : check.status.checking || check.status.error ? null : (
                    <p>
                      {language
                        ? t("Releases are checked automatically. You can also check this edition now.")
                        : t("Choose the language printed in these books to check releases.")}
                    </p>
                  )}
                  {previous.length > 0 && (
                    <div className="previous">
                      {confirmPrevious === previousRange ? (
                        <>
                          <p>
                            Mark {previous.length === 1 ? "volume" : "volumes"}{" "}
                            <strong>{previousRange}</strong> as owned in this
                            edition?
                            {possibleGaps.length > 0 &&
                              " Unverified numbers will be added without an ISBN."}
                          </p>
                          <div className="wanted">
                            <button
                              disabled={!!busy}
                              onClick={() => setConfirmPrevious("")}
                            >
                              {t("Cancel")}
                            </button>
                            <button
                              disabled={!!busy}
                              className="primary"
                              onClick={() =>
                                run("Adding volumes…", addPrevious)
                              }
                            >
                              Add {previous.length}{" "}
                              {previous.length === 1 ? "volume" : "volumes"}
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          disabled={!!busy}
                          onClick={() => setConfirmPrevious(previousRange)}
                        >
                          <BookCopy /> Add all previous ·{" "}
                          {previousRange.length > 22
                            ? previous.length + " volumes"
                            : previousRange}
                        </button>
                      )}
                    </div>
                  )}
                  {possibleGaps.length > 0 && (
                    <p>{t("Unverified gaps")} · {ranges(possibleGaps)}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
