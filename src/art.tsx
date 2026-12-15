import { useLayoutEffect, useRef, useState } from "react";

/** Ink layers share the same coordinates as the day and night prints. */
export function Sky() {
  return (
    <svg viewBox="0 0 1200 400" fill="none" className="sky" aria-hidden="true">
      <defs>
        <path id="glint" d="M0 -9Q1 -1 7 0Q1 1 0 9Q-1 1 -7 0Q-1 -1 0 -9Z" />
        <path id="petal" d="M0 0Q-5 -9 2 -16L5 -12L9 -14Q11 -4 0 0Z" />
        <g id="bird">
          <path d="M-17 -5Q-4 -5 0 1Q7 -7 16 -7Q7 -4 0 5Q-6 -1 -17 -5Z" />
        </g>
      </defs>
      <g className="sky-day">
        <g fill="#4a3329" opacity=".8">
          <use
            href="#bird"
            transform="translate(532 71) rotate(-8) scale(.8)"
          />
          <use
            href="#bird"
            transform="translate(570 49) rotate(10) scale(.56)"
          />
          <use href="#bird" transform="translate(505 45) scale(.4)" />
        </g>
        <path
          d="M34 65H125M96 53h104M35 53h46M349 319h92m-66 10h89"
          stroke="#d08e4d"
          strokeWidth="1.3"
          strokeLinecap="round"
          opacity=".34"
        />
        <g fill="#ec6336" opacity=".7">
          <use href="#petal" x="416" y="62" />
          <use
            href="#petal"
            transform="translate(455 125) rotate(37) scale(.67)"
          />
          <use
            href="#petal"
            transform="translate(44 291) rotate(-60) scale(.75)"
          />
          <use
            href="#petal"
            transform="translate(322 359) rotate(27) scale(.8)"
          />
        </g>
      </g>
      <g className="sky-night" fill="#ffda91">
        {[
          [42, 110, 0.55],
          [291, 40, 0.45],
          [420, 60, 1],
          [507, 118, 0.6],
          [555, 59, 0.66],
          [655, 41, 0.85],
          [911, 70, 0.6],
          [1012, 131, 0.4],
          [387, 323, 0.7],
          [195, 348, 0.44],
          [52, 320, 0.8],
        ].map(([x, y, s], i) => (
          <use
            key={i}
            href="#glint"
            transform={`translate(${x} ${y}) scale(${s})`}
            style={{ animationDelay: -i * 0.57 + "s" }}
          />
        ))}
      </g>
    </svg>
  );
}

export function Brush() {
  return (
    <svg
      className="brush"
      viewBox="0 0 260 27"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M1 17Q99 -7 243 10L230 10L259 15L210 12L235 15Q98 7 10 23L14 20L3 22Z" />
      <path d="M22 24Q114 8 220 17Q123 12 22 24M34 9Q98 -2 164 5Q99 1 34 9" />
    </svg>
  );
}
export function Stamp() {
  return (
    <svg
      className="stamp"
      aria-hidden="true"
      viewBox="0 0 32 59"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth="2.3"
      strokeLinecap="round"
      fill="none"
    >
      <path d="M2 3L29 2L30 56L3 57Z" />
      <path d="M7 11H25M16 6V26M16 11Q12 19 6 22M16 11Q19 17 26 21M11 21H21M6 38H12M9 33V52M9 38L5 46M9 39L12 43M13 51Q15 45 14 34H18V51H17M14 39H18M14 44H18M20 51Q22 45 21 34H26V51H24M21 39H26M21 44H26" />
    </svg>
  );
}

export function ToolArt({ mode }: { mode: "shelf" | "barcode" | "manual" }) {
  return (
    <svg
      className="tool-art"
      viewBox="0 0 100 94"
      aria-hidden="true"
      fill="none"
      stroke="#242022"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <pattern
          id={"dots-" + mode}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2" cy="2" r=".75" stroke="none" fill="currentColor" />
        </pattern>
      </defs>
      <circle
        cx="48"
        cy="48"
        r="37"
        fill="currentColor"
        opacity=".19"
        stroke="none"
      />
      <circle
        cx="44"
        cy="51"
        r="39"
        fill={"url(#dots-" + mode + ")"}
        opacity=".46"
        stroke="none"
      />
      {mode === "barcode" ? (
        <g transform="rotate(-9 50 50)">
          <path d="M23 32L78 25L81 69L27 76Z" fill="#251e20" />
          <path d="M20 27H77V69H20Z" fill="#fffbed" />
          <path
            d="M27 34V58M34 34V58M42 34V58M54 34V58M64 34V58"
            strokeWidth="3.8"
          />
          <path
            d="M31 33V58M39 33V58M48 33V58M51 33V58M59 33V58M69 33V58M27 63H36M41 63H57M61 63H70"
            strokeWidth="1.45"
          />
          <path
            d="M13 33V19H28M69 19H84V33M13 64V77H28M69 77H84V64M9 48H90"
            stroke="currentColor"
            strokeWidth="3.6"
          />
        </g>
      ) : mode === "shelf" ? (
        <g>
          <path d="M14 73H91L87 79H13Z" fill="#302824" />
          <path d="M15 28H31V72H15Z" fill="#fff9dc" />
          <path d="M31 20H48V72H31Z" fill="currentColor" />
          <path d="M48 24H62V72H48Z" fill="#fcf5dd" />
          <path
            d="M16 35H29M16 39H29M16 65H29M33 26H46M33 61H46M49 32H61M49 63H61M55 42V53"
            strokeWidth="1.7"
          />
          <path
            d="M23 45L27 51L23 56L19 51Z"
            fill="currentColor"
            strokeWidth="1.4"
          />
          <circle cx="39.5" cy="44" r="4" fill="#fff7db" />
          <g transform="rotate(-16 78 71)">
            <path d="M72 30H85V72H72Z" fill="#ffac59" />
            <path d="M73 36H84M73 64H84M78 44V55" strokeWidth="1.7" />
          </g>
          <path
            d="M72 5Q74 16 84 17Q74 19 72 29Q70 19 61 17Q70 15 72 5Z"
            fill="#ffe490"
            strokeWidth="1.8"
          />
        </g>
      ) : (
        <g transform="rotate(-10 48 48)">
          <rect x="22" y="20" width="48" height="58" rx="4" fill="#242022" />
          <rect x="18" y="16" width="48" height="59" rx="4" fill="#fff6e2" />
          <path d="M28 17V74" stroke="currentColor" strokeWidth="4" />
          {[26, 36, 46, 56, 66].map((y) => (
            <path key={y} d={`M14 ${y}h9`} />
          ))}
          <path d="M36 29H56M36 37H56M36 45H45" strokeWidth="1.5" />
          <g transform="rotate(42 65 47)">
            <path d="M59 13H71V66L65 79L59 66Z" fill="#fff7df" />
            <path d="M59 21H71V66H59Z" fill="currentColor" />
            <path d="M59 25H71M65 26V65M63 74H67" />
            <path d="M59 14Q65 9 71 14V19H59Z" fill="#f35f47" />
          </g>
        </g>
      )}
      <path
        d="M8 16L13 21M17 11L19 16M87 80L92 84"
        stroke="currentColor"
        strokeWidth="2.7"
      />
    </svg>
  );
}

export function ShelfCat() {
  return (
    <svg
      viewBox="0 0 180 106"
      aria-hidden="true"
      className="shelf-cat"
      fill="none"
      stroke="var(--draw)"
      strokeWidth="2.2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <ellipse
        cx="92"
        cy="96"
        rx="72"
        ry="4"
        fill="var(--soft)"
        opacity=".15"
        stroke="none"
      />
      <path d="M50 72C-10 91 5 38 21 46C34 55 6 68 48 62" fill="#262428" />
      <path
        d="M54 38L52 11L74 26Q91 22 103 26L123 10L124 39C140 83 36 83 54 38Z"
        fill="#27242a"
      />
      <g fill="#ffefcb" stroke="none">
        <ellipse cx="73" cy="44" rx="6.3" ry="8" />
        <ellipse cx="106" cy="44" rx="6.3" ry="8" />
        <path d="M86 50H93L89 54Z" />
      </g>
      <g fill="#29252b" stroke="none">
        <ellipse cx="74" cy="43" rx="2.3" ry="5" />
        <ellipse cx="107" cy="43" rx="2.3" ry="5" />
      </g>
      <path d="M45 58L138 56L133 94H50Z" fill="#e2af7d" />
      <path
        d="M45 58L91 61L82 73L34 69ZM91 61L138 56L151 67L102 73Z"
        fill="#ffdfae"
      />
      <path
        d="M62 59C63 50 79 53 77 63C75 71 59 69 62 59ZM107 59C107 51 123 50 122 62C121 71 106 70 107 59Z"
        fill="#29252b"
      />
      <path
        d="M84 79L90 82L96 78V87L90 90L84 88Z"
        stroke="#813e27"
        fill="#fff1d2"
        strokeWidth="1.6"
      />
      <path
        d="M39 18V32M32 25H46M145 34V44M140 39H150M137 19L143 13"
        stroke="var(--accent)"
        strokeWidth="3"
      />
    </svg>
  );
}

/** Inset marks on the bindings stay in the same order as the volumes. */
function Binding({ index }: { index: number }) {
  return (
    <svg
      viewBox="0 0 24 30"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.5"
    >
      {
        [
          <g>
            <path d="M1 22L10 9L14 15L17 11L23 22ZM6 15L10 14L12 16L14 15" />
            <circle cx="16" cy="6" r="3" fill="currentColor" />
          </g>,
          <g>
            <path d="M2 7Q12 10 22 7M3 11H21M6 9L5 23M18 9L19 23M12 9V11M5 19H19M7 25H17" />
          </g>,
          <g>
            <path d="M2 9Q13 5 17 14Q20 21 12 23C3 23 4 13 10 13Q15 13 12 17" />
            <path d="M3 12Q8 8 12 10M2 24L20 24M17 7L21 6M18 9L22 11" />
          </g>,
          <g>
            <path
              d="M12 4Q13 14 21 15Q13 16 12 26Q11 16 3 15Q11 14 12 4Z"
              fill="currentColor"
            />
            <path d="M18 5V11M15 8H21M6 20V26M3 23H9" />
          </g>,
        ][index % 4]
      }
    </svg>
  );
}

export function Spines({
  items,
  gaps,
  open,
  showAll,
}: {
  items: string[];
  gaps: number[];
  open: (index: number) => void;
  showAll: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = row.current!;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry.contentRect.width)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Keep the whole hit area on the shelf as the artwork lifts. Reserve space
  // for the count before choosing how many spines fit this particular card.
  const capacity = Math.floor(width / 24);
  const count =
    items.length <= capacity
      ? items.length
      : Math.max(0, Math.floor((width - 36) / 24));
  const slots = items
    .slice(0, count)
    .map((volume, index) => ({ volume, index }));
  if (gaps.length <= 3 && slots.every((b) => /^\d+$/.test(b.volume))) {
    for (const n of gaps) {
      const before = slots.findIndex((b) => Number(b.volume) > n);
      if (before !== -1 && slots.length < capacity && count === items.length)
        slots.splice(before, 0, { volume: String(n), index: -1 });
    }
  }
  return (
    <div ref={row} className="bindings">
      {slots.map(({ volume, index }, i) =>
        index < 0 ? (
          <span
            className="binding absent"
            key={"gap-" + volume}
            title={"Missing volume " + volume}
          >
            <span className="space-mark">·</span>
            <b>{volume}</b>
          </span>
        ) : (
          <button
            key={volume}
            type="button"
            className="spine"
            aria-label={"Open volume " + volume + " details"}
            aria-haspopup="dialog"
            title={"Volume " + volume}
            onClick={() => open(index)}
          >
            <span className="binding">
              <Binding index={i} />
              <b>{volume}</b>
            </span>
          </button>
        ),
      )}
      {items.length > count && (
        <button
          className="more-spines"
          aria-haspopup="dialog"
          type="button"
          aria-label={"Show all " + items.length + " volumes"}
          onClick={showAll}
        >
          +{items.length - count}
        </button>
      )}
    </div>
  );
}
export function FocusShelf() {
  return (
    <svg
      className="photo-guide"
      aria-hidden="true"
      viewBox="0 0 228 100"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path
        d="M11 28V8H32 M196 8H217V28M11 72V92H32M196 92H217V72"
        stroke="var(--accent)"
        strokeWidth="3.5"
      />
      <path d="M27 81H200" strokeWidth="3" />
      {[43, 56, 52, 61, 61, 47, 51, 54, 49].map((h, i) => (
        <g
          key={i}
          transform={`translate(${32 + 17 * i} ${80 - h}) rotate(${i === 8 ? -14 : 0} 8 ${h})`}
        >
          <rect
            width="16"
            height={h}
            rx="2"
            fill={i % 3 === 0 ? "#ed9377" : i % 3 === 1 ? "#91bda7" : "#f1dab9"}
            stroke="#36292a"
          />
          <g stroke="#36292a">
            <path d={`M2 6H14M2 ${h - 7}H14`} />
            {i % 2 ? (
              <circle cx="8" cy={h / 2} r="3" />
            ) : (
              <path d={`M8 ${h / 2 - 5}v10`} />
            )}
          </g>
        </g>
      ))}
      <path
        d="M20 50H207"
        stroke="var(--accent)"
        strokeWidth="2.5"
        opacity=".8"
      />
    </svg>
  );
}
