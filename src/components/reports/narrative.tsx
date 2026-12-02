import { textDirection } from "@/lib/i18n/direction";
import { parseInline, parseMarkdown } from "@/lib/reports/markdown";
import { Figures } from "./bidi";

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((p, i) =>
        p.bold ? (
          <strong key={i}>
            <Figures text={p.text} />
          </strong>
        ) : (
          <span key={i}>
            <Figures text={p.text} />
          </span>
        ),
      )}
    </>
  );
}

// Agent text shown as React nodes; no HTML from the model is ever injected into the page.
export function Narrative({
  text,
  testId,
  lead = false,
}: {
  text: string;
  testId?: string;
  lead?: boolean;
}) {
  return (
    <div
      className="flex flex-col gap-2 text-sm leading-relaxed"
      data-testid={testId}
      // Each block takes its own direction below; this one covers blocks with no letters.
      dir={textDirection(text)}
    >
      {parseMarkdown(text).map((b, i) => {
        if (b.type === "table")
          return (
            <div key={i} className="overflow-x-auto rounded-lg border" dir={textDirection([...b.header, ...b.rows.flat()].join(" "))}>
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    {b.header.map((h, c) => (
                      <th key={c} className="px-3 py-2 text-start font-medium">
                        <Inline text={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, ri) => (
                    <tr key={ri} className="border-t">
                      {r.map((c, ci) => (
                        <td key={ci} className="px-3 py-2 align-top">
                          <Inline text={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        if (b.type === "heading")
          return b.level === 1 ? (
            <h3 key={i} className="mt-2 text-base font-semibold" dir={textDirection(b.text)}>
              <Inline text={b.text} />
            </h3>
          ) : (
            <h4 key={i} className="mt-1 font-semibold" dir={textDirection(b.text)}>
              <Inline text={b.text} />
            </h4>
          );
        if (b.type === "list") {
          const Tag = b.ordered ? "ol" : "ul";
          return (
            <Tag
              key={i}
              className={`${b.ordered ? "list-decimal" : "list-disc"} ps-5`}
              dir={textDirection(b.items.join(" "))}
            >
              {b.items.map((it, k) => (
                <li key={k}>
                  <Inline text={it} />
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p
            key={i}
            dir={textDirection(b.text)}
            className={
              lead && i === 0
                ? "text-base font-medium leading-relaxed"
                : undefined
            }
          >
            <Inline text={b.text} />
          </p>
        );
      })}
    </div>
  );
}
