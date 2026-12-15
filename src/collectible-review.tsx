import { useEffect, useRef, useState } from "react";
import { Check, Plus, Search, Sparkles } from "lucide-react";
import { api, catalogName } from "./books";
import { Modal } from "./modal";
import { t } from "./i18n";
import {
  Art,
  PhotoChoice,
  Value,
  currencies,
  empty,
  artURL,
  productPhotos,
  matchingExamples,
  kinds,
  matchDetails,
  money,
  official,
  photoURL,
  searchPiece,
  statuses,
  type Item,
  type Piece,
  type Prediction,
  type SearchSettings,
  type Suggestion,
} from "./collectible-shared";
import "./collectible-review.css";

export type ScanGroup = {
  pieces: Prediction[];
  image: Blob;
  autoSearch: boolean;
  clues: string;
};
type Row = {
  piece: Piece;
  item?: Item;
  prediction?: Prediction;
  selected: boolean;
  duplicate?: boolean;
  crop?: string;
  offers: Suggestion[];
  message?: string;
  clues?: string;
  skipCrop?: boolean;
  expand?: boolean;
};
type Props = SearchSettings & {
  group?: ScanGroup;
  items: Item[];
  currency: string;
  close: () => void;
  saved: () => void;
};

// The source image stays in memory. Only the chosen cutout can be saved.
async function cutouts(group: ScanGroup) {
  const image = await createImageBitmap(group.image);
  try {
    return group.pieces.map(({ bounds: b }) => {
      if (!b) return "";
      const w = ((b.right - b.left) * image.width) / 1000;
      const h = ((b.bottom - b.top) * image.height) / 1000;
      if (w < 2 || h < 2 || w * h >= image.width * image.height * 0.95)
        return "";
      const canvas = document.createElement("canvas");
      const factor = Math.min(1, 420 / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * factor));
      canvas.height = Math.max(1, Math.round(h * factor));
      canvas
        .getContext("2d")!
        .drawImage(
          image,
          (b.left * image.width) / 1000,
          (b.top * image.height) / 1000,
          w,
          h,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      return canvas.toDataURL("image/jpeg", 0.84);
    });
  } finally {
    image.close();
  }
}

function samePiece(a: Piece, b: Piece) {
  if (
    a.model &&
    b.model &&
    catalogName(a.model) === catalogName(b.model) &&
    a.manufacturer &&
    a.manufacturer === b.manufacturer
  )
    return true;
  return (
    !!a.name &&
    catalogName(a.name) === catalogName(b.name) &&
    (!a.franchise ||
      !b.franchise ||
      catalogName(a.franchise) === catalogName(b.franchise))
  );
}

function reviewRows({ group, items, currency }: Props): Row[] {
  if (!group)
    return items.map((item) => ({
      item,
      piece: item.details,
      selected: true,
      offers: [],
    }));
  const seen = items.map((i) => i.details);
  return group.pieces.map((prediction) => {
    const piece = matchDetails(empty(currency), prediction);
    const duplicate = seen.some((existing) => samePiece(piece, existing));
    seen.push(piece);
    return {
      piece,
      prediction,
      duplicate,
      expand: !piece.name,
      selected: !!piece.name && !prediction.uncertain && !duplicate,
      offers: [],
      message: prediction.question,
    };
  });
}

function estimateKey(p: Piece) {
  return JSON.stringify(p.estimate);
}

function safeProposal(piece: Piece, hit: Suggestion) {
  if (!hit.estimate || !hit.estimate.source || hit.kind !== piece.kind)
    return false;
  if (
    piece.model &&
    hit.model &&
    catalogName(piece.model) !== catalogName(hit.model)
  )
    return false;
  if (
    piece.franchise &&
    hit.franchise &&
    catalogName(hit.franchise) !== catalogName(piece.franchise)
  )
    return false;
  if (
    piece.edition &&
    hit.edition &&
    catalogName(piece.edition) !== catalogName(hit.edition)
  )
    return false;
  if (piece.box && !hit.source && piece.kind !== "Collector's edition")
    return false;
  if (
    !piece.box &&
    piece.barcode &&
    hit.barcode &&
    piece.barcode.padStart(13, "0") === hit.barcode.padStart(13, "0")
  )
    return true;
  if (!hit.source) return false;
  const exactModel =
    piece.model &&
    hit.model &&
    piece.manufacturer &&
    hit.manufacturer &&
    catalogName(piece.manufacturer) === catalogName(hit.manufacturer) &&
    catalogName(piece.model) === catalogName(hit.model);
  return !!exactModel || catalogName(piece.name) === catalogName(hit.name);
}

export function PieceReview(props: Props) {
  const { group, currency, close, saved } = props;
  const [rows, setRows] = useState(() => reviewRows(props));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(!!group);
  const [running, setRunning] = useState<{
    index: number;
    step: number;
    total: number;
  }>();
  const job = useRef<AbortController | null>(null);
  const selected = rows.filter((r) => r.selected);
  const changes = selected.filter(
    (r) =>
      !r.item ||
      (r.piece.estimate &&
        estimateKey(r.piece) !== estimateKey(r.item.details)),
  );
  const priced = selected.filter((r) => r.piece.estimate);
  const totals = new Map<string, number>();
  for (const {
    piece: { estimate: v },
  } of priced)
    if (v)
      totals.set(
        v.currency,
        (totals.get(v.currency) || 0) + Math.round(Number(v.amount) * 100),
      );

  function patch(index: number, change: Partial<Row>) {
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...change } : r)),
    );
  }
  async function lookup(indexes: number[]) {
    if (job.current || !indexes.length) return;
    const controller = new AbortController();
    job.current = controller;
    setError("");
    try {
      for (const [step, index] of indexes.entries()) {
        const { piece, prediction } = rows[index];
        setRunning({ index, step: step + 1, total: indexes.length });
        const found = await searchPiece(
          piece,
          props,
          prediction,
          [group?.clues, rows[index].clues].filter(Boolean).join(" "),
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const known = group ? matchingExamples(piece, found.online) : [];
        const offers = [...found.online, ...known, ...found.catalog];
        const candidates = offers.filter((hit) => safeProposal(piece, hit));
        const preferred = candidates.filter(
          (h) => h.estimate?.currency === piece.currency,
        );
        const exact = preferred.length ? preferred : candidates;
        const suggested =
          !piece.estimate && !found.question && exact.length === 1
            ? exact[0].estimate
            : piece.estimate;
        const changed = { ...piece, estimate: suggested };
        const notes = [found.question, found.message].filter(Boolean).join(" ");
        patch(index, {
          piece: changed,
          offers,
          message:
            notes ||
            prediction?.question ||
            (!offers.some((h) => h.estimate)
              ? "No individual price found."
              : ""),
        });
      }
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (job.current === controller) {
        job.current = null;
        setRunning(undefined);
      }
    }
  }
  const searchable = rows.flatMap((r, i) =>
    r.selected && r.piece.name.trim() ? [i] : [],
  );
  useEffect(() => {
    let live = true;
    if (group)
      void cutouts(group)
        .then((crops) => {
          if (live)
            setRows((prev) =>
              prev.map((row, i) => ({ ...row, crop: crops[i] })),
            );
        })
        .catch(() => {
          if (live)
            setError(
              "Could not prepare individual photos. Choose a catalog photo instead.",
            );
        })
        .finally(() => {
          if (!live) return;
          setPreparing(false);
          if (group.autoSearch) void lookup(searchable);
        });
    return () => {
      live = false;
      job.current?.abort();
      job.current = null;
    };
  }, []);

  async function save() {
    if (!changes.length || saving || running || preparing) return;
    setSaving(true);
    setError("");
    try {
      const payload = group
        ? {
            pieces: changes.map(({ piece, crop, skipCrop }) => ({
              details: piece,
              photo:
                piece.catalogArt || skipCrop ? undefined : crop?.split(",")[1],
            })),
          }
        : {
            estimates: changes.map(({ item, piece }) => ({
              id: item!.id,
              revision: item!.revision,
              estimate: piece.estimate,
            })),
          };
      await api("collectibles/batch", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      saved();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  const locked = !!running || saving || preparing;
  function selectAll(all: boolean) {
    setRows(rows.map((r) => ({ ...r, selected: all })));
  }
  return (
    <Modal
      title={t(group ? "Review collectibles" : "Estimate all")}
      className="piece-review"
      close={() => {
        if (!saving) close();
      }}
    >
      <p className="muted">
        {t(
          group
            ? "Check the names and choose a display photo for each piece. Only checked pieces will be added."
            : "Look up selected pieces across your collection. Current estimates stay in place unless you choose a replacement.",
        )}
      </p>
      <div className="review-toolbar">
        <button
          disabled={locked}
          onClick={() => selectAll(selected.length !== rows.length)}
        >
          {t(selected.length === rows.length ? "Select none" : "Select all")}
        </button>
        {!group && rows.some((r) => !r.piece.estimate) && (
          <button
            disabled={locked}
            onClick={() =>
              setRows(rows.map((r) => ({ ...r, selected: !r.piece.estimate })))
            }
          >
            {t("Select unpriced")}
          </button>
        )}
        {running ? (
          <span role="status">
            {t("Searching…")} {running.step}/{running.total}
          </span>
        ) : (
          <button
            disabled={locked || !searchable.length}
            onClick={() => void lookup(searchable)}
          >
            <Sparkles />
            {t("Find photos & prices")} · {searchable.length}
          </button>
        )}
      </div>
      <small>
        {t("Product keywords go to UPCitemdb.")}{" "}
        {props.provider === "OpenAI" &&
          t(
            "Web search sends product details and clues to OpenAI. Fees may apply.",
          )}
      </small>

      {rows.map((row, i) => {
        const { piece: p, item } = row;
        const own = item ? photoURL(item) : row.crop || "";
        const photoKeys = row.offers
          .flatMap(productPhotos)
          .sort((a, b) => Number(official(b)) - Number(official(a)));
        function update(change: Partial<Piece>) {
          patch(i, { piece: { ...p, ...change } });
        }
        function identify(change: Partial<Piece>) {
          patch(i, {
            piece: {
              ...p,
              ...change,
              estimate: undefined,
              catalogArt: undefined,
            },
            offers: [],
            message: "",
            prediction: undefined,
            clues: row.clues ?? row.prediction?.clues,
          });
        }
        return (
          <fieldset key={i} className="review-row" disabled={locked}>
            <div className="review-row-head">
              <label className="select">
                <input
                  type="checkbox"
                  checked={row.selected}
                  onChange={(e) => patch(i, { selected: e.target.checked })}
                />
                <span>
                  {i + 1}. {p.name || t("Unknown piece")}
                </span>
              </label>
              {row.duplicate ? (
                <b>{t("Possible duplicate")}</b>
              ) : row.prediction?.uncertain ? (
                <b>{t("Check match")}</b>
              ) : null}
            </div>
            <div className="review-piece">
              <Art
                piece={p}
                src={p.catalogArt || row.skipCrop ? undefined : own}
              />
              <div>
                <div>{[t(p.kind), t(p.status)].join(" · ")}</div>
                <p className="muted">
                  {[
                    p.franchise,
                    p.edition,
                    p.model,
                    p.heightCm && p.heightCm + " cm",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {p.estimate && <Value value={p.estimate} />}
                {row.message ? (
                  <p className="muted">{t(row.message)}</p>
                ) : (
                  !p.estimate &&
                  row.offers.some((h) => h.estimate) && (
                    <p className="muted">
                      {t("Review matches to choose a price.")}
                    </p>
                  )
                )}
              </div>
            </div>
            {group && (
              <PhotoChoice
                piece={p}
                own={own}
                options={photoKeys}
                skip={!!row.skipCrop}
                choose={(catalogArt, skipCrop) =>
                  patch(i, { piece: { ...p, catalogArt }, skipCrop })
                }
              />
            )}
            {(row.message || row.clues !== undefined) && (
              <label className="field">
                {t("Identification clues")}
                <input
                  maxLength={240}
                  placeholder={t("Game, height, markings on the base…")}
                  value={row.clues || ""}
                  onChange={(e) => patch(i, { clues: e.target.value })}
                />
              </label>
            )}
            <div className="review-prices">
              <label className="field">
                {t("Estimated value")}
                <input
                  type="number"
                  step=".01"
                  min="0"
                  max="999999.99"
                  value={p.estimate?.amount || ""}
                  onChange={(e) =>
                    update({
                      estimate: e.target.value
                        ? {
                            amount: e.target.value,
                            currency: p.estimate?.currency || currency,
                          }
                        : undefined,
                    })
                  }
                />
              </label>
              <label className="field">
                {t("Currency")}
                <select
                  disabled={!p.estimate}
                  value={p.estimate?.currency || currency}
                  onChange={(e) =>
                    update({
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
              <button
                disabled={!p.name.trim()}
                onClick={() => void lookup([i])}
              >
                <Search />
                {t("Search")}
              </button>
            </div>
            {item &&
              item.details.estimate &&
              estimateKey(p) !== estimateKey(item.details) && (
                <button
                  onClick={() => update({ estimate: item.details.estimate })}
                >
                  {t("Keep current estimate")}
                </button>
              )}
            {group && (
              <details open={row.expand}>
                <summary>{t("Edit details")}</summary>
                <label className="field">
                  {t("Piece name")}
                  <input
                    value={p.name}
                    maxLength={240}
                    onChange={(e) => identify({ name: e.target.value })}
                  />
                </label>
                <label className="field">
                  {t("Game or series")}
                  <input
                    maxLength={240}
                    value={p.franchise}
                    onChange={(e) => identify({ franchise: e.target.value })}
                  />
                </label>
                <div className="piece-fields">
                  <label className="field">
                    {t("Type")}
                    <select
                      value={p.kind}
                      onChange={(e) =>
                        identify({ kind: e.target.value as Piece["kind"] })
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
                        update({
                          status: e.target.value as Piece["status"],
                        })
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

                <div className="piece-fields">
                  {(
                    [
                      ["character", "Character"],
                      ["edition", "Edition / set"],
                      ["model", "Product ID"],
                      ["barcode", "Barcode"],
                      ["manufacturer", "Manufacturer"],
                      ["heightCm", "Height (cm)"],
                      ["scale", "Scale"],
                      ["location", "Display location"],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="field">
                      {t(label)}
                      <input
                        maxLength={240}
                        value={p[field]}
                        onChange={(e) =>
                          (field === "location" ? update : identify)({
                            [field]: e.target.value,
                          })
                        }
                      />
                    </label>
                  ))}
                  <label className="select">
                    <input
                      type="checkbox"
                      checked={p.box}
                      onChange={(e) => identify({ box: e.target.checked })}
                    />
                    {t("Shared box barcode")}
                  </label>
                </div>
              </details>
            )}
            {row.offers.length > 0 && (
              <details className="review-offers">
                <summary>
                  {t("Review matches")} · {row.offers.length}
                </summary>
                {row.offers.map((hit, j) => (
                  <div key={j} className="piece-hit">
                    <strong>{hit.name}</strong>
                    <MatchPhotos
                      hit={hit}
                      selected={p.catalogArt}
                      choose={
                        group
                          ? (key) =>
                              patch(i, {
                                piece: { ...p, catalogArt: key },
                                skipCrop: false,
                              })
                          : undefined
                      }
                    />
                    <span>
                      {[
                        hit.franchise,
                        hit.edition,
                        hit.manufacturer,
                        hit.model,
                        hit.heightCm && hit.heightCm + " cm",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {hit.source && (
                      <a href={hit.source} target="_blank" rel="noreferrer">
                        {new URL(hit.source).hostname}
                      </a>
                    )}
                    {hit.estimate && <Value value={hit.estimate} />}
                    {group && (
                      <button
                        onClick={() => {
                          const next = matchDetails(p, hit);
                          if (
                            p.estimate?.source &&
                            p.estimate.source !== hit.estimate?.source &&
                            !samePiece(next, p)
                          )
                            next.estimate = undefined;
                          if (
                            !samePiece(next, p) &&
                            !productPhotos(hit).includes(next.catalogArt || "")
                          )
                            next.catalogArt = undefined;
                          update(next);
                        }}
                      >
                        {t("Use details")}
                      </button>
                    )}
                    {hit.estimate && (
                      <button
                        onClick={() => update({ estimate: hit.estimate })}
                      >
                        {t("Use estimate")}
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
          </fieldset>
        );
      })}
      {group && (
        <button
          disabled={locked || rows.length >= 20}
          onClick={() =>
            setRows([
              ...rows,
              {
                selected: true,
                piece: empty(currency),
                offers: [],
                expand: true,
              },
            ])
          }
        >
          <Plus />
          {t("Add missed piece")}
        </button>
      )}
      <div className="review-save">
        {error && <p role="alert">{t(error)}</p>}
        {running && (
          <div role="status">
            {t("Searching…")} {running.step}/{running.total} ·{" "}
            {rows[running.index].piece.name}
          </div>
        )}
        <div>
          {selected.length}/{rows.length} {t("selected")} · {priced.length}{" "}
          {t("priced")}{" "}
          {Array.from(totals, ([currency, cents]) => (
            <strong key={currency}>
              {" "}
              · {money({ amount: String(cents / 100), currency })} {currency}
            </strong>
          ))}
        </div>
        <div className="bottom">
          {running ? (
            <button onClick={() => job.current?.abort()}>
              {t("Stop search")}
            </button>
          ) : (
            <button disabled={saving} onClick={close}>
              {t("Cancel")}
            </button>
          )}
          <button
            className="primary"
            disabled={
              locked ||
              !changes.length ||
              changes.some((r) => !r.piece.name.trim())
            }
            onClick={() => void save()}
          >
            <Check />
            {t(group ? "Add selected" : "Save estimates")} · {changes.length}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function MatchPhotos({
  hit,
  selected,
  choose,
}: {
  hit: Suggestion;
  selected?: string;
  choose?: (key: string) => void;
}) {
  const keys = productPhotos(hit);
  if (!keys.length)
    return <small>{t("No photo available for this match.")}</small>;
  return (
    <div className="match-photos">
      {keys.map((key, i) =>
        choose ? (
          <button
            key={key}
            type="button"
            aria-label={
              t(official(key) ? "Use official photo" : "Use catalog photo") +
              " " +
              (i + 1)
            }
            aria-pressed={selected === key}
            onClick={() => choose(key)}
          >
            <img
              loading="lazy"
              src={artURL(key)}
              alt=""
              onError={(e) => {
                e.currentTarget.parentElement!.hidden = true;
              }}
            />
          </button>
        ) : (
          <img
            key={key}
            loading="lazy"
            src={artURL(key)}
            alt={hit.name}
            onError={(e) => (e.currentTarget.hidden = true)}
          />
        ),
      )}
    </div>
  );
}
