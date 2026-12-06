import { useCallback, useRef } from "react";
import { cn } from "../../lib/utils";

/**
 * A glass surface with a cursor-tracking radial highlight.
 * Pure CSS variables — no re-render on mouse move.
 */
export default function Spotlight({
  children,
  className = "",
  contentClassName = "",
  glow = "139,124,255",
  clip = true,
  as: Tag = "div",
  ...props
}) {
  const ref = useRef(null);

  const onPointerMove = useCallback(
    (event) => {
      const node = ref.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      node.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      node.style.setProperty("--my", `${event.clientY - rect.top}px`);
    },
    []
  );

  return (
    <Tag
      ref={ref}
      onPointerMove={onPointerMove}
      className={cn(
        "group/spot relative rounded-2xl",
        clip ? "overflow-hidden" : "overflow-visible",
        className
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px z-0 opacity-0 transition-opacity duration-500 group-hover/spot:opacity-100"
        style={{
          background: `radial-gradient(420px circle at var(--mx, 50%) var(--my, 50%), rgba(${glow},0.14), transparent 58%)`,
        }}
      />
      <div className={cn("relative z-[1]", contentClassName)}>{children}</div>
    </Tag>
  );
}
