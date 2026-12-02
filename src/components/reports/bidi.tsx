import { textDirection } from "@/lib/i18n/direction";
import { splitNumbers } from "@/lib/i18n/numbers";

// A piece of report text, isolated and laid out in its own direction. In Arabic text every figure
// is isolated too, so "3-5" and "40%" keep their LTR reading order.
export function Bidi({ text, className }: { text: string; className?: string }) {
  const dir = textDirection(text) ?? "ltr";
  return (
    <bdi dir={dir} className={className}>
      <Figures text={text} />
    </bdi>
  );
}

// The same without the wrapper, for text whose container already sets the direction.
export function Figures({ text }: { text: string }) {
  if (textDirection(text) !== "rtl") return text;
  return splitNumbers(text).map((s, i) =>
    s.number ? (
      <bdi key={i} dir="ltr">
        {s.text}
      </bdi>
    ) : (
      s.text
    ),
  );
}
