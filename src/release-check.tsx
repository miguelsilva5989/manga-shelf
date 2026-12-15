import { useEffect, useRef, useState } from "react";
import { api } from "./books";
import { t } from "./i18n";

type Status = {
  checking: boolean;
  source?: string;
  checked?: number;
  total?: number;
  error?: string;
};

export function useReleaseCheck(
  prefix: string,
  open: boolean,
  hasReport: boolean,
  refresh: () => Promise<void>,
) {
  const [status, setStatus] = useState<Status>({ checking: false });
  const [request, setRequest] = useState(0);
  const started = useRef(0);

  useEffect(() => {
    if (!open) {
      setStatus({ checking: false });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    let watching = false;
    const opened = Date.now();

    async function poll() {
      const start = request !== started.current;
      if (start) {
        started.current = request;
        setStatus({ checking: true });
      }
      try {
        const next = await api<Status>(
          prefix + (start ? "/check" : "/check-status"),
          {
            ...(start && {
              method: "POST",
              headers: { Prefer: "respond-async" },
            }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
          },
        );
        if (signal.aborted) return;
        setStatus(next);
        if (next.checking) {
          watching = true;
          timer = setTimeout(poll, start ? 300 : 1800);
        } else if (watching || start || next.total) {
          await refresh();
        } else if (!hasReport && !next.error && Date.now() - opened < 30000) {
          // A newly added edition may be waiting for the automatic worker.
          timer = setTimeout(poll, 5000);
        }
      } catch (e) {
        if (!signal.aborted)
          setStatus({
            checking: false,
            error: e instanceof Error ? e.message : t("Try again"),
          });
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [open, prefix, request, hasReport]);
  return { status, start: () => setRequest((n) => n + 1) };
}

export function ReleaseProgress({ status }: { status: Status }) {
  if (status.error) return <p role="alert">{status.error}</p>;
  if (!status.checking) return null;
  const { checked = 0, total = 0, source } = status;
  return (
    <div className="check-progress" role="status">
      <strong>
        {source && source + " · "}
        {total
          ? t("{checked} of {total} listings checked", { checked, total })
          : t("Checking releases…")}
      </strong>
      {total > 0 && (
        <progress
          aria-label={t("Checking releases…")}
          value={checked}
          max={total}
        />
      )}
      <span>{t("You can close this window. The check will continue.")}</span>
    </div>
  );
}
