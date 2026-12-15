import {
  kinds,
  statuses,
  type Piece,
  type Item,
  type Props,
  type Suggestion,
  starters,
  empty,
  artURL,
  productPhotos,
  matchingExamples,
  editionSuggestion,
  height,
  currencies,
  money,
  Value,
  photoURL,
  digits,
  Art,
  toBase64,
  type Prediction,
  matchDetails,
  searchPiece,
  PhotoChoice,
  official,
} from "./collectible-shared";
import { PieceReview, type ScanGroup } from "./collectible-review";
import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Box,
  Camera,
  Check,
  Gem,
  ImagePlus,
  Pencil,
  Plus,
  ScanBarcode,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api, catalogName, validProductCode } from "./books";
import { Barcode, preparePhoto } from "./camera";
import { Modal } from "./modal";
import { t } from "./i18n";
import "./collectibles.css";

const path = (item: Item) =>
  "collectibles/" + item.id + "?revision=" + item.revision;
function Totals({ items }: { items: Item[] }) {
  const owned = items.filter((i) => i.details.status === "Owned");
  const totals = new Map<string, number>();
  let missing = 0;
  for (const {
    details: { estimate },
  } of owned) {
    if (!estimate) {
      missing++;
      continue;
    }
    totals.set(
      estimate.currency,
      (totals.get(estimate.currency) || 0) +
        Math.round(Number(estimate.amount) * 100),
    );
  }
  if (!owned.length) return null;
  return (
    <div className="piece-totals">
      <strong>
        {t("Estimated value")} · {t("Owned")}
      </strong>{" "}
      {Array.from(totals, ([currency, cents]) => (
        <b key={currency}>
          {money({ currency, amount: String(cents / 100) })} {currency}
        </b>
      ))}
      {missing > 0 && (
        <span>
          {t("Without estimate")} · {missing}
        </span>
      )}
    </div>
  );
}
function matches(piece: Partial<Piece>, query: string) {
  if (!query.trim()) return true;
  const values = Object.values(piece)
    .filter((v): v is string => typeof v === "string")
    .map(catalogName);
  if (piece.kind) values.push(catalogName(t(piece.kind)));
  return query
    .trim()
    .split(/\s+/)
    .every((word) => values.some((v) => v.includes(catalogName(word))));
}

export function Collectibles({
  books,
  currency,
  aiHeaders,
  provider,
  openSeries,
}: Props) {
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [scale, setScale] = useState("");
  const invalidRange = !!(min && max && Number(min) > Number(max));
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const [selected, select] = useState<Item>();
  const [draft, edit] = useState<{
    item?: Item;
    piece: Piece;
    initialPhoto?: Blob;
  }>();
  const [pricing, setPricing] = useState(false);
  function finishReview() {
    setPricing(false);
    edit(undefined);
    reset();
    reload((n) => n + 1);
  }
  const [request, reload] = useState(0);
  useEffect(() => {
    let controller: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let loaded = false;
    async function watch(signal: AbortSignal) {
      try {
        while (!signal.aborted) {
          let version = "";
          const list = await api<Item[]>(
            "collectibles",
            { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) },
            (headers) => {
              version = headers.get("X-Collectibles-Version") || "";
            },
          );
          if (signal.aborted) return;
          setError("");
          loaded = true;
          setItems(list);
          select(
            (current) => current && list.find((item) => item.id === current.id),
          );
          // Refresh the gallery and read-only details. An open editor retains
          // its draft and original revision for conflict checks on save.
          if (!version) return;
          while (!signal.aborted) {
            const changed = await api<boolean>(
              "collectibles/changes?since=" + encodeURIComponent(version),
              { signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]) },
            );
            if (changed) break;
          }
        }
      } catch (e) {
        if (signal.aborted) return;
        if (!loaded) setError((e as Error).message);
        retry = setTimeout(resume, 5000);
      }
    }
    function resume() {
      clearTimeout(retry);
      controller?.abort();
      if (document.hidden) return;
      controller = new AbortController();
      void watch(controller.signal);
    }
    resume();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      clearTimeout(retry);
      controller?.abort();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [request]);
  const list = items || [];
  const titles = [...new Set(books.map((b) => b.title))].sort();
  const linked =
    selected?.details.franchise &&
    titles.find(
      (title) => catalogName(title) === catalogName(selected.details.franchise),
    );
  const visible = list.filter(
    ({ details: p }) =>
      (!kind || p.kind === kind) &&
      (!scale || p.scale === scale) &&
      (!(min || max) ||
        (!!height(p) &&
          Number(height(p)) >= Number(min) &&
          (!max || Number(height(p)) <= Number(max)))) &&
      (!status || p.status === status) &&
      matches(p, query),
  );
  function reset() {
    setKind("");
    setMin("");
    setMax("");
    setScale("");
    setStatus("");
    setQuery("");
  }
  function start(piece: Partial<Piece> = {}, item?: Item) {
    select(undefined);
    const draft = { ...empty(currency), ...piece };
    if (!draft.heightCm && height(draft)) {
      draft.heightCm = height(draft);
      draft.scale = "";
    }
    edit({ item, piece: draft });
  }
  function done(item: Item, removed = false) {
    setItems((list) =>
      removed
        ? list?.filter((i) => i.id !== item.id)
        : [item, ...(list || []).filter((i) => i.id !== item.id)],
    );
    edit(undefined);
    select(undefined);
    if (!removed) reset();
    reload((n) => n + 1);
  }
  return (
    <section className="pieces">
      <div className="piece-hero">
        <div>
          <h1>{t("Collectibles")}</h1>
          <p>{t("Figures, statues and collector’s edition pieces")}</p>
        </div>
        <div className="piece-hero-actions">
          <label className="btn file">
            <Camera />
            {t("Add from photo")}
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  const initialPhoto = await preparePhoto(file, 2400);
                  setError("");
                  edit({ piece: empty(currency), initialPhoto });
                } catch {
                  setError("Try a JPEG or PNG photo.");
                }
              }}
            />
          </label>
          <button className="primary" onClick={() => start()}>
            <Plus />
            {t("Add collectible")}
          </button>
        </div>
      </div>
      {error && (
        <div role="alert">
          {t(error)}{" "}
          <button onClick={() => reload((n) => n + 1)}>{t("Try again")}</button>
        </div>
      )}
      {!items && !error && <p role="status">{t("Loading…")}</p>}
      {items && (
        <>
          <div className="piece-valuation">
            <Totals items={list} />
            {!!list.length && (
              <button onClick={() => setPricing(true)}>
                <Sparkles />
                {t("Estimate all")}
              </button>
            )}
          </div>
          {pricing && (
            <PieceReview
              items={list}
              provider={provider}
              aiHeaders={aiHeaders}
              currency={currency}
              close={() => setPricing(false)}
              saved={finishReview}
            />
          )}
          {!!list.length && (
            <div className="piece-controls">
              <div className="piece-status">
                {["", ...statuses].map((s) => (
                  <button
                    key={s}
                    aria-pressed={status === s}
                    onClick={() => setStatus(s)}
                  >
                    {t(s || "All")}{" "}
                    <b>
                      {list.filter((i) => !s || i.details.status === s).length}
                    </b>
                  </button>
                ))}
              </div>
              <label className="search">
                <Search />
                <input
                  type="search"
                  aria-label={t("Search collectibles")}
                  placeholder={t("Name, game, ID or barcode")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <div className="piece-filters">
                <select
                  aria-label={t("Filter by type")}
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                >
                  <option value="">{t("All types")}</option>
                  {Object.keys(kinds).map((k) => (
                    <option key={k} value={k}>
                      {t(k)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t("Filter by scale")}
                  value={scale}
                  onChange={(e) => setScale(e.target.value)}
                >
                  <option value="">{t("All scales")}</option>
                  {[
                    ...new Set(
                      list
                        .map((i) => i.details.scale)
                        .filter((s) => s && /\d\s*[:/]\s*\d/.test(s)),
                    ),
                  ]
                    .sort()
                    .map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                </select>
                <div className="height-range">
                  <span>{t("Height (cm)")}</span>
                  <input
                    aria-label={t("Minimum height")}
                    placeholder={t("Min")}
                    type="number"
                    step="any"
                    min="0"
                    value={min}
                    onChange={(e) => setMin(e.target.value)}
                  />
                  <span>–</span>
                  <input
                    aria-label={t("Maximum height")}
                    placeholder={t("Max")}
                    type="number"
                    step="any"
                    min="0"
                    value={max}
                    onChange={(e) => setMax(e.target.value)}
                  />
                </div>
                {(kind || scale || min || max || query || status) && (
                  <button onClick={reset}>
                    <X />
                    {t("Clear filters")}
                  </button>
                )}
              </div>
            </div>
          )}
          {invalidRange ? (
            <p role="alert">{t("Minimum height exceeds maximum height.")}</p>
          ) : visible.length > 0 ? (
            <div className="piece-grid">
              {visible.map((item) => {
                const p = item.details;
                return (
                  <button
                    key={item.id}
                    className="piece-card"
                    onClick={() => select(item)}
                  >
                    <Art piece={p} src={photoURL(item)} />
                    <div className="piece-caption">
                      <small>
                        {t(p.kind)}
                        {p.status !== "Owned" && " · " + t(p.status)}
                      </small>
                      <strong>{p.name}</strong>
                      <span>{p.franchise || p.manufacturer}</span>
                      {p.edition && <span>{p.edition}</span>}
                      <span>
                        {[
                          height(p) && height(p) + " cm",
                          p.scale?.includes("/") && p.scale,
                          p.estimate && "≈ " + money(p.estimate),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : list.length ? (
            <div className="empty">
              {t("No matching collectibles.")}
              {query.trim() && (
                <button
                  onClick={() =>
                    start({
                      name: query.trim(),
                      kind: (kind || "Figure") as Piece["kind"],
                    })
                  }
                >
                  {t("Add collectible")}
                </button>
              )}
            </div>
          ) : (
            <div className="piece-empty">
              <div className="piece-plinth">
                <Gem strokeWidth={1.4} />
              </div>
              <h2>{t("What’s on display?")}</h2>
              <p>
                {t(
                  "Add a piece by name, scan the box, or start with a photo. No barcode required.",
                )}
              </p>
              <div className="piece-examples">
                {starters.map((p) => (
                  <button key={p.name} onClick={() => start(p)}>
                    <Plus />
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {selected && (
        <Details
          key={path(selected)}
          item={selected}
          close={() => select(undefined)}
          edit={(piece) => start(piece, selected)}
          another={() => {
            const { franchise, edition, location, box, barcode, status } =
              selected.details;
            start({
              franchise,
              edition,
              location,
              box: true,
              barcode: box ? barcode : "",
              status,
            });
          }}
          linked={linked ? () => openSeries(linked) : undefined}
          remove={() => done(selected, true)}
        />
      )}
      {draft && (
        <Editor
          {...draft}
          items={list}
          titles={titles}
          provider={provider}
          aiHeaders={aiHeaders}
          close={() => edit(undefined)}
          save={done}
          finishReview={finishReview}
        />
      )}
    </section>
  );
}

function Details({
  item,
  close,
  edit,
  remove,
  another,
  linked,
}: {
  item: Item;
  close: () => void;
  edit: (piece: Piece) => void;
  remove: () => void;
  another: () => void;
  linked?: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const p = item.details;
  const [preview, setPreview] = useState(p.catalogArt);
  const displayed = { ...p, catalogArt: preview };
  const possible = editionSuggestion(p);
  const rows = [
    ["Game or series", p.franchise],
    ["Edition / set", p.edition],
    ["Character", p.character],
    ["Manufacturer", p.manufacturer],
    ["Product ID", p.model],
    [p.box ? "Box barcode" : "Barcode", p.barcode],
    ["Height (cm)", height(p)],
    ["Scale / size", p.heightCm || !height(p) ? p.scale : ""],
    ["Condition", p.condition],
    ["Display location", p.location],
    ["Purchase price", p.price && p.price + " " + p.currency],
    ["Notes", p.notes],
  ];
  return (
    <Modal title={p.name} wide close={close}>
      <div className="piece-detail">
        <div>
          <Art piece={displayed} src={preview ? undefined : photoURL(item)} />
          <PhotoChoice
            piece={displayed}
            own={photoURL(item)}
            options={p.catalogArt ? [p.catalogArt] : []}
            previewOnly
            choose={setPreview}
          />
          {possible && (
            <div className="piece-correction">
              <p>
                {t(
                  "The model and scale disagree. Check the edition before estimating a price.",
                )}
              </p>
              <a href={possible.source} target="_blank" rel="noreferrer">
                PROOF · 2B Exploration · 1/7 · 31 cm
              </a>
              <button
                onClick={() =>
                  edit({
                    ...matchDetails(p, possible),
                    catalogArt:
                      preview && productPhotos(possible).includes(preview)
                        ? preview
                        : undefined,
                  })
                }
              >
                {t("Use details")}
              </button>
            </div>
          )}
          {preview && preview !== p.catalogArt && !possible && (
            <button onClick={() => edit(displayed)}>
              {t(
                official(preview) ? "Use official photo" : "Use catalog photo",
              )}
            </button>
          )}
        </div>
        <div>
          <strong>
            {t(p.kind)} · {t(p.status)}
          </strong>
          <dl>
            {rows
              .filter(([, v]) => v)
              .map(([field, v]) => (
                <div key={field}>
                  <dt>{t(field)}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
          </dl>
          {p.estimate && (
            <p>
              {t("Estimated value")} <Value value={p.estimate} />
            </p>
          )}
          <button onClick={() => edit(p)}>
            <Search />
            {t("Photos & prices")}
          </button>
          {linked && (
            <button onClick={linked}>
              <BookOpen />
              {t("View books")}
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert">{t(error)}</p>}
      {confirm ? (
        <>
          <p className="muted">
            {t("Remove this piece and its photo permanently?")}
          </p>
          <div className="bottom">
            <button disabled={busy} onClick={() => setConfirm(false)}>
              {t("Cancel")}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api(path(item), { method: "DELETE" });
                  remove();
                } catch (e) {
                  setError((e as Error).message);
                  setBusy(false);
                }
              }}
            >
              {t("Remove piece")}
            </button>
          </div>
        </>
      ) : (
        <div className="bottom piece-actions">
          <button
            className="icon"
            aria-label={t("Remove collectible")}
            onClick={() => setConfirm(true)}
          >
            <Trash2 />
          </button>
          <button onClick={another}>
            <Box />
            {t("Add another piece from set")}
          </button>
          <button className="primary" onClick={() => edit(p)}>
            <Pencil />
            {t("Edit")}
          </button>
        </div>
      )}
    </Modal>
  );
}

function Editor({
  finishReview,
  initialPhoto,
  piece,
  item,
  items,
  titles,
  provider,
  aiHeaders,
  close,
  save,
}: Pick<Props, "provider" | "aiHeaders"> & {
  initialPhoto?: Blob;
  piece: Piece;
  item?: Item;
  items: Item[];
  titles: string[];
  close: () => void;
  save: (item: Item) => void;
  finishReview: () => void;
}) {
  const [p, set] = useState(piece);
  const [autoSearch, setAutoSearch] = useState(true);
  const [group, setGroup] = useState<ScanGroup>();
  const [options, setOptions] = useState<string[]>(
    piece.catalogArt ? [piece.catalogArt] : [],
  );
  const [photo, changePhoto] = useState<Blob | null | undefined>(initialPhoto);
  const [preview, setPreview] = useState("");
  const [scanner, scan] = useState(false);
  const suggestions = useRef<HTMLDivElement>(null);
  const [hits, results] = useState<Suggestion[]>();
  const [clues, setClues] = useState("");
  const [question, ask] = useState("");
  const [busy, working] = useState("");
  const [error, fail] = useState("");
  const [note, notify] = useState("");
  useEffect(() => {
    if (hits) suggestions.current?.scrollIntoView({ block: "center" });
  }, [hits]);
  const code = digits(p.barcode);
  const valid = !p.barcode.trim() || validProductCode(code);
  const related =
    code && valid
      ? items.filter(
          (i) =>
            i.id !== item?.id &&
            i.details.barcode.padStart(13, "0") === code.padStart(13, "0"),
        )
      : [];
  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  async function run(label: string, action: () => Promise<void>) {
    working(label);
    fail("");
    notify("");
    try {
      await action();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working("");
    }
  }
  function search(barcode?: string) {
    const query = barcode
      ? "barcode=" + barcode
      : "q=" + encodeURIComponent(p.name.trim());
    results(undefined);
    void run("Searching…", async () =>
      results(await api<Suggestion[]>("collectibles/search?" + query)),
    );
  }
  async function research(prediction?: Prediction) {
    const target = prediction ? matchDetails(p, prediction) : p;
    ask(prediction?.question || "");
    if (!target.name || (prediction && !prediction.name)) {
      results([]);
      return;
    }
    const found = await searchPiece(
      target,
      { provider, aiHeaders },
      prediction,
      clues,
    );
    if (found.question) ask(found.question);
    const known = matchingExamples(target, found.online);
    setOptions(
      [...found.online, ...known, ...found.catalog].flatMap(productPhotos),
    );
    results([
      ...found.online,
      ...known,
      ...(prediction ? [prediction] : []),
      ...found.catalog,
    ]);
    if (found.message) notify(found.message);
  }
  function pickPhoto(file?: File) {
    if (!file) return;
    void run("Preparing photo…", async () => {
      changePhoto(await preparePhoto(file, 2400));
      setOptions(p.catalogArt ? [p.catalogArt] : []);
      set({ ...p, catalogArt: undefined });
      results(undefined);
      ask("");
    });
  }
  function useCatalogArt(hit: Suggestion) {
    const photos = productPhotos(hit);
    const art = photos[0];
    setOptions((prev) => [...new Set([...photos, ...prev])]);
    set({ ...(p.name.trim() ? p : matchDetails(p, hit)), catalogArt: art });
    notify("Only the chosen display photo will be saved.");
  }
  function apply(hit: Suggestion) {
    showExamples(false);
    const next = matchDetails(p, hit);
    const photos = productPhotos(hit);
    const art = photos[0];
    if (art) {
      setOptions((prev) => [...new Set([...photos, ...prev])]);
      if (!src) next.catalogArt = art;
    }
    set(next);
    if (!hits?.some((h) => h.estimate)) results(undefined);
    fail("");
    ask("");
    notify("Check the suggested details before saving.");
  }
  const input = (key: keyof Piece, label: string, hint?: string) => (
    <label className="field">
      {t(label)}
      <input
        value={String(p[key])}
        maxLength={240}
        placeholder={hint}
        list={key === "franchise" ? "series-names" : undefined}
        onChange={(e) => set({ ...p, [key]: e.target.value })}
      />
    </label>
  );
  const src = preview || (photo === undefined && item ? photoURL(item) : "");
  const startersForName =
    p.name.trim().length >= 2
      ? starters.filter((s) => matches(s, p.name) && s.name !== p.name)
      : [];
  const [examples, showExamples] = useState(false);
  return (
    <Modal
      wide
      title={t(item ? "Edit collectible" : "Add collectible")}
      close={() => {
        if (busy !== "Saving…") close();
      }}
    >
      <form
        className="piece-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !valid || !p.name.trim()) return;
          void run("Saving…", async () => {
            const body = JSON.stringify({
              details: { ...p, barcode: code },
              photo: p.catalogArt
                ? undefined
                : photo === undefined
                  ? undefined
                  : photo
                    ? await toBase64(await preparePhoto(photo, 1200))
                    : "",
            });
            save(
              await api<Item>(item ? path(item) : "collectibles", {
                method: item ? "PUT" : "POST",
                body,
              }),
            );
          });
        }}
      >
        <fieldset disabled={!!busy}>
          <div className="piece-intro">
            <div>
              <Art piece={p} src={p.catalogArt ? undefined : src} />
              <label className="btn file">
                <ImagePlus />
                {t(src ? "Change photo" : "Add photo")}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    pickPhoto(file);
                  }}
                />
              </label>
              <label className="btn file piece-take">
                <Camera />
                {t("Take photo")}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    pickPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              {src && (
                <button
                  type="button"
                  className="piece-clear"
                  onClick={() => {
                    changePhoto(null);
                    ask("");
                    results(undefined);
                  }}
                >
                  {t(p.catalogArt ? "Discard my photo" : "Remove photo")}
                </button>
              )}
            </div>
            <div>
              <label className="field">
                {t("Piece name")}
                <input
                  required
                  maxLength={240}
                  placeholder={t("Character or product name")}
                  value={p.name}
                  onChange={(e) => {
                    set({ ...p, name: e.target.value });
                    results(undefined);
                  }}
                />
              </label>
              <div className="piece-fields">
                <label className="field">
                  {t("Type")}
                  <select
                    value={p.kind}
                    onChange={(e) =>
                      set({ ...p, kind: e.target.value as Piece["kind"] })
                    }
                  >
                    {Object.keys(kinds).map((k) => (
                      <option key={k} value={k}>
                        {t(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  {t("Status")}
                  <select
                    value={p.status}
                    onChange={(e) =>
                      set({ ...p, status: e.target.value as Piece["status"] })
                    }
                  >
                    {statuses.map((k) => (
                      <option key={k} value={k}>
                        {t(k)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="piece-tools">
                <button type="button" onClick={() => scan(true)}>
                  <ScanBarcode />
                  {t("Scan barcode")}
                </button>
                <button
                  type="button"
                  disabled={p.name.trim().length < 2}
                  onClick={() => search()}
                >
                  <Search />
                  {t("Search by name")}
                </button>
              </div>
              <small>
                {t("Online searches send the name or barcode to UPCitemdb.")}
              </small>
            </div>
          </div>
          <PhotoChoice
            piece={p}
            own={src}
            replacing={!!item?.hasPhoto}
            options={options}
            choose={(catalogArt) => set({ ...p, catalogArt })}
          />
          <div className="piece-ai">
            <label className="field">
              {t("Identification clues")}
              <input
                maxLength={240}
                placeholder={t("Game, height, markings on the base…")}
                value={clues}
                onChange={(e) => setClues(e.target.value)}
              />
            </label>
            {question && <p role="status">{question}</p>}
            {src && (
              <label className="select">
                <input
                  type="checkbox"
                  checked={autoSearch}
                  onChange={(e) => setAutoSearch(e.target.checked)}
                />{" "}
                {t("Find prices for each selected piece in group photos")}
              </label>
            )}
            {src && (
              <small>
                {t(
                  "Scan up to 20 pieces. Each price lookup runs a separate search.",
                )}
              </small>
            )}
            {src && (
              <button
                className="primary"
                type="button"
                onClick={() =>
                  void run("Identifying and searching…", async () => {
                    const image =
                      photo ||
                      (await (async () => {
                        const res = await fetch(src);
                        if (!res.ok) throw Error("Could not read the photo.");
                        return res.blob();
                      })());
                    const prediction = await api<
                      Prediction | { pieces: Prediction[] }
                    >("scan?target=collectible", {
                      method: "POST",
                      body: image,
                      headers: {
                        ...aiHeaders,
                        "X-Collectible-Clues": encodeURIComponent(clues),
                      },
                    });
                    if ("pieces" in prediction) {
                      if (!prediction.pieces.length)
                        throw Error(
                          "No clear match. Try a closer photo or enter details manually.",
                        );
                      if (prediction.pieces.length > 1) {
                        setGroup({
                          pieces: prediction.pieces,
                          image,
                          clues,
                          autoSearch,
                        });
                        return;
                      }
                      await research(prediction.pieces[0]);
                    } else await research(prediction);
                  })
                }
              >
                <Sparkles />
                {t("Identify with AI")}
              </button>
            )}
            <button
              type="button"
              disabled={!p.name.trim()}
              onClick={() => void run("Searching…", () => research())}
            >
              <Search />
              {t("Find photos & prices")}
            </button>
            <small>
              {src
                ? t("Identify sends this photo and clues to {provider}.", {
                    provider,
                  })
                : t("Add a photo to identify the piece with AI.")}{" "}
              {t("Product keywords go to UPCitemdb.")}{" "}
              {provider === "OpenAI" &&
                t(
                  "Web search sends product details and clues to OpenAI. Fees may apply.",
                )}
            </small>
          </div>
          {!item && !hits && !p.name && !p.franchise && (
            <button
              className="piece-examples-toggle"
              type="button"
              aria-expanded={examples}
              onClick={() => showExamples(!examples)}
            >
              {t(examples ? "Hide examples" : "Start from an example")}
            </button>
          )}
          {(hits || startersForName.length > 0 || (examples && !p.name)) && (
            <div ref={suggestions} className="piece-results">
              {hits?.length === 0 ? (
                <span>{t("No catalog match. Enter the details below.")}</span>
              ) : (
                <small>{t("Choose a suggestion to fill in details")}</small>
              )}
              {(hits || (examples && !p.name ? starters : startersForName)).map(
                (hit, i) => {
                  const art = productPhotos(hit)[0];
                  return (
                    <div className="piece-hit" key={i}>
                      <button type="button" onClick={() => apply(hit)}>
                        {art ? (
                          <img
                            alt=""
                            loading="lazy"
                            src={artURL(art)}
                            onError={(e) => (e.currentTarget.hidden = true)}
                          />
                        ) : (
                          <Plus />
                        )}
                        <span>
                          {hit.name}
                          <small>
                            {[
                              !art &&
                                hit.source &&
                                t("No photo available for this match."),
                              hit.franchise,
                              hit.manufacturer,
                              hit.model,
                              hit.barcode,
                              hit.heightCm && hit.heightCm + " cm",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </span>
                      </button>
                      {hit.source && (
                        <a href={hit.source} target="_blank" rel="noreferrer">
                          {new URL(hit.source).hostname}
                        </a>
                      )}
                      {art && (
                        <button
                          type="button"
                          onClick={() => useCatalogArt(hit)}
                        >
                          {t(
                            official(art)
                              ? "Use official photo"
                              : "Use catalog photo",
                          )}
                        </button>
                      )}
                      {hit.estimate &&
                        (!p.box ||
                          hit.source ||
                          p.kind === "Collector's edition") && (
                          <>
                            <Value value={hit.estimate} />
                            <button
                              type="button"
                              onClick={() => {
                                set({ ...p, estimate: hit.estimate });
                                results(undefined);
                                notify("Estimate added. Save to keep it.");
                              }}
                            >
                              {t("Use estimate")}
                            </button>
                          </>
                        )}
                    </div>
                  );
                },
              )}
              {hits && (
                <button type="button" onClick={() => results(undefined)}>
                  <X />
                  {t("Dismiss")}
                </button>
              )}
            </div>
          )}
          <div className="piece-fields">
            {input(
              "franchise",
              "Game or series",
              "Clair Obscur: Expedition 33",
            )}
            {input("edition", "Edition / set", "Collector’s Edition")}
            {input("character", "Character")}
            {input("manufacturer", "Manufacturer")}
            {input("model", "Product ID", "Nendoroid #2367")}
            {input("scale", "Scale", "1/7")}
            <label className="field">
              {t("Height (cm)")}
              <input
                type="number"
                min=".01"
                max="10000"
                step=".01"
                placeholder="20.3"
                value={p.heightCm}
                onChange={(e) => set({ ...p, heightCm: e.target.value })}
              />
            </label>
          </div>
          <datalist id="series-names">
            {[
              ...new Set([
                ...titles,
                ...items.map((i) => i.details.franchise).filter(Boolean),
              ]),
            ].map((title) => (
              <option key={title} value={title} />
            ))}
          </datalist>
          <div className="piece-code">
            <label className="field">
              {t("Barcode")}
              <input
                value={p.barcode}
                inputMode="numeric"
                placeholder="JAN / EAN / UPC"
                maxLength={24}
                onChange={(e) => {
                  set({ ...p, barcode: e.target.value });
                  results(undefined);
                }}
              />
            </label>
            <button
              type="button"
              disabled={!code || !valid}
              onClick={() => search(code)}
            >
              {t("Look up")}
            </button>
          </div>
          {!valid && (
            <p role="alert">
              {t(
                "Check the 12 or 13 barcode digits. Use Product ID for other codes.",
              )}
            </p>
          )}
          <label className="select">
            <input
              type="checkbox"
              checked={p.box}
              onChange={(e) => set({ ...p, box: e.target.checked })}
            />
            {t("Shared box barcode")}
          </label>
          {!!related.length && (
            <p className="muted">
              {t("Also saved with this barcode")} ·{" "}
              {related.map((i) => i.details.name).join(", ")}
            </p>
          )}
          <div className="piece-fields">
            {input("condition", "Condition", t("Sealed, displayed…"))}
            {input("location", "Display location")}
            <label className="field">
              {t("Purchase price")}
              <input
                type="number"
                step=".01"
                min="0"
                max="999999.99"
                value={p.price}
                onChange={(e) => set({ ...p, price: e.target.value })}
              />
            </label>
            <label className="field">
              {t("Currency")}
              <select
                value={p.currency}
                onChange={(e) => set({ ...p, currency: e.target.value })}
              >
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              {t("Estimated value")}
              <input
                type="number"
                step=".01"
                min="0"
                max="999999.99"
                value={p.estimate?.amount || ""}
                onChange={(e) =>
                  set({
                    ...p,
                    estimate: e.target.value
                      ? {
                          amount: e.target.value,
                          currency: p.estimate?.currency || p.currency,
                        }
                      : undefined,
                  })
                }
              />
            </label>
            <label className="field">
              {t("Estimate currency")}
              <select
                disabled={!p.estimate}
                value={p.estimate?.currency || p.currency}
                onChange={(e) =>
                  set({
                    ...p,
                    estimate: {
                      amount: p.estimate!.amount,
                      currency: e.target.value,
                    },
                  })
                }
              >
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          {p.estimate?.source && <Value value={p.estimate} />}
          <small>
            {t(
              "Check the listing date and exact edition. Use the individual price for a piece from a set.",
            )}
          </small>
          <label className="field">
            {t("Notes")}
            <textarea
              rows={3}
              maxLength={2000}
              value={p.notes}
              onChange={(e) => set({ ...p, notes: e.target.value })}
            />
          </label>
        </fieldset>
        <div className="piece-save">
          {error && <p role="alert">{t(error)}</p>}
          {(note || busy) && <p role="status">{t(busy || note)}</p>}
          <div className="bottom">
            <button type="button" disabled={busy === "Saving…"} onClick={close}>
              {t("Cancel")}
            </button>
            <button
              className="primary"
              type="submit"
              disabled={!!busy || !valid || !p.name.trim()}
            >
              <Check />
              {t("Save collectible")}
            </button>
          </div>
        </div>
      </form>
      {group && (
        <PieceReview
          group={group}
          items={items}
          aiHeaders={aiHeaders}
          provider={provider}
          currency={p.currency}
          close={() => setGroup(undefined)}
          saved={finishReview}
        />
      )}
      {scanner && (
        <Modal title={t("Scan barcode")} close={() => scan(false)}>
          <Barcode
            product
            onRead={(barcode) => {
              set({ ...p, barcode });
              scan(false);
              search(barcode);
            }}
          />
          <p className="muted">
            {t("Online searches send the name or barcode to UPCitemdb.")}
          </p>
        </Modal>
      )}
    </Modal>
  );
}
