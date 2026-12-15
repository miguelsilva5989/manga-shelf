import { useState } from "react";
import {
  Castle,
  Cat,
  Disc3,
  Gem,
  Landmark,
  PackageOpen,
  ToyBrick,
  Trophy,
} from "lucide-react";
import { api, catalogName, validProductCode, type Book } from "./books";
import { t } from "./i18n";
export const kinds = {
  Figure: ToyBrick,
  Statue: Landmark,
  "Collector's edition": PackageOpen,
  SteelBook: Disc3,
  Replica: Trophy,
  Plush: Cat,
  Diorama: Castle,
  Other: Gem,
};
export const statuses = ["Owned", "Wishlist", "Preordered"] as const;
export type Estimate = {
  amount: string;
  currency: string;
  source?: string;
  date?: string;
};
export type Piece = {
  catalogArt?: string;
  heightCm: string;
  estimate?: Estimate;
  name: string;
  kind: keyof typeof kinds;
  status: (typeof statuses)[number];
  franchise: string;
  edition: string;
  character: string;
  model: string;
  manufacturer: string;
  barcode: string;
  box: boolean;
  scale: string;
  condition: string;
  location: string;
  price: string;
  currency: string;
  notes: string;
};
export type Item = {
  id: number;
  revision: number;
  hasPhoto: boolean;
  details: Piece;
};
export type Props = {
  books: Book[];
  currency: string;
  aiHeaders: Record<string, string>;
  provider: string;
  openSeries: (title: string) => void;
};
export type Suggestion = Partial<Piece> & {
  name: string;
  art?: string;
  alternateArt?: string[];
  source?: string;
};
const exploration: Suggestion = {
  name: "2B (YoRHa No. 2 Type B) – Exploration",
  kind: "Figure",
  franchise: "NieR:Automata Ver1.1a",
  character: "2B and Pod 042",
  manufacturer: "PROOF",
  edition: "Exploration",
  scale: "1:7",
  heightCm: "31",
  barcode: "4582666820582",
  source: "https://www.proof-toy.com/2024/07/04/4582666820582/",
};
export const starters: Suggestion[] = [
  {
    name: "Monolith Music Box Statuette",
    kind: "Statue",
    franchise: "Clair Obscur: Expedition 33",
    edition: "Collector's Edition",
    heightCm: "20.3",
    box: true,
  },
  {
    name: "Stalker Figurine",
    kind: "Statue",
    franchise: "S.T.A.L.K.E.R. 2: Heart of Chornobyl",
    edition: "Collector's Edition",
    box: true,
  },
  {
    name: "Frieren",
    kind: "Figure",
    franchise: "Frieren: Beyond Journey’s End",
    character: "Frieren",
    manufacturer: "Good Smile Company",
    model: "Nendoroid #2367",
    heightCm: "10",
    barcode: "4580590178878",
  },
  {
    name: "Marin Kitagawa: Swimsuit Ver.",
    kind: "Figure",
    franchise: "My Dress-Up Darling",
    character: "Marin Kitagawa",
    manufacturer: "Good Smile Company",
    edition: "Swimsuit Ver.",
    scale: "1:7",
    heightCm: "24",
  },
  exploration,
  {
    name: "Square Enix Masterline NieR:Automata 1/4 Scale - 2B (YoRHa No. 2 Type B)",
    kind: "Statue",
    franchise: "NieR:Automata",
    character: "2B",
    manufacturer: "Prime 1 Studio / Square Enix",
    model: "SEM-02",
    scale: "1:4",
    heightCm: "52.2",
  },
];
export const empty = (currency: string): Piece => ({
  name: "",
  kind: "Figure",
  status: "Owned",
  franchise: "",
  edition: "",
  character: "",
  model: "",
  manufacturer: "",
  barcode: "",
  box: false,
  scale: "",
  condition: "",
  location: "",
  price: "",
  heightCm: "",
  currency,
  notes: "",
});
export const artURL = (key: string) =>
  "/api/collectibles/art?src=" + encodeURIComponent(key);
// Keep conflicting metadata visible until the owner reviews the alternative.
export function editionSuggestion(p: Partial<Piece>) {
  if (
    p.scale?.replace(/\s/g, "").replace("/", ":") === "1:7" &&
    (catalogName(p.model || "") === "sem02" ||
      /masterline.*2b/i.test(p.name || ""))
  )
    return exploration;
}
export function exampleArt(p: Partial<Piece>) {
  const name = catalogName(p.name || "");
  const game = catalogName(p.franchise || "");
  const model = catalogName(p.model || "");
  const scale =
    p.scale?.replace(/\s/g, "").replace("/", ":") ||
    p.name?.match(/1[:/]\d+/)?.[0].replace("/", ":");
  const maker = catalogName(p.manufacturer || "");
  const product =
    name + catalogName(p.edition || "") + catalogName(p.character || "");
  if (
    p.barcode === exploration.barcode ||
    (product.includes("2b") &&
      (product.includes("exploration") || maker === "proof") &&
      (game.includes("nier") || name.includes("nier")) &&
      (!scale || scale === "1:7"))
  )
    return "proof-2b";
  if (editionSuggestion(p)) return "";
  if (
    model === "sem02" ||
    p.barcode === "4988601353359" ||
    (product.includes("2b") &&
      product.includes("masterline") &&
      (game.includes("nier") || name.includes("nier")) &&
      !/9s|deluxe|a2/.test(product) &&
      (!scale || scale === "1:4") &&
      (!p.heightCm || Number(p.heightCm) === 52.2) &&
      !model)
  )
    return "sem-02";
  if (
    p.barcode === "4580828660854" ||
    (product.includes("marinkitagawa") &&
      product.includes("swimsuit") &&
      !/nendoroid|figma/.test(product) &&
      (!maker || maker.includes("goodsmile")) &&
      (!scale || scale === "1:7") &&
      (!p.heightCm || Number(p.heightCm) === 24) &&
      (scale === "1:7" ||
        Number(p.heightCm) === 24 ||
        maker.includes("goodsmile")))
  )
    return "marin-12232";
  if (game.includes("expedition33") || name.includes("expedition33")) {
    if (name.includes("monolith") && p.kind !== "SteelBook") return "monolith";
    if (name.includes("steelbook")) return "steelbook";
  }
  if (
    (game.includes("stalker2") || name.includes("stalker2")) &&
    /^stalker(2)?(figurine|figure|statue)$/.test(name)
  )
    return "stalker";
  if (
    p.barcode === "4580590178878" ||
    (name.includes("frieren") && p.model?.includes("2367"))
  )
    return "frieren";
  return "";
}
// Only exact editions get automatic artwork. Generic character names can
// still be reviewed as suggestions without changing the displayed photo.
function gallery(key: string) {
  return key === "marin-12232" || key === "sem-02" || key === "proof-2b"
    ? [key, key + "-2", key + "-3"]
    : key
      ? [key]
      : [];
}
export function productPhotos(hit: Partial<Suggestion>) {
  return [
    ...new Set([
      ...gallery(exampleArt(hit)),
      ...gallery(hit.art || ""),
      ...(hit.alternateArt || []),
    ]),
  ];
}
export function matchingExamples(piece: Partial<Piece>, online: Suggestion[]) {
  const key = exampleArt(piece);
  const name = catalogName(piece.name || "");
  return starters.filter((s) => {
    const id = exampleArt(s);
    if (online.some((hit) => productPhotos(hit).includes(id))) return false;
    if (key) return id === key;
    if (editionSuggestion(piece)) return s === exploration;
    if (
      (name === "2b" || name === "yorhano2typeb") &&
      !piece.model &&
      !piece.barcode &&
      (id === "proof-2b" || id === "sem-02")
    ) {
      return (
        (!piece.scale || piece.scale.replace("/", ":") === s.scale) &&
        (!piece.heightCm || Number(piece.heightCm) === Number(s.heightCm))
      );
    }
    if (piece.model || piece.scale || piece.heightCm || piece.barcode)
      return false;
    return (
      (name === "marinkitagawa" || name === "marinkitagawaswimsuitver") &&
      id === "marin-12232"
    );
  });
}
// Preserve measurements saved before height became a separate numeric field.
// Ratios like 1/7 never imply the physical height.
export function height(p: Piece) {
  if (p.heightCm) return p.heightCm;
  const old = p.scale
    ?.trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*(mm|cm|in|inches|")$/i);
  if (!old) return "";
  const n =
    Number(old[1].replace(",", ".")) *
    (old[2].toLowerCase() === "mm"
      ? 0.1
      : old[2].toLowerCase() === "cm"
        ? 1
        : 2.54);
  return String(Math.round(n * 100) / 100);
}
export const currencies = ["EUR", "USD", "GBP", "CAD", "AUD", "JPY"];
export const money = (value: Estimate) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: value.currency,
  }).format(Number(value.amount));
export function Value({ value }: { value: Estimate }) {
  return (
    <span className="piece-value">
      ≈ {money(value)}{" "}
      {value.source && (
        <a href={value.source} target="_blank" rel="noreferrer">
          {new URL(value.source).hostname} · {value.date}
        </a>
      )}
    </span>
  );
}
export const photoURL = (item: Item) =>
  item.hasPhoto
    ? "/api/collectibles/" + item.id + "/photo?v=" + item.revision
    : "";
export const digits = (s: string) => s.replace(/[\s-]/g, "");
export function Art({ piece, src }: { piece: Piece; src?: string }) {
  const Icon = kinds[piece.kind];
  const [failed, setFailed] = useState("");
  const key = piece.catalogArt || exampleArt(piece);
  const imageURL = src || (key ? artURL(key) : "");
  return (
    <div className="piece-art" data-kind={piece.kind}>
      {imageURL && failed !== imageURL ? (
        <img
          src={imageURL}
          onError={() => setFailed(imageURL)}
          loading="lazy"
          alt={piece.name}
        />
      ) : (
        <div className="piece-plinth">
          <Icon aria-hidden="true" strokeWidth={1.4} />
        </div>
      )}
    </div>
  );
}

export function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Could not read the photo."));
    reader.readAsDataURL(blob);
  });
}

export type Prediction = Suggestion & {
  uncertain?: boolean;
  clues?: string;
  search?: string;
  question?: string;
  bounds?: { left: number; top: number; right: number; bottom: number };
};

export function matchDetails(p: Piece, hit: Suggestion) {
  const next = { ...p };
  for (const key of [
    "name",
    "kind",
    "franchise",
    "character",
    "edition",
    "model",
    "manufacturer",
    "barcode",
    "scale",
    "heightCm",
  ] as const) {
    const value = hit[key];
    if (value) Object.assign(next, { [key]: value });
  }
  if (hit.box !== undefined) next.box = hit.box;
  if (hit === exploration && editionSuggestion(p)) {
    next.model = "";
    next.catalogArt = undefined;
    next.estimate = undefined;
  }
  return next;
}

export type SearchSettings = Pick<Props, "provider" | "aiHeaders">;
export async function searchPiece(
  p: Piece,
  { provider, aiHeaders }: SearchSettings,
  prediction?: Prediction,
  clues = "",
  signal?: AbortSignal,
) {
  const {
    name,
    franchise,
    kind,
    edition,
    manufacturer,
    model,
    character,
    scale,
    condition,
    currency,
  } = p;
  if (editionSuggestion(p))
    return {
      online: [] as Suggestion[],
      catalog: [] as Suggestion[],
      question: "",
      message:
        "The model and scale disagree. Check the edition before estimating a price.",
    };
  const code = digits(p.barcode);
  const exact = !prediction && validProductCode(code) && !p.box;
  const q = prediction?.search || [name, model].filter(Boolean).join(" ");
  const query = exact
    ? "barcode=" + code
    : "q=" + encodeURIComponent(q.slice(0, 240));
  const [products, web] = await Promise.allSettled([
    api<Suggestion[]>("collectibles/search?" + query, { signal }),
    provider === "OpenAI"
      ? api<{ matches: Suggestion[]; question: string }>(
          "collectibles/research",
          {
            method: "POST",
            headers: aiHeaders,
            signal,
            body: JSON.stringify({
              name,
              franchise,
              kind,
              edition,
              manufacturer,
              model,
              character,
              heightCm: height(p),
              scale,
              condition,
              currency,
              clues: [clues, prediction?.clues].filter(Boolean).join(" "),
            }),
          },
        )
      : Promise.resolve({ matches: [], question: "" }),
  ]);
  const online = web.status === "fulfilled" ? web.value.matches : [];
  const catalog =
    products.status === "fulfilled"
      ? products.value.map((hit) => ({
          ...hit,
          kind,
          estimate:
            p.box && kind !== "Collector's edition" ? undefined : hit.estimate,
        }))
      : [];
  const message =
    web.status === "rejected"
      ? web.reason.message
      : products.status === "rejected" && !online.length
        ? products.reason.message
        : !online.length && !catalog.length
          ? matchingExamples(p, online).length
            ? "Check the example photos and edition before saving."
            : "No verified online match. Check the clues and try again."
          : "";
  return {
    online,
    catalog,
    question: web.status === "fulfilled" ? web.value.question : "",
    message,
  };
}

export const official = (art: string) =>
  ["monolith", "stalker", "steelbook", "frieren"].includes(art) ||
  /^(marin-12232|sem-02|proof-2b)(-[23])?$/.test(art) ||
  art.startsWith(
    "https://www.prime1studio.com/on/demandware.static/-/Sites-p1s-master-catalog/",
  ) ||
  art.startsWith(
    "https://www.goodsmile.com/gsc-webrevo-sdk-storage-prd/product/image/",
  );

export function PhotoChoice({
  piece,
  own,
  options,
  skip,
  replacing,
  previewOnly,
  choose,
}: {
  piece: Piece;
  own: string;
  options: string[];
  skip?: boolean;
  replacing?: boolean;
  previewOnly?: boolean;
  choose: (key?: string, skipCrop?: boolean) => void;
}) {
  const possible = editionSuggestion(piece);
  const art = [
    ...new Set(
      [
        ...productPhotos(piece),
        ...(possible ? productPhotos(possible) : []),
        ...options,
        piece.catalogArt,
      ].filter((s): s is string => !!s),
    ),
  ];
  const [unavailable, setUnavailable] = useState<string[]>([]);
  if (!art.length && (!own || skip === undefined)) return null;
  if (previewOnly && art.length + Number(!!own) < 2) return null;
  const title = t(previewOnly ? "Preview photos" : "Display photo");
  const selected = piece.catalogArt || (!own ? exampleArt(piece) : "");
  return (
    <div className="display-choice" role="group" aria-label={title}>
      <strong>{title}</strong>
      <div>
        {own && (
          <button
            type="button"
            aria-pressed={!selected && !skip}
            onClick={() => choose(undefined)}
          >
            <img src={own} alt="" />
            {t("My photo")}
          </button>
        )}
        {art.map((key, index) => (
          <button
            type="button"
            key={key}
            disabled={unavailable.includes(key)}
            aria-pressed={selected === key}
            onClick={() => choose(key)}
          >
            <img
              src={artURL(key)}
              alt=""
              loading="lazy"
              onError={(e) => {
                e.currentTarget.hidden = true;
                setUnavailable((prev) => [...prev, key]);
              }}
            />
            {t(
              unavailable.includes(key)
                ? "Image unavailable"
                : official(key)
                  ? "Official photo"
                  : "Catalog photo",
            )}
            {art.length > 1 ? " " + (index + 1) : ""}
          </button>
        ))}
        {!previewOnly && !exampleArt(piece) && (!own || skip !== undefined) && (
          <button
            type="button"
            aria-pressed={!selected && (!own || !!skip)}
            onClick={() => choose(undefined, true)}
          >
            {t("No photo")}
          </button>
        )}
      </div>
      {!previewOnly && own && (selected || skip) && (
        <small>
          {t(
            replacing
              ? "Saving replaces the existing photo."
              : "Your search photo won’t be saved.",
          )}
        </small>
      )}
    </div>
  );
}
