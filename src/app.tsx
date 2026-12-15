import { Collectibles } from "./collectibles";
import { AskShelf } from "./ask-shelf";
import { AskButton } from "./ask-context";
import {LanguagePicker, t, useLocale} from "./i18n";
import {hint} from "./help";
import { inApp, tellPhone, usePhone } from "./mobile";
import { Inventory } from "./inventory";
import { TrackingPanel, useTracking } from "./tracking";
import { useWishlist, Wishlist, WishButton } from "./wishlist";
import { LibraryTools, type Valuation } from "./library-tools";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createInertiaApp } from "@inertiajs/react";
import { QRCodeSVG } from "qrcode.react";
import {
  Gem,
  ScanBarcode,
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  KeyRound,
  Maximize2,
  Minimize2,
  LibraryBig,
  LoaderCircle,
  Plus,
  UserRound,
  BookOpen,
  BookmarkMinus,
  ArrowUpRight,
  Search,
  Settings2,
  Smartphone,
} from "lucide-react";
import { Modal } from "./modal";
import { Barcode, PhotoPicker } from "./camera";
import {
  api,
  standaloneLabel,
  catalogName,
  blank,
  group,
  matches,
  matchScan,
  ownedRelease,
  isbnTargets,
  validCode,
  normal,
  possible,
  languages,
  type Book,
  type Draft,
} from "./books";
import { Sky, Brush, Stamp, ToolArt, ShelfCat } from "./art";
import {
  Collections,
  VolumeDetails,
  Classification,
  usePreference,
  useShelfPins,
  type ShelfPins,
} from "./collection";
import "./style.css";
import "./collection.css";
import "./account.css";
import "./density.css";
import { ReleaseTray, StoreSettings } from "./shopping";
import "./shopping.css";
import "./extras.css";
import { ISBNMatch } from "./isbn-match";
import { TitleSuggestions } from "./suggest";
import {
  Discover,
  DiscoverFilters,
  fitsAge,
  profile,
  Guidance,
} from "./discover";
import "./discover.css";
import { CoverStatus } from "./covers";
import { Login, Account, ThemeSwitch } from "./account";

type Props = {
  assistantModel?: string;
  pins: ShelfPins;
  valuation: Valuation;
  books: Book[];
  providers: Record<string, { name: string; model: string; hasKey: boolean }>;
  defaultProvider: string;
  marketplace: string;
  marketplaces: Record<string, string>;
  hosted: boolean;
  username: string;
  desktop: boolean;
};
type Mode =
  | "isbnScan"
  | "isbnPhoto"
  | "barcode"
  | "shelf"
  | "manual"
  | "review"
  | "account"
  | "settings"
  | "phone"
  | "homeLink"
  | "edit";
const titles = {
  isbnScan: "Scan ISBN",
  isbnPhoto: "Read printed ISBN",
  barcode: "Scan barcode",
  shelf: "Scan bookshelf",
  manual: "Add manually",
  review: "Review volumes",
  settings: "Scan settings",
  account: "Account",
  phone: "Pair phone",
  homeLink: "Open on phone",
  edit: "Edit volume",
};
const methods = [
  {
    mode: "barcode",
    description: "Look up a volume by ISBN.",
  },
  {
    mode: "shelf",
    description: "Read spines from a photo.",
  },
  {
    mode: "manual",
    description: "Enter the book details.",
  },
] as const;
const count = (n: number, s: string) => n + " " + s + (n === 1 ? "" : "s");
function Library({
  assistantModel,
  pins,
  valuation: initialValue,
  books: initial,
  marketplace,
  marketplaces,
  providers,
  defaultProvider,
  hosted,
  desktop,
  username,
}: Props) {
  useLocale();
  const [overview, setOverview] = usePreference(
    "shelf-overview",
    { compact: true, expanded: true },
    "compact",
  );
  const compact = overview === "compact";
  const toggleLabel = compact ? "Expand overview" : "Collapse overview";
  const [region, setRegion] = useState(marketplace);
  const [books, setBooks] = useState(initial);
  const [valuation, setValuation] = useState(initialValue);
  const [age, setAge] = useState("");
  const [genre, setGenre] = useState("");
  const wishes = useWishlist();
  const [panel, setPanel] = useState<"reading" | "loans" | "audit">();
  const [showWishlist, setShowWishlist] = useState(false);
  const [discovery, discover] = useState<Book | "all">();
  const [query, setQuery] = useState("");
  const [displayPieces, setDisplayPieces] = useState(location.hash === "#collectibles");
  useEffect(() => {
    const sync = () => setDisplayPieces(location.hash === "#collectibles");
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const [filter, setFilter] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [mode, setMode] = useState<Mode>();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pinning = useShelfPins(pins, setMessage);
  const [busy, setBusy] = useState("");
  const [provider, setProvider] = useState(defaultProvider);
  const [model, setModel] = useState("");
  const {
    name: providerName,
    model: serverModel,
    hasKey,
  } = providers[provider];
  const [key, setKey] = useState("");
  const [photo, setPhoto] = useState<Blob>();
  const [preview, setPreview] = useState("");
  const [pair, setPair] = useState<{ url: string; fingerprint: string }>();
  useEffect(() => {
    if (!pair) return;
    const timer = setTimeout(() => setPair(undefined), 300000);
    return () => clearTimeout(timer);
  }, [pair]);
  const [source, setSource] = useState<Mode>("manual");
  const job = useRef<AbortController | null>(null);
  const groups = group(books);
  const gaps = groups.reduce((sum, g) => sum + g.missing.length, 0);
  const filtered = groups.filter(({ first }) => {
    const p = profile(first);
    return (
      fitsAge(p.age, age) &&
      (!genre || p.tags.includes(genre) || p.genre === genre)
    );
  });
  const compactQuery = catalogName(query);
  const visible = filtered.filter(
    (g) =>
      (!filter || g.missing.length || g.possibleGaps.length) &&
      g.items.some(
        (b) =>
          normal(
            [
              b.title,
              b.edition,
              b.isbn,
              b.kind,
              b.binding,
              b.label,
              languages[b.language || ""],
            ].join(" "),
          ).includes(normal(query)) ||
          (!!compactQuery && catalogName(b.title).includes(compactQuery)),
      ),
  );
  const refresh = async () =>
    setBooks(
      await api<Book[]>("books", { signal: AbortSignal.timeout(12000) }),
    );
  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 4400);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    const sync = () => {
      if (!document.hidden) void refresh().catch(() => {});
    };
    const onFocus = () => {
      sync();
      void api<{ region: string }>("marketplace")
        .then((p) => setRegion(p.region))
        .catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    const timer = setInterval(sync, 20000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, []);
  function open(next?: Mode) {
    job.current?.abort();
    job.current = null;
    setBusy("");
    setError("");
    setMode(next);
    setPhoto(undefined);
    setDrafts([]);
    if (next === "manual") review([blank()], "manual");
  }
  function review(items: Book[], from: Mode) {
    setSuggesting(false);
    const checked: Book[] = [];
    setDrafts(
      items.map((original) => {
        const known = /^(look back|goodbye?,? eri)$/i.test(
          original.title.trim(),
        );
        const standalone =
          from === "edit"
            ? !original.volume
            : from === "manual"
              ? !!original.standalone
              : known ||
                original.standalone ||
                (!original.volume &&
                  from === "shelf" &&
                  original.standalone === undefined);
        if (standalone) original = { ...original, volume: "" };
        const b =
          from === "barcode" || from === "shelf"
            ? matchScan(original, groups)
            : original;
        const matched =
          original.title !== b.title || original.edition !== b.edition;
        const selected =
          from !== "shelf" ||
          (!b.uncertain &&
            ![...books, ...checked].some(
              (a) => matches(a, b) || possible(a, b),
            ));
        if (selected) checked.push(b);
        return {
          ...b,
          selected,
          matched,
          standalone: !!standalone,
          catalogISBN: from === "manual" ? b.isbn : undefined,
        };
      }),
    );
    setMode("review");
    setSource(from);
  }
  async function run(
    label: string,
    action: (signal: AbortSignal) => Promise<void>,
  ) {
    if (job.current) return;
    const c = new AbortController();
    job.current = c;
    setError("");
    setBusy(label);
    try {
      await action(c.signal);
    } catch (e) {
      if (!c.signal.aborted)
        setError(
          e instanceof Error && e.name === "TimeoutError"
            ? "The request timed out. Check your shelf before retrying."
            : e instanceof Error
              ? e.message
              : "Something went wrong.",
        );
    } finally {
      if (job.current === c) {
        setBusy("");
        job.current = null;
      }
    }
  }
  function returnToVolume(code?: string) {
    job.current?.abort();
    job.current = null;
    setBusy("");
    setError("");
    setPhoto(undefined);
    if (code) change(0, { isbn: code });
    setMode("review");
  }
  function lookup(code: string) {
    const owned = books.find((b) => b.isbn === code);
    if (owned) {
      review([owned], "barcode");
      return;
    }
    const verified = ownedRelease(code, groups);
    if (verified) {
      review([{ ...verified, isbn: code }], "barcode");
      return;
    }
    void run("Looking up ISBN…", async (signal) => {
      const b = await api<Book>("isbn/" + code, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      });
      if (!signal.aborted) review([b], "barcode");
    });
  }
  const [phoneVolume, setPhoneVolume] = useState<number>();
  const phoneGroup =
    phoneVolume === undefined
      ? undefined
      : groups.find((g) => g.items.some((b) => b.id === phoneVolume));
  const phoneTracking = useTracking(!!phoneGroup);
  usePhone({
    lookup: (code) => {
      open("barcode");
      lookup(code);
    },
    type: () => open("barcode"),
    openBook: (id) => {
      const book = books.find((b) => b.id === id);
      if (!book) return setMessage("This book is no longer on the shelf.");
      setPhoneVolume(id);
    },
  });
  const aiHeaders: Record<string, string> = {
    "X-Scan-Provider": provider,
    ...(model.trim() ? { "X-Scan-Model": model.trim() } : {}),
    ...(key.trim()
      ? {
          [provider === "openai" ? "X-OpenAI-Key" : "X-Scan-Key"]: key.trim(),
        }
      : {}),
  };
  function analyze() {
    void run("Reading the spines…", async (signal) => {
      const options: RequestInit = {
        method: "POST",
        body: photo,
        headers: aiHeaders,
        signal,
      };
      if (mode === "isbnPhoto") {
        const { isbn } = await api<{ isbn: string }>(
          "scan?target=isbn",
          options,
        );
        if (!signal.aborted) returnToVolume(isbn);
        return;
      }
      const data = await api<Book[]>("scan", options);
      if (signal.aborted) return;
      if (!data.length) {
        setError("No volumes recognized. Try a closer photo with less glare.");
        return;
      }
      review(data, "shelf");
    });
  }
  function change(i: number, values: Partial<Draft>) {
    setDrafts((items) =>
      items.map((b, j) => {
        if (j !== i) return b;
        const next = { ...b, ...values };
        if (
          values.kind === "Art book" &&
          !next.volume &&
          values.standalone === undefined
        )
          next.standalone = true;
        if (values.isbn !== undefined) next.catalogISBN = values.catalogISBN;
        else if (
          b.catalogISBN &&
          b.catalogISBN === b.isbn &&
          (
            [
              "title",
              "volume",
              "edition",
              "binding",
              "language",
              "kind",
            ] as const
          ).some((k) => next[k] !== b[k])
        ) {
          next.isbn = "";
          next.catalogISBN = undefined;
          if (next.title !== b.title && values.volume === undefined) {
            next.volume = "";
            next.standalone = false;
          }
        }
        return next;
      }),
    );
  }
  const others = (b: Book) =>
    source === "edit" ? books.filter((a) => a.id !== b.id) : books;
  const duplicate = (b: Book, i: number) =>
    others(b).some((a) => matches(a, b)) ||
    drafts.slice(0, i).some((a) => a.selected && matches(a, b));
  const chosen = drafts.filter((b, i) => b.selected && !duplicate(b, i));
  const invalidIsbn = chosen.some((b) => b.isbn && !validCode(b.isbn));
  const incomplete = chosen.find(
    (b) => !b.title.trim() || (!b.standalone && !b.volume.trim()),
  );
  const missingField =
    incomplete &&
    (!incomplete.title.trim()
      ? !incomplete.standalone && !incomplete.volume.trim()
        ? "series and volume number"
        : "series title"
      : "volume number");
  const targets =
    (source === "barcode" || source === "manual") && drafts.length === 1
      ? isbnTargets(drafts[0], groups)
      : [];
  function attachISBN(saved: Book, code: string) {
    void run("Saving ISBN…", async (signal) => {
      const { title, volume, edition, language, kind, binding } = saved;
      await api("books/" + saved.id + "/isbn", {
        method: "PUT",
        body: JSON.stringify({
          title,
          volume,
          edition,
          language,
          kind,
          binding,
          isbn: code,
        }),
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      });
      if (signal.aborted) return;
      open();
      setMessage(
        "ISBN added to " + title + (volume ? " · Vol. " + volume : ""),
      );
      void refresh().catch(() =>
        setMessage("ISBN saved. Refresh to see the update."),
      );
    });
  }
  function save() {
    void run("Saving volumes…", async (signal) => {
      if (source === "edit") {
        await api("books/" + chosen[0].id, {
          method: "PUT",
          body: JSON.stringify({ ...chosen[0], report: undefined }),
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        });
        await refresh();
        if (!signal.aborted) {
          open();
          setQuery("");
          setFilter(false);
          setMessage("Volume updated");
        }
        return;
      }
      const { added } = await api<{ added: number }>("books", {
        method: "POST",
        body: JSON.stringify(chosen.map((b) => ({ ...b, report: undefined }))),
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      });
      if (signal.aborted) return;
      open();
      void wishes.reload();
      setFilter(false);
      setQuery("");
      setMessage(
        added
          ? count(added, "volume") +
              " added to your shelf" +
              (added < chosen.length ? " · Duplicates skipped" : "")
          : "Already on your shelf",
      );
      void refresh().catch(() =>
        setMessage(
          added
            ? "Saved. Refresh to see the new books."
            : "Refresh to see your shelf.",
        ),
      );
    });
  }
  const keyField = (
    <>
      <label className="field">
        AI provider
        <select
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value);
            setKey("");
            setModel("");
            setError("");
          }}
        >
          {Object.entries(providers).map(([id, p]) => (
            <option key={id} value={id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Model ID
        <input
          value={model}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={serverModel || "Enter a model ID"}
          maxLength={160}
          onChange={(e) => setModel(e.target.value)}
        />
      </label>
      <label className="field">
        {providerName} API key {hasKey ? "(optional override)" : ""}
        <input
          autoComplete="off"
          type="password"
          placeholder={hasKey ? "Using the server key" : "Paste your API key"}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
      </label>
    </>
  );
  return (
    <AskShelf
      settings={assistantModel ? null : keyField}
      provider={assistantModel || providerName}
      ready={
        !!assistantModel ||
        (!!(hasKey || key.trim()) && !!(serverModel || model.trim()))
      }
      headers={assistantModel ? {} : aiHeaders}
      currency={valuation.currency}
      region={region}
      groups={groups}
      wishes={wishes}
      view={setPhoneVolume}
      wishlist={() => {
        void wishes.reload();
        setShowWishlist(true);
      }}
      recommend={(book) => discover(book || "all")}
    >
      <header>
        <div className="shell bar">
          <div className="brand">
            <img src="/icon.svg" alt="" />
            Manga Shelf
          </div>
          <LibraryTools
            value={valuation}
            setValue={setValuation}
            books={books}
            groups={groups}
            finished={(msg) => {
              setMessage(msg);
              setFilter(false);
              setQuery("");
              void refresh().catch(() =>
                setMessage("Imported. Reload to see your books."),
              );
            }}
          />
          <div className="actions">
            {hosted && !inApp && (
              <button
                className="phone home-url"
                aria-label={t("Open on phone")}
                title={t("Open on phone")}
                onClick={() => open("homeLink")}
              >
                <Smartphone />
                <span>{t("Open on phone")}</span>
              </button>
            )}
            {desktop && (
              <button
                className="phone"
                aria-label={t("Pair phone")}
                title={t("Pair phone")}
                onClick={() => open("phone")}
              >
                <Smartphone />
                <span>{t("Pair phone")}</span>
              </button>
            )}
            <ThemeSwitch />
            <button
              className="icon account-button"
              title={t("Account")}
              aria-label={t("Account")}
              onClick={() => open("account")}
            >
              <UserRound />
            </button>
            <button
              className="icon settings"
              title={t("Scan settings")}
              aria-label={t("Scan settings")}
              onClick={() => open("settings")}
            >
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        <nav className="shelf-switch" aria-label={t("Collection type")}>
          <a href="#books" aria-current={!displayPieces ? "page" : undefined}><BookOpen />{t("Books")}</a>
          <a href="#collectibles" aria-current={displayPieces ? "page" : undefined}><Gem />{t("Collectibles")}</a>
        </nav>
        {displayPieces ? <Collectibles
          books={books}
          currency={valuation.currency}
          aiHeaders={aiHeaders}
          provider={providerName}
          openSeries={(title) => {
            setFilter(false);
            setGenre("");
            setAge("");
            setQuery(title);
            location.hash = "books";
          }}
        /> : <>
        <div className={"overview " + overview}>
          <section className="hero" aria-label="Collection overview">
            <button
              type="button"
              className="overview-toggle"
              aria-label={toggleLabel}
              title={toggleLabel}
              aria-expanded={!compact}
              onClick={() => setOverview(compact ? "expanded" : "compact")}
            >
              {compact ? (
                <Maximize2 />
              ) : (
                <>
                  <Minimize2 /> {t("Collapse")}
                </>
              )}
            </button>
            <div className="landscape" aria-hidden="true">
              <Sky />
            </div>
            <div className="hero-text">
              <div className="eyebrow">
                <span />
                {t("Personal collection")}
              </div>
              <h1>
                {t("My")}{" "}
                <span>
                  {t("library")}
                  <Brush />
                </span>
                <Stamp />
              </h1>
              <div className="stats">
                {[
                  { n: books.length, label: "Volumes", Icon: BookOpen },
                  { n: groups.length, label: "Series", Icon: LibraryBig },
                  { n: gaps, label: "Missing", Icon: BookmarkMinus },
                ].map(({ n, label, Icon }) => (
                  <div
                    key={label}
                    title={
                      label === "Missing"
                        ? "Confirmed missing volumes from your last release checks"
                        : label
                    }
                  >
                    <strong>{n}</strong>
                    <span>
                      <Icon />
                      {t(label)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
          <section className="add" aria-label="Add to your shelf">
            <div className="methods">
              {methods.map(({ mode: next, description }) => (
                <button
                  key={next}
                  className={"method " + next}
                  title={description}
                  onClick={() =>
                    next === "barcode" && inApp ? tellPhone("scan") : open(next)
                  }
                >
                  <ToolArt mode={next} />
                  <span className="copy">
                    <strong>
                      {t(titles[next])}
                      {next === "shelf" && <small>AI</small>}
                    </strong>
                    <span>{t(description)}</span>
                  </span>
                  <span className="arrow">
                    <ArrowUpRight />
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
        <ReleaseTray groups={filtered} region={region} />
        <CoverStatus
          books={books}
          refresh={refresh}
          edit={(b) => review([b], "edit")}
        />
        <section className="collection">
          <div className="row tools">
            <h2>
              <LibraryBig />
              {t("On my shelf")}
            </h2>
            <AskButton />
            {!!books.length && (
              <div className="actions">
                <button
                  {...hint("Missing volumes")} aria-pressed={filter}
                  onClick={() => setFilter(!filter)}
                >
                  <BookmarkMinus />
                  {t("Missing volumes")}
                </button>
                <label className="search">
                  <Search />
                  <input
                    aria-label={t("Search title or ISBN")}
                    placeholder={t("Search title or ISBN")}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
            )}
          </div>
          <DiscoverFilters
            openTracking={() => setPanel("reading")}
            openLoans={() => setPanel("loans")} bookCount={books.length}
            openInventory={() => setPanel("audit")}
            wishCount={wishes.items.length}
            openWishlist={() => {
              void wishes.reload();
              setShowWishlist(true);
            }}
            groups={groups}
            age={age}
            genre={genre}
            setAge={setAge}
            setGenre={setGenre}
            suggest={() => discover("all")}
          />
          {!books.length ? (
            <div className="empty">
              <ShelfCat />
              <div>
                <strong>Your shelf is empty</strong>
                <p>Scan a book or add one by hand to start your collection.</p>
              </div>
            </div>
          ) : visible.length ? (
            <Collections
              pinning={pinning}
              groups={visible}
              recommend={discover}
              region={region}
              refresh={refresh}
              edit={(b) => review([b], "edit")}
              add={(b) => review([b], "manual")}
              notify={setMessage}
            />
          ) : (
            <div className="empty">
              <Search />
              No matching series.
              {query.trim() && !/^[0-9 -]+$/.test(query) && (
                <button
                  onClick={() => {
                    review([{ ...blank(), title: query.trim() }], "manual");
                    setSuggesting(true);
                  }}
                >
                  Search catalog
                </button>
              )}
              <button
                onClick={() => {
                  setQuery("");
                  setGenre("");
                  setAge("");
                  setFilter(false);
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </section>
        </>}
      </main>
      {phoneGroup && (
        <VolumeDetails
          group={phoneGroup}
          tracking={phoneTracking}
          index={phoneGroup.items.findIndex((b) => b.id === phoneVolume)}
          select={(book) => setPhoneVolume(book.id)}
          close={() => setPhoneVolume(undefined)}
          edit={(b) => review([b], "edit")}
        />
      )}
      {panel && (
        <Modal
          wide
          title={t(panel==="audit"?"Shelf audit":panel==="loans"?"On loan":"Reading & loans")}
          close={() => setPanel(undefined)}
        >
          {panel !== "audit" ? (
            <TrackingPanel books={books} loans={panel==="loans"} />
          ) : (
            <Inventory books={books} />
          )}
        </Modal>
      )}
      {showWishlist && (
        <Wishlist
          region={region}
          wishes={wishes}
          close={() => setShowWishlist(false)}
          search={() => {
            setShowWishlist(false);
            open("manual");
          }}
          review={(b) => {
            setShowWishlist(false);
            review([b], "manual");
          }}
        />
      )}
      {discovery && (
        <Discover
          region={region}
          wishes={wishes}
          groups={groups}
          seed={discovery === "all" ? undefined : discovery}
          age={age}
          close={() => discover(undefined)}
          add={(b) => {
            discover(undefined);
            review([b], "manual");
          }}
        />
      )}
      {message && (
        <div
          className="toast"
          role="status"
          popover="manual"
          ref={(el) => el?.showPopover?.()}
        >
          <CircleCheck />
          {message}
        </div>
      )}
      {mode && (
        <Modal
          key={mode}
          title={
            mode === "review" && (source === "manual" || source === "edit")
              ? t(titles[source])
              : t(titles[mode])
          }
          wide={mode === "review" && source === "shelf"}
          close={() =>
            mode === "isbnScan" || mode === "isbnPhoto"
              ? returnToVolume()
              : open()
          }
        >
          {busy ? (
            <div className="loading" role="status">
              <LoaderCircle />
              {busy}
            </div>
          ) : (
            <>
              {mode === "barcode" && <Barcode onRead={lookup} />}
              {mode === "isbnScan" && (
                <>
                  <p className="muted">
                    {drafts[0].title}
                    {drafts[0].volume
                      ? " · Vol. " + drafts[0].volume
                      : " · " + standaloneLabel(drafts[0])}
                  </p>
                  <Barcode onRead={returnToVolume} fillOnly />
                  <button className="link" onClick={() => setMode("isbnPhoto")}>
                    Read printed ISBN from photo with AI
                  </button>
                </>
              )}
              {(mode === "shelf" || mode === "isbnPhoto") && (
                <>
                  {photo ? (
                    <>
                      <img
                        className="preview"
                        alt={
                          mode === "isbnPhoto"
                            ? "Selected ISBN photo"
                            : "Selected shelf"
                        }
                        src={preview}
                      />
                      <button
                        className="link"
                        onClick={() => setPhoto(undefined)}
                      >
                        Choose another photo
                      </button>
                    </>
                  ) : (
                    <PhotoPicker
                      isbn={mode === "isbnPhoto"}
                      choose={setPhoto}
                    />
                  )}
                  <p className="muted">
                    Only the selected photo goes to {providerName} when you
                    analyze it. The app removes metadata and does not save the
                    image. API charges apply.
                  </p>
                  {!hasKey || !serverModel ? (
                    keyField
                  ) : (
                    <details>
                      <summary>
                        {key.trim()
                          ? "Using your own " + providerName + " key"
                          : "Using " +
                            providerName +
                            " · Change provider or key"}
                      </summary>
                      {keyField}
                    </details>
                  )}
                  {photo && (
                    <button
                      className="primary full"
                      disabled={
                        (!hasKey && !key.trim()) ||
                        (!serverModel && !model.trim())
                      }
                      onClick={analyze}
                    >
                      Analyze photo <ArrowRight />
                    </button>
                  )}
                </>
              )}
              {mode === "review" && (
                <>
                  {source === "shelf" && (
                    <>
                      <img
                        className="preview review"
                        src={preview}
                        alt="Your bookshelf"
                      />
                      <p className="muted">
                        Check the titles and numbers against your photo. Select
                        only the books you want to add.
                      </p>
                    </>
                  )}
                  {drafts.map((b, i) => {
                    const owned =
                      (b.isbn && others(b).find((a) => a.isbn === b.isbn)) ||
                      others(b).find((a) => matches(a, b));
                    const dup = duplicate(b, i);
                    const isbnMatch = targets.length ? (
                      <ISBNMatch
                        key={JSON.stringify([
                          b.title,
                          b.volume,
                          b.isbn,
                          b.edition,
                          b.language,
                          b.kind,
                          b.binding,
                          targets.map(({ saved, conflict }) => [
                            saved.id,
                            saved.title,
                            saved.edition,
                            saved.language,
                            saved.binding,
                            conflict,
                          ]),
                        ])}
                        targets={targets}
                        draft={b}
                        attach={attachISBN}
                      />
                    ) : null;
                    const possibleMatch = others(b).find((a) => possible(a, b));
                    return (
                      <div key={i} className="draft">
                        {source === "shelf" && (
                          <label className="select">
                            <input
                              type="checkbox"
                              checked={b.selected && !dup}
                              disabled={dup}
                              onChange={(e) =>
                                change(i, { selected: e.target.checked })
                              }
                            />
                            Spine {i + 1}
                            {b.uncertain && <small>Check result</small>}
                          </label>
                        )}
                        {b.matched && !dup && !targets.length && (
                          <div className="notice">
                            <Check />
                            Matched an existing series. Check the edition below.
                          </div>
                        )}
                        {targets.length ? (
                          source === "barcode" && isbnMatch
                        ) : source === "barcode" && !dup && missingField ? (
                          <div className="notice warning">
                            <CircleAlert />
                            ISBN found. Enter the {missingField} to add this
                            book.
                          </div>
                        ) : dup ? (
                          <div className="notice">
                            <Check />
                            {owned
                              ? "Already on your shelf"
                              : "Repeated in this scan"}{" "}
                            · {owned?.title || b.title}{" "}
                            {b.volume
                              ? "#" + b.volume
                              : " · " + standaloneLabel(b)}
                          </div>
                        ) : possibleMatch ? (
                          <div className="notice warning">
                            <CircleAlert />
                            You own this volume in{" "}
                            {possibleMatch.edition || "an unspecified edition"}.
                            Check the edition.
                          </div>
                        ) : (
                          source === "barcode" &&
                          !b.matched && (
                            <div className="notice">
                              {b.title
                                ? "No exact match on your shelf"
                                : "ISBN found. Fill in the missing catalog details."}
                            </div>
                          )
                        )}
                        <div className="fields">
                          <label>
                            {t("Series")}
                            <input
                              ref={
                                source === "manual" && i === 0 && !b.title
                                  ? (input) => {
                                      // Let showModal() pick this input when the dialog opens.
                                      if (input) input.autofocus = true;
                                    }
                                  : undefined
                              }
                              placeholder={t("Series title")}
                              aria-invalid={
                                source === "barcode" && !b.title.trim()
                              }
                              maxLength={180}
                              value={b.title}
                              onChange={(e) => {
                                change(i, { title: e.target.value });
                                setSuggesting(source === "manual");
                              }}
                            />
                          </label>
                          <label>
                            {t("Volume")}
                            <input
                              placeholder={
                                b.standalone ? standaloneLabel(b) : "Volume no."
                              }
                              disabled={b.standalone}
                              aria-invalid={
                                source === "barcode" &&
                                !b.standalone &&
                                !b.volume.trim()
                              }
                              maxLength={20}
                              value={b.volume}
                              onChange={(e) =>
                                change(i, { volume: e.target.value })
                              }
                            />
                          </label>
                        </div>
                        {suggesting && (
                          <TitleSuggestions
                            wishes={wishes}
                            book={b}
                            groups={groups}
                            choose={(patch) => {
                              change(i, { ...patch, catalogISBN: patch.isbn });
                              setSuggesting(false);
                            }}
                          />
                        )}
                        <button
                          className="oneshot"
                          type="button"
                          aria-pressed={!!b.standalone}
                          onClick={() =>
                            change(i, { standalone: !b.standalone, volume: "" })
                          }
                        >
                          {b.standalone && <Check />} {standaloneLabel(b)} · no
                          volume number
                        </button>
                        <label className="field">
                          {t("Edition or publisher")}
                          <input
                            maxLength={120}
                            placeholder={t("Optional")}
                            value={b.edition}
                            onChange={(e) =>
                              change(i, { edition: e.target.value })
                            }
                          />
                        </label>
                        <label className="field">
                          {t("Book format")}
                          <select
                            value={b.binding || ""}
                            onChange={(e) => {
                              const binding = e.target.value;
                              let title = b.title;
                              if (
                                binding === "Deluxe hardcover" &&
                                title.trim() &&
                                !/\bdeluxe\b/i.test(title)
                              )
                                title = title.trim() + " Deluxe";
                              if (
                                b.binding === "Deluxe hardcover" &&
                                binding !== "Deluxe hardcover"
                              )
                                title = title.replace(
                                  /\s+deluxe(?: edition)?$/i,
                                  "",
                                );
                              change(i, {
                                binding,
                                title,
                                evidence: undefined,
                                matched: false,
                              });
                            }}
                          >
                            <option value="">Unspecified format</option>
                            <option>Paperback</option>
                            <option>Hardcover</option>
                            <option>Deluxe hardcover</option>
                          </select>
                        </label>
                        {source === "shelf" && b.evidence && (
                          <p className="format-hint">
                            Scan clue · {b.evidence}
                          </p>
                        )}
                        <Classification
                          book={b}
                          change={(patch) => change(i, patch)}
                        />
                        {profile(b).mature && <Guidance book={b} />}
                        {source !== "shelf" && (
                          <div className="field">
                            <label htmlFor="volume-isbn">ISBN-13</label>
                            <div className="inline isbn-input">
                              <input
                                id="volume-isbn"
                                placeholder={t("Optional")}
                                value={b.isbn}
                                readOnly={source === "barcode"}
                                inputMode="numeric"
                                onChange={(e) =>
                                  change(i, {
                                    isbn: e.target.value.replace(/[-\s]/g, ""),
                                  })
                                }
                              />
                              {source !== "barcode" && (
                                <button
                                  onClick={() => {
                                    setError("");
                                    setMode("isbnScan");
                                  }}
                                >
                                  <ScanBarcode />
                                  {t("Scan ISBN")}
                                </button>
                              )}
                            </div>
                            {b.isbn && !validCode(b.isbn) && (
                              <span role="alert">
                                Check the 13 digits of the ISBN.
                              </span>
                            )}
                            {source === "edit" &&
                              b.isbn &&
                              validCode(b.isbn) &&
                              b.isbn !==
                                books.find((a) => a.id === b.id)?.isbn &&
                              !dup && (
                                <small>
                                  Check the ISBN against this volume before
                                  saving.
                                </small>
                              )}
                          </div>
                        )}
                        {source === "manual" && isbnMatch}
                      </div>
                    );
                  })}
                  {source === "shelf" && drafts.length < 100 && (
                    <button
                      className="link"
                      onClick={() =>
                        setDrafts([...drafts, { ...blank(), selected: true }])
                      }
                    >
                      <Plus />
                      Add a missed spine
                    </button>
                  )}
                  {(source === "manual" || source === "barcode") &&
                    drafts[0]?.title.trim() && (
                      <>
                        <div className="review-wish">
                          <WishButton wishes={wishes} book={drafts[0]} />
                        </div>
                        {wishes.error && <p role="alert">{wishes.error}</p>}
                      </>
                    )}
                  <div className="bottom review-bottom">
                    {missingField && (
                      <span className="required-hint">
                        Add the {missingField} above.
                      </span>
                    )}
                    {source === "barcode" && (
                      <button onClick={() => open("barcode")}>
                        Scan again
                      </button>
                    )}
                    {(!targets.length || chosen.length > 0) && (
                      <button
                        className="primary"
                        onClick={save}
                        disabled={!chosen.length || !!incomplete || invalidIsbn}
                      >
                        {source === "edit" ? <Check /> : <Plus />}
                        {source === "edit"
                          ? "Save changes"
                          : source === "shelf"
                            ? "Add " + count(chosen.length, "volume")
                            : targets.length
                              ? "Add separate book"
                              : t("Add to shelf")}
                      </button>
                    )}
                  </div>
                </>
              )}
              {mode==="account" && <LanguagePicker/>}
              {mode === "account" && (
                <StoreSettings
                  key={region}
                  stores={marketplaces}
                  region={region}
                  saved={(next) => {
                    setRegion(next);
                    open();
                    setMessage("Marketplace saved · Amazon." + next);
                  }}
                />
              )}
              {mode === "account" && hosted && (
                <Account
                  username={username}
                  done={() => {
                    open();
                    setMessage("Password changed");
                  }}
                />
              )}
              {mode === "settings" && (
                <>
                  <div className="notice">
                    <KeyRound />
                    {key
                      ? "Using your API key"
                      : hasKey
                        ? "Server key configured"
                        : "No server key"}
                  </div>
                  <p className="muted">
                    Your optional key is held in this tab until you clear it or
                    reload. Manga Shelf forwards it to {providerName} only when
                    you analyze a photo{assistantModel ? "" : " or send an AI question in Ask Shelf"}.
                  </p>
                  {keyField}
                  <div className="bottom">
                    {key && (
                      <button onClick={() => setKey("")}>Clear key</button>
                    )}
                    <button className="primary" onClick={() => open()}>
                      Done
                    </button>
                  </div>
                </>
              )}
              {mode === "homeLink" && hosted && (
                <div className="pair">
                  <QRCodeSVG
                    value={window.location.origin + "/"}
                    size={214}
                    marginSize={4}
                    title="Open Manga Shelf on the home network"
                  />
                  <strong>{window.location.hostname}</strong>
                  <p>
                    Connect your phone to home Wi-Fi, scan the code, then sign
                    in to Manga Shelf. The code contains only the web address.
                  </p>
                </div>
              )}
              {mode === "phone" && (
                <>
                  <p className="muted">
                    Connect your phone to the same trusted Wi-Fi. A code opens
                    local HTTPS access for one phone. Creating another code
                    disconnects the previous phone.
                  </p>
                  {pair && (
                    <div className="pair">
                      <QRCodeSVG value={pair.url} size={210} marginSize={3} />
                      <strong>Scan with your phone within 5 minutes</strong>
                      <p>
                        The local certificate is self-signed. Check the address
                        and SHA-256 fingerprint before trusting it. Some phones
                        restrict live video. You can also select a photo.
                      </p>
                      <code>
                        {pair.url.split("#")[0]}
                        <br />
                        {pair.fingerprint}
                      </code>
                    </div>
                  )}
                  <div className="bottom">
                    <button
                      onClick={() =>
                        run("Disconnecting…", async () => {
                          await api("revoke", { method: "POST" });
                          setPair(undefined);
                          open();
                          setMessage("Phone access off");
                        })
                      }
                    >
                      Turn off
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        run("Preparing code…", async (signal) => {
                          setPair(
                            await api("pair", { method: "POST", signal }),
                          );
                        })
                      }
                    >
                      {pair ? "New code" : "Create pairing code"}
                    </button>
                  </div>
                  <p className="muted">
                    A paired phone can change the library and use the server key
                    for scans and Ask Shelf for up to 12 hours.
                  </p>
                </>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </Modal>
      )}
    </AskShelf>
  );
}
void createInertiaApp({
  resolve: (name) => (name === "Login" ? Login : Library),
  setup({ el, App, props }) {
    createRoot(el!).render(<App {...props} />);
  },
});
