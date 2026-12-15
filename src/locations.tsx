import { MapPin } from "lucide-react";
import { useState, useId, useEffect } from "react";
import { api, type Book } from "./books";
import { t } from "./i18n";
import { hint } from "./help";
import "./locations.css";

type Locations = Record<number, string>;
const changed = "shelf-locations-changed";
export function locationsChanged() {
  window.dispatchEvent(new Event(changed));
}
export function useLocations(active: boolean) {
  const [locations, setLocations] = useState<Locations>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) {
      setLocations(undefined);
      return;
    }
    let pending: AbortController;
    function load() {
      pending?.abort();
      pending = new AbortController();
      const { signal } = pending;
      setError("");
      api<Locations>("inventory", { signal })
        .then((value) => {
          if (!signal.aborted) setLocations(value);
        })
        .catch((e) => {
          if (!signal.aborted) setError(e.message);
        });
    }
    load();
    window.addEventListener(changed, load);
    return () => {
      pending.abort();
      window.removeEventListener(changed, load);
    };
  }, [active, attempt]);
  return { locations, error, retry: () => setAttempt((n) => n + 1) };
}
type Places = ReturnType<typeof useLocations>;
export function locationMove(
  items: Book[],
  locations: Locations,
  value: string,
) {
  return {
    books: items.map((b) => ({ id: b.id, location: locations[b.id!] || "" })),
    location: value.trim().replace(/\s+/g, " "),
  };
}

export function LocationField({
  places,
  items,
  draft,
  change,
  disabled,
}: {
  places: Places;
  items: Book[];
  draft?: string;
  change: (v: string | undefined) => void;
  disabled: boolean;
}) {
  const list = useId();
  const { locations, error, retry } = places;
  if (error)
    return (
      <span role="alert">
        {error}{" "}
        <button type="button" onClick={retry}>
          {t("Try again")}
        </button>
      </span>
    );
  if (!locations) return <span role="status">{t("Loading locations…")}</span>;
  const current = new Set(items.map((b) => locations[b.id!] || ""));
  const mixed = current.size > 1;
  const initial = mixed ? "" : locations[items[0].id!] || "";
  const existing = [...new Set(Object.values(locations))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  return (
    <div className="field location-field">
      <div className="location-label">
        <label htmlFor={list + "-input"}>
          <MapPin size={15} />
          {t("Physical location")}
        </label>
        {(mixed || initial) && (
          <button
            type="button"
            className="location-clear"
            disabled={disabled}
            onClick={() => change(draft === "" ? undefined : "")}
          >
            {draft === "" ? t("Cancel") : t("Clear location")}
          </button>
        )}
      </div>
      <input
        id={list + "-input"}
        {...hint("Physical location")}
        maxLength={100}
        disabled={disabled}
        placeholder={
          mixed && draft === undefined
            ? t("Different locations · keep each")
            : t("Bookcase A · Shelf 2")
        }
        list={list}
        value={draft ?? initial}
        onChange={(event) =>
          change(event.target.value || (mixed ? undefined : ""))
        }
      />
      <datalist id={list}>
        {existing.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}

export function VolumeLocation({ book }: { book: Book }) {
  const places = useLocations(true);
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const current = places.locations?.[book.id!] || "";
  const dirty = draft !== undefined && draft.trim() !== current;
  return (
    <form
      className="volume-location"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving || !places.locations || !dirty) return;
        setSaving(true);
        setError("");
        setNotice("");
        try {
          const result = await api<{ location: string }>("inventory", {
            method: "PUT",
            body: JSON.stringify(locationMove([book], places.locations, draft)),
          });
          setDraft(result.location);
          locationsChanged();
          setNotice(t(result.location ? "Location saved" : "Location removed"));
        } catch (err) {
          setError((err as Error).message);
          places.retry();
          setDraft(undefined);
        } finally {
          setSaving(false);
        }
      }}
    >
      <LocationField
        items={[book]}
        places={places}
        disabled={saving}
        draft={draft}
        change={(v) => {
          setDraft(v);
          setNotice("");
          setError("");
        }}
      />
      {dirty && (
        <button className="primary" disabled={saving}>
          {t(saving ? "Saving…" : "Save location")}
        </button>
      )}
      {!!notice && <span role="status">{notice}</span>}
      {!!error && <span role="alert">{error}</span>}
    </form>
  );
}
