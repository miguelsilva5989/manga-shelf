import { createContext, useContext } from "react";
import { MessageCircleQuestion } from "lucide-react";
import { type Book, languages } from "./books";
import { t } from "./i18n";

export type Scope = { bookId: number; volume: boolean; label: string };
export const AskContext = createContext<(scope?: Scope) => void>(() => {});

export function AskButton({
  book,
  volume = false,
}: {
  book?: Book;
  volume?: boolean;
}) {
  const open = useContext(AskContext);
  const hint = book
    ? volume
      ? "Ask about this volume"
      : "Ask about this edition"
    : "Ask about your library";
  return (
    <button
      className="ask-launch"
      type="button"
      aria-haspopup="dialog"
      title={t(hint)}
      onClick={() =>
        open(
          book?.id
            ? {
                bookId: book.id,
                volume,
                label: [
                  book.title,
                  volume && book.volume && "Vol. " + book.volume,
                  book.inferred || book.edition,
                  languages[book.language || ""],
                  book.kind,
                ]
                  .filter(Boolean)
                  .join(" · "),
              }
            : undefined,
        )
      }
    >
      <MessageCircleQuestion aria-hidden="true" />
      Ask Shelf
    </button>
  );
}
