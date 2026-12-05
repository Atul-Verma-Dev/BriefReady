import { cn } from "../../lib/utils";
import { statusMeta } from "../../lib/health";

export default function StatusPill({ status, clientReplied = false, size = "md", className = "" }) {
  const meta = statusMeta(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-medium",
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]",
        meta.pill,
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
      {clientReplied && status !== "accepted" && (
        <span className="ml-0.5 inline-flex items-center rounded-full bg-accent-cyan/15 px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.1em] text-accent-cyan">
          replied
        </span>
      )}
    </span>
  );
}
