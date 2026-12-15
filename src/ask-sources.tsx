import { useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  BookmarkMinus,
  CalendarDays,
  ChevronDown,
  Heart,
  LibraryBig,
  ListChecks,
  ShoppingBag,
} from "lucide-react";
import {
  type Collection,
  type Book,
  languages,
  series,
  vol,
  releaseVolume,
} from "./books";
import { WishButton, type Wishes } from "./wishlist";
import { StoreLinks } from "./store-links";
import { ShelfSummary } from "./ask-summary";
import { type Evidence, type Row } from "./ask-stream";
import { t } from "./i18n";

const labels = {
  search_books: ["Owned books", BookOpen],
  get_series: ["Series", LibraryBig],
  get_collection_stats: ["Shelf summary", LibraryBig],
  get_wishlist: ["Wishlist", Heart],
  get_missing_volumes: ["Missing volumes", BookmarkMinus],
  get_upcoming_releases: ["Upcoming releases", CalendarDays],
  get_release_report: ["Release report", ListChecks],
  plan_purchases: ["Shopping plan", ShoppingBag],
} as const;
const basis = {
  series: "Your series price",
  publisher: "Publisher list price",
  format: "Your format price",
  default: "Default format estimate",
};
export type Actions = {
  groups: Collection[];
  wishes: Wishes;
  region: string;
  view: (id: number) => void;
  wishlist: () => void;
  recommend: (book?: Book) => void;
};

function money(cents: number, currency: string) {
  return new Intl.NumberFormat(document.documentElement.lang, {
    style: "currency",
    currency,
  }).format(cents / 100);
}

function edition(row: Row) {
  return [row.edition, languages[row.language || ""], row.kind]
    .filter(Boolean)
    .join(" · ");
}

function SourceRow({
  row,
  tool,
  currency,
  actions,
  grouped,
}: {
  row: Row;
  tool: string;
  currency?: string;
  actions: Actions;
  grouped: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const group = actions.groups.find((g) => series(g.first) === series(row));
  const owned = group?.items.find(
    (b) => vol(b.volume) === vol(row.volume || ""),
  );
  const release = group?.report?.releases.find(
    (v) => releaseVolume(v) === row.volume,
  );
  const wish = tool === "get_wishlist";
  const representative =
    owned || (tool === "get_series" ? group?.first : undefined);
  const id = representative?.id;
  const cover =
    representative?.artwork || representative?.cover
      ? "/api/books/" + id + "/cover?v=" + (representative.cover || "catalog")
      : release?.cover;
  const candidate: Book = {
    title: row.title,
    volume: row.volume,
    language: row.language,
    edition: row.edition,
    kind: row.kind,
    isbn: row.isbn || "",
    binding: group?.first.binding,
  };
  const current =
    release &&
    group?.report?.checked === row.checked &&
    (release.isbn || "") === (row.isbn || "");
  const priced = row.costCents != null && !!currency;
  const volume = row.volume && "Vol. " + row.volume;
  return (
    <div className="ask-record">
      {cover && !failed ? (
        <img
          src={cover}
          referrerPolicy="no-referrer"
          loading="lazy"
          alt=""
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="ask-placeholder">
          <BookOpen size={18} />
        </span>
      )}
      <div>
        <div className="ask-row-title">
          <strong>
            {grouped && volume
              ? volume
              : [row.title, volume].filter(Boolean).join(" · ")}
          </strong>
          {priced && <b>{money(row.costCents!, currency)}</b>}
        </div>
        {!grouped && <small>{edition(row)}</small>}
        {row.owned != null && (
          <small>
            {row.owned} {t("owned")} · {row.verifiedMissing}{" "}
            {t("verified missing")} · {t(row.catalog || "")}
          </small>
        )}
        {row.priceBasis && <small>{t(basis[row.priceBasis])}</small>}
        {row.listUSDCents && row.priceBasis !== "publisher" ? (
          <small>
            {t("Publisher list price")} · USD{" "}
            {(row.listUSDCents / 100).toFixed(2)}
          </small>
        ) : null}
        {row.isbn && <small>ISBN {row.isbn}</small>}
        {row.status && !priced && (
          <small>
            {t(row.status)}
            {row.date ? " · " + row.date : ""}
          </small>
        )}
        {!grouped && <Report row={row} />}
        {(priced || row.status === "missing" || row.status === "upcoming") &&
          !owned && (
            <div className="ask-shops">
              <StoreLinks book={candidate} region={actions.region} />
            </div>
          )}
      </div>
      {id ? (
        <button
          className="icon"
          title={t("View volume")}
          aria-label={t("View volume") + " · " + row.title}
          onClick={() => actions.view(id)}
        >
          <ArrowUpRight />
        </button>
      ) : !wish && current && row.status !== "owned" ? (
        <WishButton compact book={candidate} wishes={actions.wishes} />
      ) : null}
    </div>
  );
}

function Report({ row }: { row: Row }) {
  return row.checked ? (
    <small>
      {row.source} ·{" "}
      <span className="ask-date">
        {t("Checked")} {row.checked}
      </span>
      {row.partial ? " · " + t("Partial catalog") : ""}
    </small>
  ) : null;
}

// Preserve the order used in follow-ups such as "the second one", including
// chronological release lists. Only adjacent volumes share an edition header.
function byEdition(rows: Row[]) {
  const groups: Row[][] = [];
  for (const row of rows) {
    const previous = groups.at(-1);
    if (
      previous &&
      series(previous[0]) === series(row) &&
      previous[0].checked === row.checked
    )
      previous.push(row);
    else groups.push([row]);
  }
  return groups;
}

export function Sources({
  sources,
  actions,
}: {
  sources: Evidence[];
  actions: Actions;
}) {
  const primary = sources.findIndex(
    (s) => s.result.pageCostCents != null || s.tool === "plan_purchases",
  );
  const first =
    primary >= 0
      ? primary
      : sources.findIndex(
          (s) => s.tool !== "get_series" && s.tool !== "get_collection_stats",
        );
  const ordered =
    first > 0
      ? [sources[first], ...sources.filter((_, i) => i !== first)]
      : sources;
  return (
    <div className="ask-sources">
      {ordered.map(({ tool, result: r }, i) => {
        const [label, Icon] = labels[tool as keyof typeof labels] ?? [
          tool,
          BookOpen,
        ];
        const count = r.total ?? r.items?.length;
        const price = r.pageCostCents ?? r.totalCents;
        const paged = r.items && r.total != null && r.total > r.items.length;
        return (
          <details key={tool + i} open={i === 0}>
            <summary>
              <Icon size={16} aria-hidden="true" />
              {t(label)}
              {count != null && <span>{count}</span>}
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            {r.books != null && <ShelfSummary result={r} />}
            {price != null && r.currency && !!r.items?.length && (
              <div className="ask-total">
                <div>
                  <strong>
                    {t(
                      paged ? "Estimate for these volumes" : "Estimated total",
                    )}
                  </strong>
                  <b>{money(price, r.currency)}</b>
                </div>
                {r.budgetCents != null && (
                  <small>
                    {t("Budget")} {money(r.budgetCents, r.currency)} ·{" "}
                    {money(r.budgetCents - price, r.currency)} {t("remaining")}
                  </small>
                )}
                <small>{t("Check stores for current prices.")}</small>
              </div>
            )}
            {byEdition(r.items ?? []).map((rows, j) => {
              const grouped =
                rows.length > 1 || (price != null && !!rows[0].volume);
              return (
                <div key={j} className="ask-edition">
                  {grouped && (
                    <div className="ask-edition-head">
                      <strong>{rows[0].title}</strong>
                      <small>{edition(rows[0])}</small>
                      <Report row={rows[0]} />
                    </div>
                  )}
                  {rows.map((row, k) => (
                    <SourceRow
                      key={k}
                      row={row}
                      tool={tool}
                      currency={r.currency}
                      actions={actions}
                      grouped={grouped}
                    />
                  ))}
                </div>
              );
            })}
            {r.items && !r.items.length && <p>{t("No matching records.")}</p>}
            {paged && (
              <p>
                {t("Showing {count} of {total}", {
                  count: r.items!.length,
                  total: r.total!,
                })}
              </p>
            )}
            {tool === "get_wishlist" && (
              <button onClick={actions.wishlist}>{t("Open wishlist")}</button>
            )}
          </details>
        );
      })}
      {actions.wishes.error && <p role="alert">{actions.wishes.error}</p>}
    </div>
  );
}
