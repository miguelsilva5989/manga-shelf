import { ArrowUpRight, ShoppingBag } from "lucide-react";
import {
  languages,
  releaseVolume,
  validCode,
  type Book,
  type Release,
} from "./books";

export function StoreLinks({
  entry,
  region,
  language,
}: {
  entry: Book | Release;
  region: string;
  language?: string;
}) {
  const book = "title" in entry;
  const exact = validCode(entry.isbn);
  if (!book && (!language || !exact)) return null;
  const lang = book ? languages[entry.language || ""] : language;
  const volume = book ? entry.volume : releaseVolume(entry);
  const title = book ? entry.title : "";
  const query = exact
    ? entry.isbn
    : book
      ? [title, volume && "Vol. " + volume, lang, entry.edition, entry.binding]
          .filter(Boolean)
          .join(" ")
      : "";
  if (!query) return null;
  const shops = [
    {
      name: "Amazon." + region,
      url:
        "https://www.amazon." +
        region +
        "/s?" +
        new URLSearchParams({ k: query }),
    },
    {
      name: "Libristo",
      url:
        "https://www.google.com/search?" +
        new URLSearchParams({ q: "site:libristo.es " + query }),
    },
  ];
  const description = [
    title,
    volume && "volume " + volume,
    lang && "in " + lang,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <>
      {shops.map(({ name, url }) => {
        const hint =
          name === "Libristo" ? " · Google search on Libristo.es" : "";
        return (
          <a
            key={name}
            className="order-link"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={
              "Find " +
              description +
              " on " +
              name +
              (exact ? " by ISBN " + query : "") +
              hint
            }
            title={
              (exact
                ? [lang, "ISBN " + query].filter(Boolean).join(" · ")
                : query) + hint
            }
          >
            {!book && <ShoppingBag />}
            {name}
            <ArrowUpRight />
          </a>
        );
      })}
    </>
  );
}
