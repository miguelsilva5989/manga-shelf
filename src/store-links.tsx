import { ArrowUpRight, ShoppingBag } from "lucide-react";
import {
  languages,
  releaseVolume,
  validCode,
  type Book,
  type Release,
} from "./books";

export function StoreLinks({
  book,
  release,
  region,
}: {
  book: Book;
  release?: Release;
  region: string;
}) {
  const language = languages[book.language || ""];
  if (!book.title.trim() || (release && !language)) return null;
  const volume = release ? releaseVolume(release) : book.volume;
  // A missing volume must never inherit the ISBN of an owned volume.
  const isbn = release ? release.isbn : book.isbn;
  const exact = validCode(isbn);
  const amazon = exact
    ? isbn
    : [
        book.title,
        volume && "Vol. " + volume,
        language,
        book.inferred || book.edition,
        book.binding,
      ]
        .filter(Boolean)
        .join(" ");
  // Keep the search broad across Libristo storefronts. Include the language
  // for translations other than the default English edition.
  const libristo = [
    "Libristo",
    book.title,
    volume && "vol " + volume,
    book.language !== "en" && language,
  ]
    .filter(Boolean)
    .join(" ");
  const shops = [
    {
      name: "Amazon." + region,
      url:
        "https://www.amazon." +
        region +
        "/s?" +
        new URLSearchParams({ k: amazon }),
      hint: exact
        ? [language, "ISBN " + isbn].filter(Boolean).join(" · ")
        : amazon,
      suffix: exact ? " by ISBN " + isbn : "",
    },
    {
      name: "Libristo",
      url:
        "https://www.google.com/search?" + new URLSearchParams({ q: libristo }),
      hint: "Search Google for “" + libristo + "”",
      suffix: " via Google",
    },
  ];
  const description = [
    book.title,
    volume && "volume " + volume,
    language && "in " + language,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      {shops.map(({ name, url, hint, suffix }) => (
        <a
          key={name}
          className="order-link"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={"Find " + description + " on " + name + suffix}
          title={hint}
        >
          {release && <ShoppingBag />}
          {name}
          <ArrowUpRight />
        </a>
      ))}
    </>
  );
}
