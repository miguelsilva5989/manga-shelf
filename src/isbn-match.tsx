import { useState } from "react";
import { ScanBarcode, Check } from "lucide-react";
import {
  standaloneLabel,
  languages,
  type Book,
  type Draft,
  type isbnTargets,
} from "./books";

function edition(b: Book) {
  return [
    languages[b.language || ""] || "Language unknown",
    b.inferred || b.edition || "Publisher unknown",
    b.binding,
    b.kind,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function ISBNMatch({
  targets,
  draft,
  attach,
}: {
  targets: ReturnType<typeof isbnTargets>;
  draft: Draft;
  attach: (saved: Book, code: string) => void;
}) {
  const [review, setReview] = useState<number>();
  const exact = targets.length === 1 && targets[0].exact;
  return (
    <div className={"isbn-match notice" + (exact ? "" : " warning")}>
      <strong>
        {exact
          ? "Already on your shelf · ISBN missing"
          : "Check the edition before linking"}
      </strong>
      {!exact && (
        <p>
          This volume may be a different edition. Only link the ISBN if both
          entries describe the same physical book.
        </p>
      )}
      <p>
        ISBN {draft.isbn} · {edition(draft)}
      </p>
      {targets.map(({ saved, conflict }) => {
        const confirm = review === saved.id;
        return (
          <div key={saved.id} className="isbn-target">
            <strong>
              {saved.title}
              {saved.volume
                ? " · Vol. " + saved.volume
                : " · " + standaloneLabel(saved)}
            </strong>
            <p>{edition(saved)}</p>
            {conflict && (
              <p>The publisher lists another ISBN for this edition.</p>
            )}
            {exact || confirm ? (
              <>
                <p>Only the ISBN will change.</p>
                <button
                  type="button"
                  className="primary"
                  onClick={() => attach(saved, draft.isbn)}
                >
                  <Check />
                  {confirm
                    ? "Confirm ISBN update"
                    : "Add ISBN to existing book"}
                </button>
                {confirm && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => setReview(undefined)}
                  >
                    Cancel
                  </button>
                )}
              </>
            ) : (
              <button type="button" onClick={() => setReview(saved.id)}>
                <ScanBarcode /> Review match
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
