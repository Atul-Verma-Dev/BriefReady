import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { BrainCircuit, GitCompareArrows, Info, ShieldAlert, Sparkles } from "lucide-react";
import { cn } from "../lib/utils";

const OUTCOME_STYLES = {
  declined: "border-ink-400/25 bg-white/[0.05] text-ink-300",
  forced: "border-accent-amber/25 bg-accent-amber/[0.08] text-accent-amber",
  accepted: "border-accent-lime/25 bg-accent-lime/[0.08] text-accent-lime",
  open: "border-white/[0.08] bg-white/[0.03] text-ink-300",
};

function outcomeLabel(match) {
  if (match.outcome_status === "declined") return "Declined";
  if (match.outcome_status === "forced") return "Forced override";
  if (match.outcome_status === "accepted") return "Accepted";
  return "Open";
}

export default function RiskMemoryPanel({ matches = [], memoryStatus = "unavailable" }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const rootRef = useRef(null);
  const info = pinned || hovered;

  // Click/tap closes on a press outside the panel; Escape closes it too.
  useEffect(() => {
    if (!pinned) return undefined;
    const onDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setPinned(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setPinned(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  return (
    <section ref={rootRef} className="glass relative rounded-2xl p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
          <BrainCircuit className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="label-caps">Historical risk memory</p>
          <p className="mt-0.5 text-[10px] text-ink-400">
            {matches.length
              ? `${matches.length} similar ${matches.length === 1 ? "brief" : "briefs"} in your history`
              : "Semantic match against your own briefs"}
          </p>
        </div>
        <button
          type="button"
          aria-label="How historical risk memory works"
          aria-expanded={info}
          onClick={() => setPinned((value) => !value)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition",
            info
              ? "border-accent-violet/40 bg-accent-violet/[0.12] text-accent-violet"
              : "border-white/[0.1] bg-white/[0.03] text-ink-400 hover:border-accent-violet/30 hover:text-white"
          )}
        >
          <Info className="h-3 w-3" />
        </button>
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.1em]",
            memoryStatus === "ok"
              ? "border-accent-lime/25 bg-accent-lime/[0.07] text-accent-lime"
              : memoryStatus === "degraded"
                ? "border-accent-amber/25 bg-accent-amber/[0.07] text-accent-amber"
                : "border-white/[0.08] bg-white/[0.03] text-ink-500"
          )}
        >
          {memoryStatus}
        </span>
      </div>

      <AnimatePresence initial={false}>
        {info && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className="glass-deep absolute inset-x-3 top-[58px] z-30 rounded-xl border border-accent-violet/25 p-3 shadow-[0_24px_60px_-24px_rgba(0,0,0,.9)] sm:inset-x-5"
          >
            <p className="text-[10.5px] leading-relaxed text-ink-100">
              Compares this brief against your past projects—even when worded differently—to flag
              similar risks early.
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.1em] text-accent-violet">
              <Sparkles className="h-2.5 w-2.5" />
              Powered by pgvector semantic search
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {matches.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-white/[0.08] px-3 py-4 text-center">
          <GitCompareArrows className="mx-auto h-4 w-4 text-ink-500" />
          <p className="mt-2 text-[10.5px] leading-relaxed text-ink-400">
            Risk memory builds automatically as you analyze, accept, or decline briefs.
          </p>
          {memoryStatus === "unavailable" ? (
            <p className="mt-1 text-[9px] leading-relaxed text-ink-600">
              No prior brief is indexed yet, or the embedding model is not configured.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 space-y-1.5">
          {matches.map((match) => {
            const hasScore = typeof match.risk_score === "number";
            return (
              <Link
                key={match.brief_id}
                to={`/workspace/${match.brief_id}`}
                className="block rounded-xl border border-white/[0.07] bg-ink-950/40 px-3 py-2.5 transition hover:border-accent-violet/25 hover:bg-white/[0.03]"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-accent-violet">
                    {match.match_percent}% match
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-px text-[8px] font-semibold uppercase tracking-[0.06em]",
                      OUTCOME_STYLES[match.outcome_status] || OUTCOME_STYLES.open
                    )}
                  >
                    {outcomeLabel(match)}
                  </span>
                  {hasScore ? (
                    <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-1.5 py-px font-mono text-[8px] text-ink-400">
                      score {match.risk_score}/100
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate text-[11px] font-medium text-white">{match.title}</p>
                {(match.overlapping_pillars || []).length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {match.overlapping_pillars.map((pillar) => (
                      <span
                        key={pillar}
                        className="inline-flex items-center gap-1 rounded-md border border-accent-rose/15 bg-accent-rose/[0.05] px-1.5 py-px text-[8.5px] text-accent-rose/90"
                      >
                        <ShieldAlert className="h-2 w-2" />
                        {pillar}
                      </span>
                    ))}
                  </div>
                ) : null}
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
