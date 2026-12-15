import { Fragment, memo, type ReactNode } from "react";
import { marked, type MarkedToken, type Token, type Tokens } from "marked";
import { Lightbulb } from "lucide-react";
import { t } from "./i18n";

// Only map formatting tokens to React elements. URLs, images and HTML supplied
// by the model cannot create interactive controls or load remote resources.
function render(tokens: Token[], streaming: boolean): ReactNode {
  return tokens.map((entry, i) => {
    const token = entry as MarkedToken;
    const children = () =>
      render("tokens" in token ? (token.tokens ?? []) : [], streaming);
    switch (token.type) {
      case "text":
        if (token.tokens) return <Fragment key={i}>{children()}</Fragment>;
        // An opening ** often arrives several chunks before its closing pair.
        return streaming ? token.text.replace(/\*\*|__|\*$/g, "") : token.text;
      case "strong":
        return <strong key={i}>{children()}</strong>;
      case "em":
        return <em key={i}>{children()}</em>;
      case "del":
        return <del key={i}>{children()}</del>;
      case "br":
        return <br key={i} />;
      case "hr":
        return <hr key={i} />;
      case "code":
        return (
          <pre key={i}>
            <code>{token.text}</code>
          </pre>
        );
      case "codespan":
        return <code key={i}>{token.text}</code>;
      case "link":
        return <Fragment key={i}>{children()}</Fragment>;
      case "image":
      case "html":
      case "escape":
        return token.text;
      case "checkbox":
        return token.checked ? "☑ " : "☐ ";
      case "heading":
        return <h4 key={i}>{children()}</h4>;
      case "blockquote":
        return <blockquote key={i}>{children()}</blockquote>;
      case "paragraph": {
        const parts = token.tokens!;
        if (parts[0]?.type === "text" && parts[0].text.trim() === "💡") {
          return (
            <aside key={i}>
              <Lightbulb size={17} aria-hidden="true" />
              <div>{render(parts.slice(1), streaming)}</div>
            </aside>
          );
        }
        if (parts.length === 1 && parts[0].type === "strong")
          return <h4 key={i}>{children()}</h4>;
        return <p key={i}>{children()}</p>;
      }
      case "list": {
        const list: Tokens.List = token;
        const figures = metricRows(list);
        if (figures)
          return (
            <dl key={i}>
              {figures.map(([label, value], j) => (
                <div key={j}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          );
        const Tag = list.ordered ? "ol" : "ul";
        return (
          <Tag key={i} start={list.start || undefined}>
            {list.items.map((item, j) => (
              <li key={j}>{render(item.tokens, streaming)}</li>
            ))}
          </Tag>
        );
      }
      case "table": {
        const table: Tokens.Table = token;
        return (
          <div key={i} className="ask-table" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {table.header.map((cell, j) => (
                    <th key={j}>{render(cell.tokens, streaming)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, j) => (
                  <tr key={j}>
                    {row.map((cell, k) => (
                      <td key={k}>{render(cell.tokens, streaming)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    }
  });
}

// Earlier replies often used a bullet per figure. Keep all values available
// without repeating a long list below the live summary card.
function metricRows(list: Tokens.List) {
  if (list.ordered || list.items.length < 2) return;
  const rows: [string, string][] = [];
  for (const item of list.items) {
    const pair = item.text.match(
      /^\*\*([^*\n]+?)(?::\*\*|\*\*:)\s*(\d[^*\n]{0,40})$/,
    );
    if (!pair) return;
    rows.push([pair[1], pair[2]]);
  }
  return rows;
}

export const ReplyText = memo(function ReplyText({
  text,
  streaming,
  summary,
}: {
  text: string;
  streaming: boolean;
  summary: boolean;
}) {
  const tokens = marked
    .lexer(text, { gfm: true, breaks: true })
    .filter((token) => token.type !== "space") as MarkedToken[];
  // Keep the original heading with a collapsed breakdown in older summaries.
  const breakdown = summary
    ? tokens.findIndex((token) => token.type === "list" && metricRows(token))
    : -1;
  const hasTitle =
    breakdown === 1 &&
    (tokens[0].type === "heading" ||
      (tokens[0].type === "paragraph" &&
        /^(?:\p{Extended_Pictographic}\s*)?\*\*[^*]+\*\*$/u.test(
          tokens[0].text,
        )));
  return (
    <div className="ask-prose">
      {tokens.map((token, i) => {
        if (hasTitle && i === 0) return null;
        if (i === breakdown)
          return (
            <details key={i}>
              <summary>{t("Detailed figures")}</summary>
              {render(tokens.slice(hasTitle ? 0 : i, i + 1), streaming)}
            </details>
          );
        return <Fragment key={i}>{render([token], streaming)}</Fragment>;
      })}
    </div>
  );
});
