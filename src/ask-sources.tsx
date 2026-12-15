import { useState } from "react";
import { ArrowUpRight, BookOpen } from "lucide-react";
import {
  type Collection,
  type Book,
  languages,
  series,
  vol,
  releaseVolume,
} from "./books";
import { WishButton, type Wishes } from "./wishlist";
import { type Evidence, type Row } from "./ask-stream";
import { t } from "./i18n";

const labels: Record<string, string> = {
  search_books: "Owned books",
  get_series: "Series",
  get_collection_stats: "Shelf summary",
  get_wishlist: "Wishlist",
  get_missing_volumes: "Missing volumes",
  get_upcoming_releases: "Upcoming releases",
  get_release_report: "Release report",
  plan_purchases: "Shopping plan",
};
export type Actions = {
  groups: Collection[];
  wishes: Wishes;
  view: (id: number) => void;
  wishlist: () => void;
  recommend: (book?: Book) => void;
};

function SourceRow({
  row,
  tool,
  currency,
  actions,
}: {
  row: Row;
  tool: string;
  currency?: string;
  actions: Actions;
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
  const label = [row.edition, languages[row.language || ""], row.kind]
    .filter(Boolean)
    .join(" · ");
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
        <strong>
          {row.title}
          {row.volume ? " · Vol. " + row.volume : ""}
        </strong>
        <small>{label}</small>
        {row.owned != null && (
          <small>
            {row.owned} {t("owned")} · {row.verifiedMissing}{" "}
            {t("verified missing")} · {t(row.catalog || "")}
          </small>
        )}
        {row.isbn && <small>ISBN {row.isbn}</small>}
        {row.status && (
          <small>
            {t(row.status)}
            {row.date ? " · " + row.date : ""}
            {row.costCents != null
              ? " · ≈ " + currency + " " + (row.costCents / 100).toFixed(2)
              : ""}
          </small>
        )}
        {row.checked && (
          <small>
            {row.source} · {t("Checked")} {row.checked}
            {row.partial ? " · " + t("Partial catalog") : ""}
          </small>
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

export function Sources({
  sources,
  actions,
}: {
  sources: Evidence[];
  actions: Actions;
}) {
  return (
    <div className="ask-sources">
      {sources.map(({ tool, result: r }, i) => (
        <details key={i} open={i === 0}>
          <summary>
            {t(labels[tool] || tool)}
            {r.total != null ? " · " + r.total : ""}
          </summary>
          {r.books != null && (
            <p>
              {r.books} {t("books")} · {r.editionsWithReport}/{r.editions}{" "}
              {t("editions checked")} · {r.partialReports} {t("partial")} ·{" "}
              {r.isbnConflicts} {t("ISBN conflicts")}
            </p>
          )}
          {r.totalCents != null && (
            <p>
              ≈ {r.currency} {(r.totalCents / 100).toFixed(2)} /{" "}
              {((r.budgetCents || 0) / 100).toFixed(2)}
            </p>
          )}
          {r.items?.map((row, j) => (
            <SourceRow
              key={j}
              row={row}
              tool={tool}
              currency={r.currency}
              actions={actions}
            />
          ))}
          {r.items && !r.items.length && <p>{t("No matching records.")}</p>}
          {r.items && r.total != null && r.total > r.items.length && (
            <p>
              {t("Showing {count} of {total}", {
                count: r.items.length,
                total: r.total,
              })}
            </p>
          )}
          {tool === "get_wishlist" && (
            <button onClick={actions.wishlist}>{t("Open wishlist")}</button>
          )}
        </details>
      ))}
      {actions.wishes.error && <p role="alert">{actions.wishes.error}</p>}
    </div>
  );
}
