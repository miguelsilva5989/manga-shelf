import { t } from "./i18n";
import { LibraryHelp, hint } from "./help";
import { useLoanCount } from "./tracking";
import { StoreLinks } from "./store-links";
import { WishButton, type Wishes } from "./wishlist";
import { useState } from "react";
import {
  HandHeart,
  Heart,
  ScanLine,
  BookOpenCheck,
  ArrowUpRight,
  Sparkles,
  ShieldAlert,
  BookOpen,
  Plus,
  Tags,
} from "lucide-react";
import { Modal } from "./modal";
import { type Book, type Collection, normal } from "./books";
import { readingList } from "./reading-list";

const key = (title: string) =>
  normal(title)
    .normalize("NFD")
    .replaceAll("×", "x")
    .replace(/[^\p{L}\p{N}]/gu, "");
const shelfKey = (title: string) =>
  key(
    title
      .replace(/\s+(?:deluxe|omnibus|perfect)(?: edition)?$/i, "")
      .split(":")[0],
  );
const index = new Map(readingList.map((item) => [key(item[0]), item]));
for (const item of readingList) {
  const id = shelfKey(item[0]);
  if (!index.has(id)) index.set(id, item);
}
export const ageGroups = [
  "All ages",
  "Teen",
  "Older teen",
  "Mature",
  "Unrated",
];
export const ratings = [
  "All ages",
  "Teen",
  "13+",
  "Teen Plus",
  "Older Teen",
  "16+",
  "Mature",
  "18+",
  "Unrated",
];
export const genres = [
  ...new Set(readingList.flatMap(([, tags]) => tags.split("|"))),
].sort();
const bracket = (name: string) => {
  if (["Mature", "18+"].includes(name)) return "Mature";
  if (["Teen Plus", "Older Teen", "16+", "17+"].includes(name))
    return "Older teen";
  if (["13+", "Teen"].includes(name)) return "Teen";
  return name;
};
export function profile(b: Book) {
  const entry = index.get(key(b.title));
  const type =
    entry?.[0] === "Lord of Mysteries"
      ? "Novel"
      : entry?.[0] === "Solo Leveling"
        ? "Manhwa"
        : "Manga";
  const known = entry && (b.kind || "Manga") === type ? entry : undefined;
  const tags = b.genre
    ? [b.genre]
    : b.kind === "Art book"
      ? ["Art"]
      : (known?.[1].split("|") ?? []);
  const source = !b.rating && b.language === "en" ? known?.[3] : undefined;
  const rating = b.rating || (source && known?.[2]) || "Unrated";
  const age = bracket(rating);
  return {
    introduction: known?.[5],
    tags,
    genre: tags[0] || "Uncategorized",
    source,
    rating,
    age,
    mature: age === "Mature",
  };
}
export function fitsAge(age: string, filter: string) {
  if (!filter) return true;
  if (filter === "nonadult") return age !== "Mature" && age !== "Unrated";
  return age === filter;
}

export function DiscoverFilters({
  groups,
  age,
  genre,
  setAge,
  setGenre,
  suggest,
  openTracking,
  openLoans,
  bookCount,
  openInventory,
  openWishlist,
  wishCount,
}: {
  openLoans: () => void;
  bookCount: number;
  openTracking: () => void;
  openInventory: () => void;
  openWishlist: () => void;
  wishCount: number;
  groups: Collection[];
  age: string;
  genre: string;
  setAge: (a: string) => void;
  setGenre: (g: string) => void;
  suggest: () => void;
}) {
  const count = useLoanCount(bookCount);
  const options = [
    ...new Set(
      groups
        .flatMap(({ first }) => {
          const p = profile(first);
          return p.tags.length ? p.tags : ["Uncategorized"];
        })
        .concat(genre)
        .filter(Boolean),
    ),
  ].sort();
  return (
    <div className="discover-tools">
      <label>
        <ShieldAlert />
        <select
          aria-label={t("Age filter")}
          value={age}
          onChange={(e) => setAge(e.target.value)}
        >
          <option value="">{t("All ratings")}</option>
          <option value="nonadult">{t("Hide mature & unrated")}</option>
          {ageGroups.map((a) => (
            <option key={a} value={a}>
              {t(a === "Mature" ? "Mature / 18+" : a)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <Tags />
        <select
          aria-label={t("Genre filter")}
          value={genre}
          onChange={(e) => setGenre(e.target.value)}
        >
          <option value="">{t("All genres")}</option>
          {options.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      <button {...hint("Reading & loans")} onClick={openTracking}>
        <BookOpenCheck /> {t("Reading & loans")}
      </button>
      <button {...hint("On loan")} onClick={openLoans}>
        <HandHeart /> {t("On loan")}{" "}
        {count !== undefined && <b className="lend-count">{count}</b>}
      </button>
      <button {...hint("Shelf audit")} onClick={openInventory}>
        <ScanLine /> {t("Shelf audit")}
      </button>
      <button
        {...hint("Wishlist")}
        onClick={openWishlist}
        aria-label={t("Wishlist") + " · " + wishCount}
      >
        <Heart />
        <span>{t("Wishlist")}</span> {wishCount || ""}
      </button>
      <button {...hint("Suggest manga")} onClick={suggest}>
        <Sparkles />
        {t("Suggest manga")}
      </button>
      <LibraryHelp />
    </div>
  );
}

export function Guidance({ book }: { book: Book }) {
  const p = profile(book);
  return (
    <div className="guide-line">
      {p.mature && <ShieldAlert />}
      <strong className={p.mature ? "adult-text" : ""}>
        {p.mature ? "Mature content · " : ""}
        {t(
          p.rating === "Unrated"
            ? "Unrated"
            : p.rating === "Mature"
              ? "Parental advisory"
              : p.rating,
        )}
      </strong>
      {p.source ? (
        <a href={p.source} target="_blank" rel="noreferrer">
          {t("English rating source")}
          <ArrowUpRight />
        </a>
      ) : (
        book.rating && <span>{t("Custom rating")}</span>
      )}
      {p.tags.map((tag) => (
        <span key={tag}>{tag}</span>
      ))}
    </div>
  );
}

const picks = readingList.flatMap(
  ([title, genres, rating, url, isbn, description, cover]) =>
    isbn && rating && url && description
      ? [
          {
            title,
            tags: genres.split("|"),
            rating,
            url,
            isbn,
            description,
            cover,
          },
        ]
      : [],
);
type Pick = (typeof picks)[number];
function pickBook(b: Pick): Book {
  return {
    title: b.title,
    kind: "Manga",
    volume: "1",
    edition: b.url.includes("viz.com/")
      ? "VIZ"
      : b.url.includes("sevenseasentertainment.com")
        ? "Ghost Ship"
        : "Yen Press",
    isbn: b.isbn,
    language: "en",
  };
}
function PickCover({ book }: { book: Pick }) {
  const [attempt, retry] = useState(0);
  const digits = book.isbn.slice(3, 12);
  const check =
    (11 -
      ([...digits].reduce((sum, n, i) => sum + Number(n) * (10 - i), 0) % 11)) %
    11;
  const cover =
    book.cover ??
    "https://dw9to29mmj727.cloudfront.net/products/" +
      digits +
      (check === 10 ? "X" : check) +
      ".jpg";
  return (
    <div className="pick-cover">
      {attempt > 1 ? (
        <BookOpen />
      ) : (
        <img
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          src={
            attempt === 0
              ? cover
              : "https://covers.openlibrary.org/b/isbn/" +
                book.isbn +
                "-M.jpg?default=false"
          }
          onError={() => retry((n) => n + 1)}
        />
      )}
    </div>
  );
}
export function Discover({
  region,
  groups,
  seed,
  wishes,
  age,
  close,
  add,
}: {
  groups: Collection[];
  region: string;
  seed?: Book;
  wishes: Wishes;
  age: string;
  close: () => void;
  add: (b: Book) => void;
}) {
  const [page, setPage] = useState(0);
  const focus = seed && profile(seed);
  const [audience, setAudience] = useState(
    age || (focus?.mature ? "Mature" : ""),
  );
  const adultThemes = ["Sex comedy", "Adult romance"];
  const sameTone =
    focus?.mature &&
    (!audience || audience === "Mature") &&
    focus.tags.some((tag) => adultThemes.includes(tag));
  const owned = new Set(groups.map((g) => shelfKey(g.first.title)));
  const interests = new Map<string, number>();
  const unique = new Set<string>();
  for (const book of seed ? [seed] : groups.map((g) => g.first)) {
    const id = key(book.title);
    if (unique.has(id)) continue;
    unique.add(id);
    profile(book).tags.forEach((g, i) =>
      interests.set(normal(g), (interests.get(normal(g)) || 0) + (i ? 1 : 2)),
    );
  }
  const matches = picks
    .filter(
      (b) =>
        !owned.has(shelfKey(b.title)) &&
        fitsAge(bracket(b.rating), audience) &&
        (!sameTone || b.tags.some((tag) => adultThemes.includes(tag))),
    )
    .map((b) => {
      const shared = b.tags.filter((g) => interests.has(normal(g)));
      const sharedTheme = shared.find((g) => adultThemes.includes(g));
      const score = b.tags.reduce(
        (sum, g, i) => sum + (interests.get(normal(g)) || 0) * (i ? 1 : 1.5),
        0,
      );
      // Shared tone and primary genre are more useful than isolated broad tags.
      const bonus = focus
        ? (focus.genre === b.tags[0] ? 3 : 0) +
          (shared.includes("Sex comedy") ? 18 : sharedTheme ? 8 : 0) +
          (shared.includes("Romantic comedy") ? 4 : 0)
        : 0;
      return { ...b, shared, score: score + bonus };
    })
    .sort((a, b) => b.score - a.score);
  const relevant = matches.filter((b) => b.score > 0);
  const results = relevant.length || focus?.tags.length ? relevant : matches;
  const offset = page * 4 < results.length ? page * 4 : 0;
  return (
    <Modal
      title={seed ? "More like this" : "What to read next"}
      close={close}
      wide
    >
      <div className="picks">
        <div className="pick-heading">
          <strong>{seed?.title || "From your whole shelf"}</strong>
          <select
            aria-label="Recommendation age filter"
            value={audience}
            onChange={(e) => {
              setPage(0);
              setAudience(e.target.value);
            }}
          >
            <option value="">{t("All ratings")}</option>
            <option value="nonadult">{t("Hide mature & unrated")}</option>
            {ageGroups.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </div>
        <p>
          {!results.length
            ? "No new matches for these themes and rating. Try a different rating."
            : relevant.length
              ? sameTone
                ? "Matched on adult romance and sexual humor. English editions you don’t own."
                : "Based on shared genres. English print editions you don’t own."
              : "No genre matches yet. Here are other picks from the reading list. Set a genre under Organize to improve matches."}
        </p>
        {wishes.error && <p role="alert">{wishes.error}</p>}
        {results.slice(offset, offset + 4).map((b) => (
          <article key={b.isbn}>
            <PickCover book={b} />
            <div>
              <h3>{b.title}</h3>
              <div className="pick-reason">
                <b
                  className={bracket(b.rating) === "Mature" ? "adult-text" : ""}
                >
                  {b.rating}
                </b>{" "}
                · {(b.shared.length ? b.shared : b.tags).join(" · ")}
              </div>
              <p>{b.description}</p>
              <div className="pick-actions">
                <div className="book-links">
                  <a href={b.url} rel="noreferrer" target="_blank">
                    {t("Publisher")} <ArrowUpRight />
                  </a>
                  <StoreLinks book={pickBook(b)} region={region} />
                </div>
                <WishButton wishes={wishes} book={pickBook(b)} compact />
                <button onClick={() => add(pickBook(b))}>
                  <Plus />
                  Review vol. 1
                </button>
              </div>
            </div>
          </article>
        ))}
        {results.length > 4 && (
          <button
            onClick={() => setPage(offset + 4 >= results.length ? 0 : page + 1)}
          >
            <Sparkles />
            {offset + 4 >= results.length ? "First picks" : "More picks"}
          </button>
        )}
      </div>
    </Modal>
  );
}
