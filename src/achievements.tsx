import { useState } from "react";
import {
  type LucideIcon,
  PawPrint,
  Cat,
  LibraryBig,
  BookOpen,
  BookMarked,
  Castle,
  Crown,
  Bookmark,
  BookOpenCheck,
  ListOrdered,
  Layers,
  Flame,
  Medal,
  Trophy,
  Check,
  Sparkles,
  Gem,
  Heart,
  Star,
  Ribbon,
  BookCopy,
  BookHeart,
  BookLock,
  Languages,
  Globe,
  Map as WorldMap,
  Compass,
  Earth,
  PanelsTopLeft,
  Stamp,
  BookType,
  Drama,
  ScanBarcode,
  Barcode,
  Image,
  Camera,
  FolderHeart,
  Folders,
  NotebookTabs,
} from "lucide-react";
import { normal, validCode, type Book, type Collection } from "./books";
import { ShelfKitten } from "./collection";
import "./achievements.css";

function award(
  name: string,
  icon: LucideIcon,
  progress: number,
  goal: number,
  unit: string,
) {
  return { name, icon, progress, goal, unit, unlocked: progress >= goal };
}
type Award = ReturnType<typeof award>;

export function achievements(books: Book[], groups: Collection[]) {
  const size = books.length;
  const count = (test: (b: Book) => boolean) => books.filter(test).length;
  const distinct = (values: (string | undefined)[]) =>
    new Set(values.map((v) => normal(v || "")).filter(Boolean)).size;
  const languages = distinct(books.map((b) => b.language));
  const kinds = distinct(books.map((b) => b.kind || "Manga"));
  const editions = distinct(books.map((b) => b.inferred || b.edition));
  const oneShots = count((b) => b.volume === "" && b.kind !== "Art book");
  const isbn = count((b) => validCode(b.isbn));
  const covers = count((b) => !!(b.artwork || b.cover));
  const titleLanguages = new Map<string, Set<string>>();
  let longest = 0,
    starts = 0,
    trilogies = 0,
    bestRun = 0,
    caughtUp = 0;
  for (const g of groups) {
    const { first, items, report, released, missing } = g;
    if (first.language) {
      const title = normal(first.title);
      const translations = titleLanguages.get(title) ?? new Set<string>();
      translations.add(first.language);
      titleLanguages.set(title, translations);
    }
    longest = Math.max(longest, items.length);
    // Each edition has its own numbering. A one-shot or omnibus range
    // doesn't prove ownership of numbered singles.
    const numbers = new Set(items.map((b) => b.volume));
    let run = 0;
    while (numbers.has(String(run + 1))) run++;
    if (run >= 1) starts++;
    if (run >= 3) trilogies++;
    bestRun = Math.max(bestRun, run);
    if (
      report &&
      !report.partial &&
      !g.gaps.length &&
      !missing.length &&
      released.length >= 2 &&
      released.every((v) => v.number <= run)
    )
      caughtUp++;
  }
  return [
    {
      name: "Growing library",
      awards: [
        award("First paw print", PawPrint, size, 1, "book"),
        award("Kitten pile", Cat, size, 10, "books"),
        award("Cozy library", BookOpen, size, 50, "books"),
        award("Century cat", Medal, size, 100, "books"),
        award("Shelf takeover", LibraryBig, size, 250, "books"),
        award("Grand librarian", Castle, size, 500, "books"),
        award("Thousand tales", Crown, size, 1000, "books"),
        award("Shelf explorer", Compass, groups.length, 10, "collections"),
      ],
    },
    {
      name: "Series & runs",
      awards: [
        award("Chapter one", Bookmark, starts, 5, "collections with Vol. 1"),
        award(
          "Triple feature",
          Layers,
          trilogies,
          3,
          "collections with Vols. 1–3",
        ),
        award("Long story", BookMarked, longest, 10, "books in one collection"),
        award("Epic saga", BookOpen, longest, 30, "books in one collection"),
        award(
          "In a row",
          ListOrdered,
          bestRun,
          5,
          "consecutive volumes from Vol. 1",
        ),
        award(
          "No skip club",
          Flame,
          bestRun,
          20,
          "consecutive volumes from Vol. 1",
        ),
        award("Caught up", BookOpenCheck, caughtUp, 1, "series up to date"),
        award("Final boss", Trophy, caughtUp, 5, "series up to date"),
      ],
    },
    {
      name: "Special editions",
      awards: [
        award("One-shot wonder", Star, oneShots, 2, "one-shots"),
        award("Short & sweet", Heart, oneShots, 5, "one-shots"),
        award("Pocket anthology", BookHeart, oneShots, 15, "one-shots"),
        award(
          "Paper trail",
          BookCopy,
          count((b) => b.binding === "Paperback"),
          25,
          "paperbacks",
        ),
        award(
          "Built to last",
          BookLock,
          count(
            (b) =>
              b.binding === "Hardcover" || b.binding === "Deluxe hardcover",
          ),
          10,
          "hardcovers, including deluxe",
        ),
        award(
          "Crown jewels",
          Gem,
          count((b) => b.binding === "Deluxe hardcover"),
          5,
          "deluxe hardcovers",
        ),
        award(
          "All bound up",
          Ribbon,
          distinct(books.map((b) => b.binding)),
          3,
          "saved binding styles",
        ),
        award(
          "Double decker",
          Layers,
          count(
            (b) =>
              /\bomnibus\b/i.test(b.title) ||
              /^\d+\s*[-–]\s*\d+$/.test(b.volume),
          ),
          3,
          "omnibus or range volumes",
        ),
      ],
    },
    {
      name: "World tour",
      awards: [
        award("World reader", Globe, languages, 2, "languages"),
        award("Polyglot paws", Languages, languages, 3, "languages"),
        award(
          "Parallel worlds",
          WorldMap,
          [...titleLanguages.values()].filter((s) => s.size >= 2).length,
          1,
          "title in two languages",
        ),
        award("Beyond manga", BookType, kinds, 2, "book types"),
        award("Format explorer", Drama, kinds, 4, "book types"),
        award(
          "Manhwa fan",
          PanelsTopLeft,
          count((b) => b.kind === "Manhwa"),
          10,
          "manhwa books",
        ),
        award(
          "Passport stamps",
          Stamp,
          editions,
          5,
          "edition or publisher labels",
        ),
        award(
          "Around the globe",
          Earth,
          editions,
          20,
          "edition or publisher labels",
        ),
      ],
    },
    {
      name: "Shelf care",
      awards: [
        award("Code collector", ScanBarcode, isbn, 5, "books with ISBNs"),
        award("Barcode wizard", Barcode, isbn, 50, "books with ISBNs"),
        award("Cover gallery", Image, covers, 25, "books with covers"),
        award("Art curator", Sparkles, covers, 100, "books with covers"),
        award(
          "Personal touch",
          Camera,
          count((b) => !!b.cover),
          1,
          "custom cover",
        ),
        award(
          "A place for everything",
          FolderHeart,
          count((b) => !!b.label),
          10,
          "books on custom shelves",
        ),
        award(
          "Shelf architect",
          Folders,
          distinct(books.map((b) => b.label)),
          3,
          "custom shelves in use",
        ),
        award(
          "Catalog keeper",
          NotebookTabs,
          count(
            (b) =>
              !!(b.edition && b.binding && b.language && validCode(b.isbn)),
          ),
          20,
          "books with ISBN, language, edition and binding",
        ),
      ],
    },
  ];
}

function AwardCard({ item }: { item: Award }) {
  const { name, icon: Icon, unlocked, goal, progress, unit } = item;
  return (
    <div className="award" data-complete={unlocked}>
      <span className="award-icon">
        <Icon />
        {unlocked && <Check aria-label="Unlocked" />}
      </span>
      <div>
        <strong>{name}</strong>
        <span className="award-detail">
          {Math.min(progress, goal)} / {goal} {unit}
        </span>
        {!unlocked && (
          <progress aria-label={name} max={goal} value={progress} />
        )}
      </div>
    </div>
  );
}

export function Achievements({
  categories,
}: {
  categories: ReturnType<typeof achievements>;
}) {
  const [filter, setFilter] = useState("All");
  const all = categories.flatMap((c) => c.awards);
  const unlocked = all.filter((a) => a.unlocked).length;
  const pending = all
    .filter((a) => !a.unlocked)
    .sort((a, b) => b.progress / b.goal - a.progress / a.goal);
  const sections =
    filter === "Next up"
      ? [{ name: "Closest to unlocking", awards: pending }]
      : categories;
  return (
    <section className="achievements">
      <div className="awards-head">
        <ShelfKitten />
        <div>
          <strong>
            {unlocked} of {all.length} unlocked
          </strong>
          <progress
            aria-label="Total achievements unlocked"
            max={all.length}
            value={unlocked}
          />
        </div>
      </div>
      <div
        className="award-filters"
        role="group"
        aria-label="Show achievements"
      >
        {["All", "Next up", "Unlocked"].map((label) => (
          <button
            key={label}
            aria-pressed={filter === label}
            onClick={() => setFilter(label)}
          >
            {label}
          </button>
        ))}
      </div>
      {sections.map(({ name, awards }) => {
        const visible =
          filter === "Unlocked" ? awards.filter((a) => a.unlocked) : awards;
        if (!visible.length) return null;
        return (
          <section className="award-group" key={name}>
            <h3>
              {name}
              <span>
                {filter === "Next up"
                  ? visible.length
                  : awards.filter((a) => a.unlocked).length +
                    " / " +
                    awards.length}
              </span>
            </h3>
            <div className="award-grid">
              {visible.map((a) => (
                <AwardCard key={a.name} item={a} />
              ))}
            </div>
          </section>
        );
      })}
      {filter === "Unlocked" && !unlocked && (
        <p>Add your first book to earn First paw print.</p>
      )}
      {filter === "Next up" && !pending.length && (
        <p>You’ve unlocked every badge!</p>
      )}
      <p>
        Badges reflect your current shelf. Up-to-date series need a full release
        check, at least two released volumes and no gaps.
      </p>
    </section>
  );
}
