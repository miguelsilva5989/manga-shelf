import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { api, type Book, type Release } from "./books";
import { t, useLocale } from "./i18n";
import { profile } from "./discover";
import { introduction } from "./summaries";
import "./description.css";

type Summary = { text: string; source: string; url: string };
const cache = new Map<string, Summary>();
function useSummary(book: Book) {
  const locale = useLocale();
  return introduction(book, locale) || profile(book).introduction;
}
function useDescription(book: Book, release?: Release) {
  const key = JSON.stringify([
    book.id,
    book.title,
    book.edition,
    book.language,
    book.volume,
    book.isbn,
    release?.isbn,
    release?.url,
  ]);
  const [result, setResult] = useState<Summary | null | undefined>(
    cache.get(key),
  );
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const saved = cache.get(key);
    setResult(saved);
    if (saved || !book.id) return;
    const controller = new AbortController();
    api<Summary>("books/" + book.id + "/description", {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.text) cache.set(key, data);
        setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult(null);
      });
    return () => controller.abort();
  }, [book.id, key, attempt]);
  return { result, retry: () => retry(attempt + 1) };
}

function excerpt(text: string, limit: number) {
  return text.length <= limit
    ? text
    : text.slice(0, limit).replace(/\s+\S*$/, "") + "…";
}
function FirstVolumeSummary({
  book,
  release,
}: {
  book: Book;
  release?: Release;
}) {
  const { result } = useDescription(book, release);
  if (!result?.text) return null;
  return (
    <p className="series-summary">
      {book.volume && (
        <b>
          {t("Volume")} {book.volume} ·{" "}
        </b>
      )}
      {excerpt(result.text, 260)}
    </p>
  );
}
export function SeriesSummary({
  book,
  release,
}: {
  book: Book;
  release?: Release;
}) {
  const text = useSummary(book);
  const [wide, setWide] = useState(
    () => matchMedia("(min-width:950px)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(min-width:950px)");
    const resize = () => setWide(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  if (!wide) return null;
  if (text) return <p className="series-summary">{text}</p>;
  // Never spoil a later volume when there is no series blurb.
  if (!book.volume || book.volume === "1" || book.volume === "1-2")
    return <FirstVolumeSummary book={book} release={release} />;
  return null;
}
export function Description({
  book,
  release,
}: {
  book: Book;
  release?: Release;
}) {
  const series = useSummary(book);
  const [expanded, expand] = useState(false);
  const { result, retry } = useDescription(book, release);
  const text = result?.text || series;
  const heading = !book.volume
    ? "About this book"
    : result?.text
      ? "About this volume"
      : series
        ? "About the series"
        : "Description";
  return (
    <section className="synopsis" aria-label={t("Description")}>
      <strong>{t(heading)}</strong>
      {result?.source && (
        <a target="_blank" rel="noreferrer" href={result.url}>
          {result.source}
          <ArrowUpRight size={13} />
        </a>
      )}
      {text ? (
        <p>{expanded ? text : excerpt(text, 240)}</p>
      ) : (
        <p role="status">
          {t(
            result === undefined
              ? "Looking up the description…"
              : result === null
                ? "Description unavailable."
                : "No description available for this edition.",
          )}
        </p>
      )}
      {text && text.length > 240 && (
        <button
          type="button"
          className="link"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {t(expanded ? "Show less" : "Read more")}
        </button>
      )}
      {!result?.text && result !== undefined && !series && (
        <button type="button" className="link" onClick={retry}>
          {t("Try again")}
        </button>
      )}
    </section>
  );
}
