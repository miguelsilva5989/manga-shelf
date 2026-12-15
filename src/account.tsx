import {LanguagePicker, t, useLocale} from "./i18n";
import { tellPhone } from "./mobile";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  UserRound,
  Sun,
  Moon,
} from "lucide-react";
import { Sky } from "./art";
import { api } from "./books";

export function ThemeSwitch() {
  const [dark, setDark] = useState(
    document.documentElement.dataset.theme === "dark",
  );
  function toggle() {
    const mode = dark ? "light" : "dark";
    document.documentElement.dataset.theme = mode;
    const color = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (color) color.content = dark ? "#faf9f6" : "#10131c";
    try {
      localStorage.setItem("shelf-theme", mode);
    } catch {}
    setDark(!dark);
  }
  return (
    <button
      type="button"
      className="theme"
      role="switch"
      aria-label={t("Dark mode")}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      aria-checked={dark}
      onClick={toggle}
    >
      <Sun />
      <Moon />
    </button>
  );
}
function Password({ name, label }: { name: string; label: string }) {
  const [show, toggle] = useState(false);
  const current = name === "password";
  return (
    <div className="field">
      <label htmlFor={name}>{t(label)}</label>
      <div className="secret-field">
        <input
          id={name}
          type={show ? "text" : "password"}
          autoComplete={current ? "current-password" : "new-password"}
          required
          minLength={current ? 1 : 12}
          name={name}
        />
        <button
          type="button"
          className="icon"
          aria-label={(show ? "Hide " : "Show ") + label.toLowerCase()}
          onClick={() => toggle(!show)}
        >
          {show ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  );
}
function AccountForm({
  username,
  done,
}: {
  username?: string;
  done?: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (username && data.confirm !== data.newPassword) {
      setError("The new passwords don’t match.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api(username ? "password" : "login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: data.username,
          password: data.password,
          newPassword: data.newPassword,
        }),
      });
      if (done) done();
      else window.location.replace("/");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await api("logout", { method: "POST" });
      tellPhone("logout");
      window.location.replace("/");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="account-form" method="post" onSubmit={submit}>
      {username ? (
        <>
          <div className="row identity">
            <span>
              <UserRound />
              {username}
            </span>
            <button type="button" disabled={busy} onClick={logout}>
              <LogOut />
              {t("Sign out")}
            </button>
          </div>
          <input
            type="hidden"
            name="username"
            value={username}
            autoComplete="username"
          />
          <h3>{t("Change password")}</h3>
        </>
      ) : (
        <label className="field">
          {t("Username")}
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </label>
      )}
      <Password
        name="password"
        label={username ? "Current password" : "Password"}
      />
      {username && (
        <>
          <Password name="newPassword" label="New password" />
          <p className="password-help">
            {t("Use at least 12 characters. Changing your password signs out your other devices.")}
          </p>
          <Password name="confirm" label="Confirm new password" />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>
        {username ? <KeyRound /> : null}
        {t(busy ? "Please wait…" : username ? "Change password" : "Sign in")}
        {!username && <ArrowRight />}
      </button>
    </form>
  );
}
export function Account({
  username,
  done,
}: {
  username: string;
  done: () => void;
}) {
  return <AccountForm username={username} done={done} />;
}
export function Login() {
  useEffect(() => {
    try {
      sessionStorage.removeItem("ask-shelf-recent");
    } catch {}
  }, []);
  useLocale();
  useEffect(() => tellPhone("login"), []);
  return (
    <main className="signin-shell">
      <div className="signin-card">
        <div className="signin-art" aria-hidden="true">
          <div className="landscape">
            <Sky />
          </div>
        </div>
        <div className="signin-panel">
          <div className="row">
            <div className="brand">
              <img src="/icon.svg" alt="" />
              Manga Shelf
            </div>
            <ThemeSwitch />
          </div>
          <h1>
            {t("Welcome back")}<span>.</span>
          </h1>
          <p>{t("Sign in to your collection.")}</p>
          <AccountForm />
          <LanguagePicker/>
        </div>
      </div>
    </main>
  );
}
