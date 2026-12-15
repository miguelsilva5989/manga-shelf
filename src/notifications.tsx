import { useEffect, useState } from "react";
import {
  releaseVolume,
  api,
  languages,
  series,
  type Collection,
} from "./books";
import { Bell, BellOff } from "lucide-react";
import { ReleaseArt } from "./shopping";

export function releaseAlerts(groups: Collection[]) {
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return groups
    .flatMap((g) =>
      [...g.missing, ...g.upcoming].flatMap((v) => {
        const days = (Date.parse(v.date) - today) / 86400000;
        if (
          !g.first.language ||
          !Number.isInteger(days) ||
          days < -30 ||
          days > 7 ||
          (v.published && days > 0)
        )
          return [];
        const id = JSON.stringify([
          series(g.first),
          v.number,
          v.date,
          days > 0,
        ]);
        return [
          {
            id,
            days,
            title: g.first.title,
            language: languages[g.first.language],
            entry: v,
          },
        ];
      }),
    )
    .sort((a, b) => Math.abs(a.days) - Math.abs(b.days));
}
function DeviceAlerts() {
  const supported = !!(
    window.isSecureContext &&
    (!/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      window.matchMedia("(display-mode: standalone)").matches) &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
  const [device, setDevice] = useState<PushSubscription | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supported) return;
    void Promise.all([
      api<{ key: string }>("notifications"),
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready),
    ])
      .then(async ([data, reg]) => {
        const subscription = await reg.pushManager.getSubscription();
        setDevice(subscription);
        setKey(data.key);
      })
      .catch(() =>
        setError("Could not load device settings. Reopen this panel to retry."),
      );
  }, [supported]);
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (device) {
        await api("notifications", {
          method: "DELETE",
          body: JSON.stringify({ subscription: device }),
        });
        await device.unsubscribe();
        setDevice(null);
      } else {
        const result = await Notification.requestPermission();
        if (result !== "granted") {
          setError(
            "Allow notifications in browser or device settings to enable alerts.",
          );
          return;
        }
        const reg = await navigator.serviceWorker.ready;
        const subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
        try {
          await api("notifications", {
            method: "PUT",
            body: JSON.stringify({
              subscription,
              offset: -new Date().getTimezoneOffset(),
            }),
          });
        } catch (e) {
          await subscription.unsubscribe();
          throw e;
        }
        setDevice(subscription);
      }
    } catch (e) {
      setError((e as Error).message || "Could not update device alerts.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>
        Get a reminder one week before release and again on release day for
        books you don’t own. Alerts show the title and volume on this device.
      </p>
      {supported ? (
        <button disabled={!key || busy} onClick={toggle}>
          {device ? (
            <>
              <BellOff /> Turn off device alerts
            </>
          ) : (
            <>
              <Bell /> Enable device alerts
            </>
          )}
        </button>
      ) : (
        <p>
          Device alerts require a compatible browser and HTTPS. On iPhone, add
          Manga Shelf to your Home Screen, then open it from there.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Alerts({
  events,
  seen,
  mark,
}: {
  events: ReturnType<typeof releaseAlerts>;
  seen: string[];
  mark: () => void;
}) {
  return (
    <section className="utility">
      <DeviceAlerts />
      <div className="row">
        <h3>Release inbox</h3>
        {events.some((e) => !seen.includes(e.id)) && (
          <button className="link" onClick={mark}>
            Mark all read
          </button>
        )}
      </div>
      <small>Past 30 days and next 7 days · Your saved editions</small>
      {!events.length && <p>No new releases for your shelf in this window.</p>}
      {events.map(({ id, title, entry, days, language }) => (
        <div
          key={id}
          className="release-alert"
          data-unread={!seen.includes(id)}
        >
          <ReleaseArt entry={entry} />
          <div>
            <strong>
              {title} <span>· Vol. {releaseVolume(entry)}</span>
            </strong>
            <small>
              {days > 0 ? "Coming soon" : days === 0 ? "Out today" : "Released"}{" "}
              · {entry.date} · {language}
            </small>
            {entry.url && (
              <a href={entry.url} target="_blank" rel="noreferrer">
                View listing ↗
              </a>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
