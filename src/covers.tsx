import { quantity, t } from "./i18n";
import { useState } from "react";
import {
  CircleAlert,
  ChevronDown,
  RefreshCw,
  ScanBarcode,
  Image,
} from "lucide-react";
import { api, type Book } from "./books";

function explanation(b: Book) {
  if (b.lookupIssue === "unavailable")
    return "The catalog didn’t respond. Check again in a few minutes.";
  if (b.lookupIssue === "download")
    return b.isbn
      ? "No usable image was returned for this ISBN."
      : "A cover was listed, but the image couldn’t be downloaded or read.";
  return "No matching cover for this title, edition and language. Check the details or add an ISBN.";
}

export function CoverStatus({
  books,
  refresh,
  edit,
}: {
  books: Book[];
  refresh: () => Promise<void>;
  edit: (book: Book) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const missing = books.filter((b) => !b.artwork && !b.cover);
  if (!missing.length) return null;
  const failed = missing.filter((b) => b.lookupIssue);
  const queued = missing.length - failed.length;
  async function retry(b: Book) {
    setPending(true);
    try {
      await api("books/" + b.id + "/retry-cover", { method: "POST" });
      await refresh();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <details className="cover-status" data-warn={!!failed.length}>
      <summary>
        {failed.length ? <CircleAlert /> : <Image />}
        <span>
          {failed.length > 0 && (
            <strong>
              {quantity(
                failed.length,
                "{count} cover needs attention",
                "{count} covers need attention",
              )}
            </strong>
          )}
          {queued > 0 &&
            (failed.length ? " · " : "") +
              quantity(
                queued,
                "Finding {count} cover…",
                "Finding {count} covers…",
              )}
        </span>
        <ChevronDown />
      </summary>
      {error && <p role="alert">{error}</p>}
      <div className="cover-queue">
        {[...failed, ...missing.filter((b) => !b.lookupIssue)].map((b) => (
          <div key={b.id} className="queue-row">
            <div>
              <strong>
                {b.title}
                {b.volume && " · Vol. " + b.volume}
              </strong>
              <p>
                {b.lookupIssue
                  ? explanation(b)
                  : t("Automatic cover lookup queued or in progress.")}
              </p>
              {b.lookupIssue && b.retryAt && (
                <small>
                  {t("Next retry")}{" "}
                  {new Date(b.retryAt * 1000).toLocaleString(undefined, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </small>
              )}
            </div>
            <div>
              {b.lookupIssue && (
                <button disabled={pending} onClick={() => retry(b)}>
                  <RefreshCw />
                  {t("Retry now")}
                </button>
              )}
              <button onClick={() => edit(b)}>
                <ScanBarcode /> {b.isbn ? "Edit ISBN" : "Add ISBN"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
