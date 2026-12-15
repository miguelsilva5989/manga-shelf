export const languages: Record<string, string> = {
  en: "English",
  es: "Spanish",
  ja: "Japanese",
  fr: "French",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  ca: "Catalan",
  ko: "Korean",
  zh: "Chinese",
  nl: "Dutch",
  pl: "Polish",
  ru: "Russian",
};
export const kinds = [
  "Manga",
  "Manhwa",
  "Manhua",
  "Light novel",
  "Novel",
  "Book",
  "Art book",
  "Comic",
  "Other",
];
export type Release = {
  volume?: string;
  usd?: number;
  number: number;
  date: string;
  published?: boolean;
  isbn: string;
  url: string;
  cover?: string;
};
export type Report = {
  alias?: { title: string; edition: string };
  source: string;
  url: string;
  checked: string;
  partial: boolean;
  releases: Release[];
};
export type Book = {
  thumbnail?: string;
  binding?: string;
  evidence?: string;
  language?: string;
  kind?: string;
  label?: string;
  rating?: string;
  genre?: string;
  report?: Report;
  cover?: number;
  artwork?: boolean;
  fallbackArt?: boolean;
  lookupIssue?: string;
  retryAt?: number;
  standalone?: boolean;
  inferred?: string;
  id?: number;
  title: string;
  volume: string;
  edition: string;
  isbn: string;
  uncertain?: boolean;
};
export type Draft = Book & {
  selected: boolean;
  matched?: boolean;
  catalogISBN?: string;
};
export const standaloneLabel = (b: Book) =>
  ["Novel", "Light novel", "Book", "Art book"].includes(b.kind || "")
    ? "Standalone"
    : "One-shot";
export const blank = (): Book => ({
  title: "",
  volume: "",
  edition: "",
  isbn: "",
});
export const normal = (s: string) =>
  s.trim().replace(/\s+/g, " ").toLowerCase();
export const vol = (s: string) =>
  normal(s)
    .replace(/^0+(?=\d+$)/, "")
    .replace(/^(\d+)\s*[-–—]\s*(\d+)$/, "$1-$2");
export const releaseVolume = (v: Release) => v.volume || String(v.number);
export const series = (b: Book) =>
  JSON.stringify([
    normal(b.title),
    normal(b.inferred || b.edition),
    b.language || "",
    b.kind || "Manga",
  ]);
export function matches(a: Book, b: Book) {
  return (
    !!(a.isbn && a.isbn === b.isbn) ||
    (vol(a.volume) === vol(b.volume) && series(a) === series(b))
  );
}
export function possible(a: Book, b: Book) {
  return (
    vol(a.volume) === vol(b.volume) &&
    normal(a.title) === normal(b.title) &&
    !matches(a, b)
  );
}
export function group(books: Book[]) {
  const all = new Map<string, Book[]>();
  books.forEach((b) => {
    const key = series(b);
    if (!all.has(key)) all.set(key, []);
    all.get(key)!.push(b);
  });
  return Array.from(all.values()).map((items) => {
    items.sort((a, b) =>
      a.volume.localeCompare(b.volume, undefined, { numeric: true }),
    );
    const numbers = new Set(
      items
        .map((i) => Number(i.volume))
        .filter((n) => Number.isInteger(n) && n > 0 && n <= 2500),
    );
    const gaps: number[] = [];
    for (let n = 1; n < Math.max(0, ...numbers); n++)
      if (!numbers.has(n)) gaps.push(n);
    const ownedVolumes = new Set(
      items.map((b) => vol(b.volume)).filter(Boolean),
    );
    const saved = items.find((b) => b.report)?.report;
    // A changed ISBN can identify a different print run. Require a fresh check.
    const report =
      ownedVolumes.size > 0 &&
      saved &&
      !items.some(
        (b) =>
          b.isbn &&
          saved.releases.some(
            (v) =>
              releaseVolume(v) === vol(b.volume) && v.isbn && v.isbn !== b.isbn,
          ),
      )
        ? saved
        : undefined;
    const released =
      report?.releases.filter(
        (v) => v.published || (v.date && v.date <= report.checked),
      ) ?? [];
    const upcoming =
      report?.releases.filter(
        (v) =>
          !v.published &&
          v.date > report.checked &&
          !ownedVolumes.has(releaseVolume(v)),
      ) ?? [];
    const missing = released.filter((v) => !ownedVolumes.has(releaseVolume(v)));
    // A partial catalog can skip earlier books even when only vol. 1 is
    // owned. Never use these hints for purchases or "Add all previous".
    const known = new Set(report?.releases.map((v) => v.number));
    const possibleGaps = gaps.filter((n) => !known.has(n));
    if (report?.partial && !report.releases.some((v) => v.volume)) {
      const latest = Math.max(0, ...released.map((v) => v.number).filter((n) => n <= 2500));
      for (let n = Math.max(0, ...numbers) + 1; n < latest; n++) {
        if (!known.has(n)) possibleGaps.push(n);
      }
    }
    return {
      items,
      gaps,
      possibleGaps,
      missing,
      released,
      upcoming,
      report,
      first: items[0],
    };
  });
}
export function validProductCode(code: string) {
  return (
    /^\d{12,13}$/.test(code) &&
    /[1-9]/.test(code) &&
    [...code].reduce((sum, d, i) => sum + Number(d) * ((code.length - i) % 2 ? 1 : 3), 0) % 10 === 0
  );
}

export function validCode(code: string) {
  return /^97[89]/.test(code) && code.length === 13 && validProductCode(code);
}

export type Collection = ReturnType<typeof group>[number];
export function ranges(numbers: number[]) {
  const parts: string[] = [];
  for (let i = 0; i < numbers.length; i++) {
    const start = numbers[i];
    while (numbers[i + 1] === numbers[i] + 1) i++;
    parts.push(start === numbers[i] ? String(start) : start + "–" + numbers[i]);
  }
  return parts.join(", ");
}

// Match against this library during review, before duplicate detection. Leave
// ambiguous labels and translated editions for the owner to resolve.
export const catalogName = (s: string) =>
  normal(s)
    .replaceAll("×", "x")
    .replace(/[^\p{L}\p{N}]/gu, "");
const vizNames = new Set([
  "viz",
  "vizmedia",
  "vizmediallc",
  "shonensunday",
  "shonenjump",
  "vizsignature",
  "shojobeat",
]);
export function matchScan(scan: Book, library: Collection[]): Book {
  const title = catalogName(scan.title);
  if (!scan.isbn && (!title || !scan.language)) return scan;
  const matches = library.filter(({ first, report }) => {
    if (
      (scan.kind || "Manga") !== (first.kind || "Manga") ||
      (scan.language && scan.language !== first.language)
    )
      return false;
    const entry = report?.releases.find(
      (v) => releaseVolume(v) === vol(scan.volume),
    );
    if (scan.isbn && entry?.isbn) return scan.isbn === entry.isbn;
    if (!scan.language) return false;
    const publisher = catalogName(scan.edition);
    const existing = catalogName(first.inferred || first.edition);
    const imprint =
      vizNames.has(publisher) &&
      vizNames.has(existing) &&
      (publisher.startsWith("viz") || existing.startsWith("viz"));
    if (publisher !== existing && !imprint) return false;
    if (title === catalogName(first.title)) return true;
    return (
      !!entry &&
      !!publisher &&
      first.title.includes(":") &&
      title === catalogName(first.title.split(":")[0]) &&
      title.length >= 5
    );
  });
  if (matches.length !== 1) return scan;
  const { first } = matches[0];
  return {
    ...scan,
    binding: scan.binding || first.binding,
    title: first.title,
    edition: first.inferred || first.edition,
    language: first.language,
  };
}

// A previously verified release can identify a book even when the ISBN
// catalog has no title or lists a different subtitle.
export function ownedRelease(code: string, library: Collection[]) {
  const candidates = library.flatMap((g) => {
    const numbers = new Set(
      g.report?.releases.filter((r) => r.isbn === code).map(releaseVolume),
    );
    return g.items.filter((b) => !b.isbn && numbers.has(vol(b.volume)));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function isbnTargets(draft: Draft, library: Collection[]) {
  if (
    !validCode(draft.isbn) ||
    !draft.title.trim() ||
    (!draft.volume.trim() && !draft.standalone) ||
    library.some((g) => g.items.some((b) => b.isbn === draft.isbn))
  )
    return [];
  const candidates = library.flatMap((g) => {
    const saved = g.items.find(
      (b) =>
        !b.isbn &&
        vol(b.volume) === vol(draft.volume) &&
        (b.kind || "Manga") === (draft.kind || "Manga") &&
        (normal(b.title) === normal(draft.title) ||
          (catalogName(b.title) !== "" &&
            catalogName(b.title) === catalogName(draft.title))),
    );
    if (!saved) return [];
    const expected = g.report?.releases.find(
      (v) => releaseVolume(v) === vol(saved.volume),
    )?.isbn;
    const conflict = !!expected && expected !== draft.isbn;
    const bindingDiff =
      !!draft.binding && !!saved.binding && draft.binding !== saved.binding;
    return [
      {
        saved,
        conflict,
        exact: matches(saved, draft) && !conflict && !bindingDiff,
      },
    ];
  });
  const exact = candidates.filter((c) => c.exact);
  return exact.length === 1 ? exact : candidates;
}
