import { useSyncExternalStore } from "react";
import es from "../packages/core/es";

const catalogs: Record<
  string,
  { name: string; messages: Record<string, string> }
> = {
  en: { name: "English", messages: {} },
  es: { name: "Español", messages: es },
};
const key = "shelf-interface-language";
function readLocale() {
  try {
    const saved = localStorage.getItem(key);
    if (saved && Object.hasOwn(catalogs, saved)) return saved;
  } catch {}
  return "en";
}
let current = readLocale();
document.documentElement.lang = current;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useLocale() {
  return useSyncExternalStore(subscribe, () => current);
}
export function t(
  source: string,
  params: Record<string, string | number> = {},
) {
  const catalog = catalogs[current].messages;
  const text = Object.hasOwn(catalog, source) ? catalog[source] : source;
  return text.replace(/\{(\w+)\}/g, (token, k) =>
    Object.hasOwn(params, k) ? String(params[k]) : token,
  );
}
export function quantity(count: number, single: string, plural: string) {
  return t(
    new Intl.PluralRules(current).select(count) === "one" ? single : plural,
    { count },
  );
}
export function LanguagePicker() {
  const locale = useLocale();
  return (
    <label className="field interface-language">
      {t("Interface language")}
      <select
        value={locale}
        onChange={(event) => {
          current = event.target.value;
          document.documentElement.lang = current;
          try {
            localStorage.setItem(key, current);
          } catch {}
          listeners.forEach((fn) => fn());
        }}
      >
        {Object.entries(catalogs).map(([id, item]) => (
          <option key={id} lang={id} value={id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}
