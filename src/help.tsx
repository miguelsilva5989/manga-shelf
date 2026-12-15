import { useEffect, useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { t } from "./i18n";
import { Modal } from "./modal";
import "./help.css";

const hints = {
  "Shelf audit":
    "Scan or tick the books you find. See what’s unchecked and move several books to a physical shelf together.",
  "Reading & loans": "Record a page, rate a volume or lend a book to someone.",
  "On loan": "See who has each book and mark it returned.",
  "Physical location":
    "Where the book sits, such as a room, bookcase or shelf. Open a volume to move just that copy.",
  "Custom shelf":
    "A label for grouping books, such as Favorites. It doesn’t move your books.",
  Organize:
    "Set a physical location, custom group or edition details for all owned volumes in this series.",
  "Missing volumes": "Show series with gaps or released volumes you don’t own.",
  "Check releases":
    "Check published and upcoming volumes in this edition’s language.",
  Wishlist: "Save books you want without counting them as owned.",
  "Suggest manga": "Find new series based on the books you own.",
  "More like this": "Find related titles using this series’ genres and themes.",
  "Estimated collection value":
    "Compare cover prices and estimates for your collection.",
  "Release notifications":
    "Check recent and upcoming releases for your editions.",
  "Collection achievements": "See your collecting milestones and progress.",
  "Import / export": "Import or download your library as CSV or JSON.",
};
export function hint(subject: keyof typeof hints) {
  const text = t(hints[subject]);
  return { "data-hint": text, "aria-description": text };
}

// One floating hint for the library, including buttons inside native dialogs.
export function LibraryHelp() {
  const [open, setOpen] = useState(false);
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tip.current!;
    let active: HTMLElement | undefined;
    let timer: number;
    function hide() {
      clearTimeout(timer);
      if (el.matches(":popover-open")) el.hidePopover();
      active = undefined;
    }
    function enter(event: Event) {
      if (event instanceof PointerEvent && event.pointerType === "touch")
        return;
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-hint]")
          : null;
      if (!target || target === active || !el.showPopover) return;
      if (event.type === "focusin" && !target.matches(":focus-visible")) return;
      hide();
      active = target;
      timer = window.setTimeout(
        () => {
          if (!target.isConnected) return;
          const box = target.getBoundingClientRect();
          el.textContent = target.dataset.hint!;
          el.showPopover();
          const { width, height } = el.getBoundingClientRect();
          el.style.left =
            Math.max(
              10,
              Math.min(
                innerWidth - width - 10,
                box.left + (box.width - width) / 2,
              ),
            ) + "px";
          el.style.top =
            (box.bottom + height + 14 < innerHeight
              ? box.bottom + 7
              : Math.max(8, box.top - height - 7)) + "px";
        },
        event.type === "focusin" ? 80 : 300,
      );
    }
    function leave(event: Event) {
      if (
        event instanceof MouseEvent &&
        event.relatedTarget instanceof Node &&
        active?.contains(event.relatedTarget)
      )
        return;
      if (active?.contains(event.target as Node)) hide();
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape" && active) {
        if (el.matches(":popover-open")) event.preventDefault();
        hide();
      }
    }
    const events = {
      pointerover: enter,
      focusin: enter,
      pointerout: leave,
      focusout: leave,
      pointerdown: hide,
      scroll: hide,
    };
    for (const [name, fn] of Object.entries(events))
      document.addEventListener(name, fn, true);
    window.addEventListener("resize", hide);
    document.addEventListener("keydown", key);
    return () => {
      for (const [name, fn] of Object.entries(events))
        document.removeEventListener(name, fn, true);
      window.removeEventListener("resize", hide);
      document.removeEventListener("keydown", key);
      hide();
    };
  }, []);
  return (
    <>
      <button
        className="library-help"
        type="button"
        aria-label={t("Library guide")}
        title={t("Library guide")}
        onClick={() => setOpen(true)}
      >
        <CircleHelp />
        {t("Help")}
      </button>
      <div ref={tip} popover="manual" role="tooltip" className="library-hint" />
      {open && (
        <Modal title={t("Library guide")} close={() => setOpen(false)}>
          <dl className="library-guide">
            {Object.entries(hints).map(([name, value]) => (
              <div key={name}>
                <dt>{t(name)}</dt>
                <dd>{t(value)}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </>
  );
}
