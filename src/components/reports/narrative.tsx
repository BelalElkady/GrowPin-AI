import { parseInline, parseMarkdown } from "@/lib/reports/markdown";

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((p, i) =>
        p.bold ? (
          <strong key={i}>{p.text}</strong>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

// Agent text shown as React nodes; no HTML from the model is ever injected into the page.
export function Narrative({ text, testId }: { text: string; testId?: string }) {
  return (
    <div
      className="flex flex-col gap-2 text-sm leading-relaxed"
      data-testid={testId}
    >
      {parseMarkdown(text).map((b, i) => {
        if (b.type === "heading")
          return b.level === 1 ? (
            <h3 key={i} className="mt-2 text-base font-semibold">
              <Inline text={b.text} />
            </h3>
          ) : (
            <h4 key={i} className="mt-1 font-semibold">
              <Inline text={b.text} />
            </h4>
          );
        if (b.type === "list") {
          const Tag = b.ordered ? "ol" : "ul";
          return (
            <Tag
              key={i}
              className={`${b.ordered ? "list-decimal" : "list-disc"} ps-5`}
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
          <p key={i}>
            <Inline text={b.text} />
          </p>
        );
      })}
    </div>
  );
}
