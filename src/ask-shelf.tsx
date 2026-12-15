import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowUp,
  BookmarkMinus,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronRight,
  Heart,
  History,
  MessageCircleQuestion,
  Plus,
  Settings2,
  ShoppingBag,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useModal } from "./modal";
import { ShelfCat } from "./art";
import { t } from "./i18n";
import { AskContext, type Scope } from "./ask-context";
import { Sources, type Actions } from "./ask-sources";
import { ShelfSummary } from "./ask-summary";
import { ReplyText } from "./ask-reply";
import "./ask-reply.css";
import {
  readReply,
  recent,
  recentTurns,
  saveRecent,
  type Exchange,
  type Thread,
} from "./ask-stream";
import "./ask-shelf.css";

type Props = Actions & {
  children: ReactNode;
  provider: string;
  ready: boolean;
  settings: ReactNode;
  headers: Record<string, string>;
  currency: string;
};
const shortcuts = [
  ["get_collection_stats", "Summarize my shelf", ChartNoAxesColumn],
  ["get_missing_volumes", "Which volumes am I missing?", BookmarkMinus],
  ["get_upcoming_releases", "What’s coming out next?", CalendarDays],
  ["get_wishlist", "Show my wishlist", Heart],
  ["plan_purchases", "Plan a shopping trip", ShoppingBag],
] as const;
function fresh(scope?: Scope): Thread {
  return { id: crypto.randomUUID?.() ?? String(Date.now()), scope, turns: [] };
}
const prefKey = "ask-shelf-preferences";
function readPrefs() {
  try {
    return localStorage.getItem(prefKey) || "";
  } catch {
    return "";
  }
}
export function AskShelf({
  children,
  settings,
  provider,
  ready,
  headers,
  currency,
  ...actions
}: Props) {
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<"chat" | "history" | "settings" | "budget">(
    "chat",
  );
  const [history, setHistory] = useState(recent);
  const [thread, setThread] = useState(() => fresh());
  const [draft, setDraft] = useState("");
  const [prefs, setPrefs] = useState(readPrefs);
  const [pending, setPending] = useState<Exchange>();
  const [error, setError] = useState("");
  const [skipWishlist, setSkipWishlist] = useState(false);
  const [budget, setBudget] = useState("100");
  const [short, setShort] = useState(false);
  const dialog = useModal(open);
  const log = useRef<HTMLDivElement>(null);

  const request = useRef<AbortController | null>(null);
  const follow = useRef(true);
  const scope = thread.scope;
  const focus = actions.groups.find((g) =>
    g.items.some((b) => b.id === scope?.bookId),
  )?.first;
  const turns = pending ? [...thread.turns, pending] : thread.turns;
  useEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el || !follow.current) return;
    // Keep the new question and answer in view, even with a long list of records.
    const current = el.querySelector<HTMLElement>("[data-latest]");
    el.scrollTop = current ? current.offsetTop - 16 : 0;
  }, [thread, pending, pane, open]);
  function save(threads: Thread[]) {
    const keep = threads.slice(0, 10);
    setHistory(keep);
    saveRecent(keep);
  }
  function change(next: Thread) {
    setThread(next);
    setDraft("");
    setPane("chat");
    setError("");
    setShort(false);
    follow.current = true;
  }
  function show(target?: Scope) {
    if (target?.bookId !== scope?.bookId || target?.volume !== scope?.volume)
      change(fresh(target));
    else setPane("chat");
    follow.current = true;
    setOpen(true);
  }
  function stop() {
    request.current?.abort();
    request.current = null;
    if (pending && !pending.quick) setDraft(pending.question);
    setPending(undefined);
  }
  function close() {
    stop();
    setOpen(false);
  }
  const links: Actions = {
    ...actions,
    view: (id) => {
      close();
      actions.view(id);
    },
    wishlist: () => {
      close();
      actions.wishlist();
    },
  };

  async function submit(question: string, quick?: string, offset?: number) {
    question = question.trim();
    if (!question || request.current) return;
    if (!quick && !ready) {
      setPane("settings");
      return;
    }
    const job = new AbortController();
    request.current = job;
    let turn: Exchange = {
      question,
      via: quick ? "Local" : provider,
      quick: !!quick,
      answer: "",
      sources: [],
    };
    follow.current = true;
    setPending(turn);
    setError("");
    setShort(false);
    setPane("chat");
    if (!quick) setDraft("");
    const input = {
      locale: document.documentElement.lang,
      bookId: scope?.bookId,
      volume: scope?.volume,
      ...(quick
        ? {
            quick,
            offset,
            ...(quick === "plan_purchases"
              ? {
                  budget: Math.round(Number(budget) * 100),
                  currency,
                  skipWishlist,
                }
              : {}),
          }
        : {
            question,
            preferences: prefs,
            history: recentTurns(thread),
          }),
    };
    try {
      await readReply(input, quick ? {} : headers, job.signal, (frame) => {
        if (job.signal.aborted) return;
        turn = {
          ...turn,
          answer: turn.answer + (frame.text || ""),
          sources: frame.source
            ? [...turn.sources, frame.source]
            : turn.sources,
        };
        setPending(turn);
      });
      if (job.signal.aborted) return;
      if (!turn.answer.trim()) throw new Error(t("No answer received."));
      const next = { ...thread, turns: [...thread.turns, turn].slice(-12) };
      setThread(next);
      save([next, ...history.filter((h) => h.id !== thread.id)]);
    } catch (e) {
      if (!job.signal.aborted) {
        setError((e as Error).message);
        if (!quick) setDraft(question);
      }
    } finally {
      if (request.current === job) {
        setPending(undefined);
        request.current = null;
      }
    }
  }
  const last = thread.turns.at(-1);
  const page = last?.quick ? last.sources[0] : undefined;
  const home = () => {
    setPane("chat");
    setError("");
    follow.current = true;
  };
  const options = (
    <div className="ask-options">
      {shortcuts.map(([cmd, label, Icon]) => (
        <button
          key={cmd}
          onClick={() =>
            cmd === "plan_purchases"
              ? setPane("budget")
              : void submit(t(label), cmd)
          }
        >
          <Icon />
          <span>{t(label)}</span>
          <ChevronRight />
        </button>
      ))}
      <button
        onClick={() => {
          close();
          actions.recommend(focus);
        }}
      >
        <MessageCircleQuestion />
        <span>{t(focus ? "More like this" : "Suggest manga")}</span>
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <AskContext.Provider value={show}>
      {children}
      {open && (
        <dialog
          className="ask-panel"
          ref={dialog}
          aria-labelledby="ask-title"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onClick={(e) => {
            if (e.target === dialog.current) close();
          }}
        >
          <div className="ask-layout">
            <div className="ask-top">
              <MessageCircleQuestion />
              <h2 id="ask-title">Ask Shelf</h2>
              <button
                className="icon"
                title={t("New chat")}
                aria-label={t("New chat")}
                disabled={!!pending}
                onClick={() => change(fresh(scope))}
              >
                <Plus />
              </button>
              <button
                className="icon"
                title={t("Recent chats")}
                aria-label={t("Recent chats")}
                aria-pressed={pane === "history"}
                disabled={!!pending}
                onClick={() =>
                  pane === "history" ? home() : setPane("history")
                }
              >
                <History />
              </button>
              <button
                className="icon"
                title={t("Assistant settings")}
                aria-label={t("Assistant settings")}
                aria-pressed={pane === "settings"}
                disabled={!!pending}
                onClick={() =>
                  pane === "settings" ? home() : setPane("settings")
                }
              >
                <Settings2 />
              </button>
              <button className="icon" aria-label={t("Close")} onClick={close}>
                <X />
              </button>
            </div>
            {pane === "chat" ? (
              <>
                <div className="ask-scope">
                  <span>{scope?.label || t("Whole library")}</span>
                  {scope && (
                    <button
                      disabled={!!pending}
                      onClick={() => change(fresh())}
                    >
                      {t("Whole library")}
                    </button>
                  )}
                </div>
                <div
                  className="ask-log"
                  ref={log}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    follow.current =
                      el.scrollHeight - el.scrollTop - el.clientHeight < 70;
                  }}
                >
                  {!turns.length ? (
                    <div className="ask-welcome">
                      <ShelfCat />
                      <h3>
                        {t(
                          scope
                            ? "Explore this edition"
                            : "Explore your collection",
                        )}
                      </h3>
                      <p>{t("Try a shortcut. These run without AI.")}</p>
                      {options}
                    </div>
                  ) : (
                    turns.map((turn, i) => {
                      const summary =
                        turn.sources[0]?.tool === "get_collection_stats";
                      const sources = summary
                        ? turn.sources.slice(1)
                        : turn.sources;
                      return (
                        <div
                          className="ask-turn"
                          data-latest={i === turns.length - 1 ? "" : undefined}
                          key={thread.id + "-" + i}
                        >
                          <div className="ask-question">{turn.question}</div>
                          <strong className="ask-by">
                            <MessageCircleQuestion size={17} />{" "}
                            {turn.quick ? t("From your shelf") : turn.via}
                          </strong>
                          {turn.answer || summary ? (
                            <div className="ask-answer">
                              {summary && (
                                <ShelfSummary
                                  result={turn.sources[0].result}
                                  showMissing={
                                    !pending &&
                                    i === turns.length - 1 &&
                                    !sources.some(
                                      (s) => s.tool === "get_missing_volumes",
                                    )
                                      ? () =>
                                          void submit(
                                            t("Which volumes am I missing?"),
                                            "get_missing_volumes",
                                          )
                                      : undefined
                                  }
                                />
                              )}
                              {turn.answer && !(summary && turn.quick) && (
                                <ReplyText
                                  text={turn.answer}
                                  summary={summary}
                                  streaming={turn === pending}
                                />
                              )}
                            </div>
                          ) : (
                            <p className="ask-wait" role="status">
                              {t(
                                turn.sources.length
                                  ? "Writing the answer…"
                                  : "Checking your shelf…",
                              )}
                            </p>
                          )}
                          {!!sources.length && (
                            <Sources sources={sources} actions={links} />
                          )}
                        </div>
                      );
                    })
                  )}
                  {!pending && page?.result.nextOffset && (
                    <button
                      className="ask-toggle"
                      onClick={() =>
                        void submit(
                          t("Show more records"),
                          page.tool,
                          page.result.nextOffset,
                        )
                      }
                    >
                      {t("Show more records")}
                    </button>
                  )}
                  {!!turns.length && !pending && (
                    <button
                      className="ask-toggle"
                      aria-expanded={short}
                      onClick={() => {
                        follow.current = true;
                        setShort(!short);
                        requestAnimationFrame(() =>
                          log.current?.scrollTo(0, log.current.scrollHeight),
                        );
                      }}
                    >
                      {t("Shelf shortcuts")}
                    </button>
                  )}
                  {short && options}
                </div>
                <form
                  className="ask-compose"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit(draft);
                  }}
                >
                  {error && <p role="alert">{error}</p>}
                  <div>
                    <textarea
                      aria-label={t("Ask a question")}
                      maxLength={2000}
                      rows={2}
                      placeholder={t(
                        turns.length
                          ? "Ask a follow-up…"
                          : "Ask about your collection…",
                      )}
                      value={draft}
                      disabled={!!pending}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          void submit(draft);
                        }
                      }}
                    />
                    {pending ? (
                      <button
                        key="stop"
                        type="button"
                        className="icon primary"
                        aria-label={t("Stop reply")}
                        onClick={stop}
                      >
                        <Square size={15} />
                      </button>
                    ) : (
                      <button
                        key="send"
                        className="icon primary"
                        type="submit"
                        disabled={!draft.trim()}
                        aria-label={t("Send question")}
                      >
                        <ArrowUp />
                      </button>
                    )}
                  </div>
                  <small>
                    <button
                      type="button"
                      disabled={!!pending}
                      onClick={() => setPane("settings")}
                    >
                      {ready ? provider : t("Set up AI")}
                    </button>{" "}
                    ·{" "}
                    {t(
                      "Sending shares your question, recent turns, preferences and matching records with {provider}. Fees may apply.",
                      { provider },
                    )}
                  </small>
                </form>
              </>
            ) : (
              <div className="ask-page">
                <button className="ask-toggle" onClick={home}>
                  ← {t("Back")}
                </button>
                {pane === "history" ? (
                  <>
                    <h3>{t("Recent chats")}</h3>
                    <p>
                      {t("The last 10 chats stay in this tab until it closes.")}
                    </p>
                    {!history.length && <p>{t("No conversations yet.")}</p>}
                    {history.map((h) => (
                      <div key={h.id} className="ask-recent">
                        <button onClick={() => change(h)}>
                          <strong>{h.turns[0].question}</strong>
                          <small>{h.scope?.label || t("Whole library")}</small>
                        </button>
                        <button
                          className="icon"
                          aria-label={
                            t("Delete chat") + " · " + h.turns[0].question
                          }
                          onClick={() => {
                            save(history.filter((x) => x.id !== h.id));
                            if (thread.id === h.id) {
                              setThread(fresh());
                              setDraft("");
                            }
                          }}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                  </>
                ) : pane === "settings" ? (
                  <>
                    <h3>{t("Assistant settings")}</h3>
                    <p>
                      {t(
                        settings
                          ? "AI settings are shared with photo scans. Choose a model with function calling and streaming. Keys stay in this tab until reload."
                          : "Ask Shelf uses the server model {provider}. Photo scan credentials are kept separate.",
                        { provider },
                      )}
                    </p>
                    {settings}
                    <label className="field">
                      {t("Collecting preferences")}
                      <textarea
                        rows={4}
                        maxLength={600}
                        value={prefs}
                        placeholder={t(
                          "I collect English hardcovers and prefer finishing series first.",
                        )}
                        onChange={(e) => {
                          setPrefs(e.target.value);
                          try {
                            localStorage.setItem(prefKey, e.target.value);
                          } catch {}
                        }}
                      />
                    </label>
                    <p>
                      {t(
                        "Preferences are saved in this browser and included with AI questions. Leave out personal details.",
                      )}
                    </p>
                    <button className="primary" onClick={home}>
                      {t("Done")}
                    </button>
                  </>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submit(
                        t("Plan a shopping trip") +
                          " · " +
                          currency +
                          " " +
                          budget,
                        "plan_purchases",
                      );
                    }}
                  >
                    <h3>{t("Plan a shopping trip")}</h3>
                    <p>
                      {t(
                        "Use my price estimates to find up to 12 verified missing volumes, starting with the shortest gaps. No AI call.",
                      )}
                    </p>
                    <label className="field">
                      {t("Budget")} ({currency})
                      <input
                        autoFocus
                        type="number"
                        step="0.01"
                        min="0.01"
                        max="999999.99"
                        required
                        value={budget}
                        onChange={(e) => setBudget(e.target.value)}
                      />
                    </label>
                    <label className="ask-skip">
                      <input
                        type="checkbox"
                        checked={skipWishlist}
                        onChange={(e) => setSkipWishlist(e.target.checked)}
                      />
                      {t("Skip books on my wishlist")}
                    </label>
                    <button className="primary">
                      {t("Build shopping list")}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </dialog>
      )}
    </AskContext.Provider>
  );
}
