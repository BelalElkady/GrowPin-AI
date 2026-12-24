import { cn } from "@/lib/utils";
import { ARROW, CHEVRONS, MARK, type Shape } from "./growpin-shapes";

// GrowPin's graphics, for decoration only: hidden from screen readers and never in the way of a
// click. The place, size, colour and strength come from className.
type Props = { className?: string };

function Graphic({ shape, outline = false, className }: Props & { shape: Shape; outline?: boolean }) {
  return (
    <svg
      aria-hidden
      data-testid="growpin-graphic"
      viewBox={shape.viewBox}
      fill={outline ? "none" : "currentColor"}
      fillRule="evenodd"
      stroke={outline ? "currentColor" : undefined}
      strokeWidth={outline ? 1.5 : undefined}
      className={cn("pointer-events-none h-auto", className)}
    >
      {/* The line keeps its width on screen however large the shape is drawn. */}
      {shape.paths.map((d) => <path key={d} d={d} vectorEffect={outline ? "non-scaling-stroke" : undefined} />)}
    </svg>
  );
}

export const OutlineArrow = (p: Props) => <Graphic shape={ARROW} outline {...p} />;
export const OutlineMark = (p: Props) => <Graphic shape={MARK} outline {...p} />;
export const SolidMark = (p: Props) => <Graphic shape={MARK} {...p} />;
export const RisingArrows = (p: Props) => <Graphic shape={CHEVRONS} {...p} />;
