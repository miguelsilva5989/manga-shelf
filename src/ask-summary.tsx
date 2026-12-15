import {
  ArrowRight,
  BookOpen,
  BookmarkMinus,
  CalendarDays,
  LibraryBig,
} from "lucide-react";
import { t } from "./i18n";
import type { Evidence } from "./ask-stream";

export function ShelfSummary({
  result,
  showMissing,
}: {
  result: Evidence["result"];
  showMissing?: () => void;
}) {
  const {
    books = 0,
    editions = 0,
    editionsWithReport: checked = 0,
    verifiedMissing: missing = 0,
    upcoming = 0,
    partialReports,
    isbnConflicts,
  } = result;
  const coverage = editions ? checked / editions : 0;
  const percent = new Intl.NumberFormat(document.documentElement.lang, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(coverage);
  return (
    <section className="ask-summary" aria-label={t("Shelf summary")}>
      <h4>{t("Shelf summary")}</h4>
      <dl>
        {(
          [
            [BookOpen, "Books", books],
            [LibraryBig, "Editions", editions],
            [BookmarkMinus, "Verified missing", missing],
            [CalendarDays, "Upcoming", upcoming],
          ] as const
        ).map(([Icon, label, count]) => (
          <div key={label}>
            <dt>
              <Icon aria-hidden="true" size={17} />
              {t(label)}
            </dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      {editions ? (
        <div className="ask-coverage">
          <div>
            <strong>{t("Catalog coverage")}</strong>
            <b>{percent}</b>
          </div>
          <progress
            aria-label={t("Catalog coverage")}
            value={checked}
            max={editions}
          />
          <small>
            {t("Editions with reports · {checked} of {total}", {
              checked,
              total: editions,
            })}
          </small>
          {!!partialReports && (
            <small>
              {t("Partial reports")} · {partialReports}
            </small>
          )}
          {!!isbnConflicts && (
            <small>
              {t("ISBN conflicts")} · {isbnConflicts}
            </small>
          )}
        </div>
      ) : (
        <p>{t("Add your first book to start tracking this shelf.")}</p>
      )}
      {showMissing && missing > 0 && (
        <button type="button" onClick={showMissing}>
          {t("See missing volumes")}
          <ArrowRight size={16} />
        </button>
      )}
    </section>
  );
}
