import { Link } from "react-router-dom";
import { cn } from "../../lib/utils";

export function BrandMark({ size = 36, className = "" }) {
  return (
    <span
      className={cn("relative inline-flex items-center justify-center", className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <span className="absolute inset-0 rounded-[11px] bg-[linear-gradient(140deg,#a89cff,#6d5dfc_48%,#33248f)] shadow-[0_10px_30px_-10px_rgba(124,92,255,.9),inset_0_1px_0_rgba(255,255,255,.35)]" />
      <svg viewBox="0 0 24 24" fill="none" className="relative h-[60%] w-[60%]">
        <path
          d="M12 2.6 20 6v5.6c0 4.7-3.2 8-8 9.8-4.8-1.8-8-5.1-8-9.8V6l8-3.4Z"
          fill="rgba(255,255,255,.14)"
          stroke="white"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M9 8h3.4c1.7 0 2.8.9 2.8 2.3 0 .9-.5 1.6-1.2 2 1 .3 1.5 1.1 1.5 2.2 0 1.6-1.2 2.6-3.1 2.6H9V8Zm2.5 2v2h.9c.7 0 1.1-.4 1.1-1s-.4-1-1.1-1h-.9Zm0 3.7v2.3h1.1c.8 0 1.2-.4 1.2-1.2 0-.7-.4-1.1-1.2-1.1h-1.1Z" fill="white" />
      </svg>
    </span>
  );
}

export default function Logo({ compact = false, className = "", to = "/" }) {
  return (
    <Link to={to} className={cn("group inline-flex items-center gap-2.5", className)} aria-label="BriefReady home">
      <BrandMark size={compact ? 30 : 36} className="transition-transform duration-300 group-hover:scale-[1.04]" />
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-white">
            Brief<span className="text-accent-violet">Ready</span>
          </span>
          <span className="mt-1 text-[8.5px] font-medium uppercase tracking-[0.22em] text-ink-400">
            Scope intelligence
          </span>
        </span>
      )}
    </Link>
  );
}
