import { WishButton, type Wishes } from "./wishlist";
import { useEffect, useState } from "react";
import { LibraryBig, Globe } from "lucide-react";
import {
  api,
  normal,
  catalogName,
  languages,
  type Book,
  type Collection,
} from "./books";

type Suggestion = Book & { subtitle?: string };

export function TitleSuggestions({
  book,
  groups,
  choose,
  wishes,
}: {
  wishes: Wishes;
  book: Book;
  groups: Collection[];
  choose: (patch: Partial<Book>) => void;
}) {
  const query = normal(book.title);
  const lang = book.language || "en";
  const [remote, setRemote] = useState<Suggestion[]>([]);
  const [status, setStatus] = useState("");
  const local = groups
    .map((g) => g.first)
    .filter(
      (b) =>
        (normal(b.title).includes(query) ||
          (!!catalogName(query) &&
            catalogName(b.title).includes(catalogName(query)))) &&
        (!book.language || book.language === b.language),
    )
    .slice(0, 4);
  useEffect(() => {
    setRemote([]);
    if (query.replace(/[^\p{L}\p{N}]/gu, "").length < 3) {
      setStatus("");
      return;
    }
    setStatus("Searching the catalog…");
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const list = await api<Suggestion[]>(
          "suggest?" + new URLSearchParams({ title: query, lang }),
          {
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(6000),
            ]),
          },
        );
        if (!controller.signal.aborted) {
          setRemote(list);
          setStatus(
            list.length
              ? ""
              : "No online matches. Keep typing or fill in the details.",
          );
        }
      } catch {
        if (!controller.signal.aborted)
          setStatus(
            "Online search unavailable. You can still enter the details.",
          );
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, lang]);
  if (!query || (!local.length && !status && !remote.length)) return null;
  const display = (b: Suggestion, own: boolean) => (
    <div
      className="suggest-row"
      key={
        b.id || JSON.stringify([b.title, b.kind, b.edition, b.language, b.isbn])
      }
    >
      <button
        type="button"
        className="choose-suggestion"
        onClick={() => {
          const standalone = own
            ? !b.volume
            : (b.standalone ?? /^(look back|goodbye?,? eri)$/i.test(b.title));
          choose({
            title: b.title,
            edition: b.inferred || b.edition,
            language: b.language,
            kind: b.kind,
            binding: b.binding || book.binding,
            standalone,
            volume: standalone ? "" : !own && b.volume ? b.volume : book.volume,
            ...(!own && b.isbn ? { isbn: b.isbn } : {}),
          });
        }}
      >
        {own ? <LibraryBig /> : <Globe />}
        <span>
          <strong>
            {b.title}
            {!own && b.volume && " · Vol. " + b.volume}
          </strong>
          {b.subtitle && <small>{b.subtitle}</small>}
          <small>
            {[
              own ? "On your shelf" : "Catalog",
              b.kind,
              languages[b.language || ""],
              b.inferred || b.edition,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </span>
      </button>
      {!own && (
        <WishButton
          compact
          book={
            b.volume || b.standalone || !book.volume
              ? b
              : { ...b, volume: book.volume }
          }
          wishes={wishes}
        />
      )}
    </div>
  );
  return (
    <div className="suggestions" aria-label="Series suggestions">
      {local.map((b) => display(b, true))}
      {remote
        .filter(
          (b) =>
            !!b.volume ||
            !local.some(
              (x) =>
                normal(x.title) === normal(b.title) &&
                x.language === b.language &&
                x.kind === b.kind,
            ),
        )
        .map((b) => display(b, false))}
      {status && <small role="status">{status}</small>}
    </div>
  );
}
