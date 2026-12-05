import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Radar, Sparkles } from "lucide-react";
import {
  SEVERITY_STYLES,
  detectRisks,
  riskSummary,
  segmentBrief,
} from "../lib/toxic";
import { cn } from "../lib/utils";

export default function HighlightedBrief({ value, onChange, placeholder, disabled = false }) {
  const hits = useMemo(() => detectRisks(value), [value]);
  const segments = useMemo(() => segmentBrief(value, hits), [value, hits]);
  const summary = useMemo(() => riskSummary(hits), [hits]);
  const [selectedId, setSelectedId] = useState(null);
  const overlayRef = useRef(null);

  const selected = selectedId
    ? summary.find((entry) => entry.rule.id === selectedId) || null
    : null;

  function syncScroll(event) {
    if (overlayRef.current) {
      overlayRef.current.scrollTop = event.currentTarget.scrollTop;
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-[260px] flex-1 overflow-hidden">
        <div ref={overlayRef} aria-hidden="true" className="editor-underlay">
          {segments.map((segment) =>
            segment.type === "risk" ? (
              <mark key={segment.key} className="editor-mark">
                {segment.value}
              </mark>
            ) : (
              <span key={segment.key}>{segment.value}</span>
            )
          )}
          {value.endsWith("\n") && <span className="text-ink-100"> </span>}
        </div>

        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onScroll={syncScroll}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck
          aria-label="Client brief"
          className="editor-surface no-scrollbar absolute inset-0"
        />

      </div>

      <div className="shrink-0 border-t border-white/[0.06] bg-ink-950/25 px-4 py-3">
        <div className="flex items-center gap-2">
          <Radar className="h-3.5 w-3.5 text-accent-rose/80" aria-hidden="true" />
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-ink-400">
            Risk radar
          </span>
          {hits.length > 0 && (
            <span className="rounded-md border border-accent-rose/20 bg-accent-rose/[0.07] px-1.5 py-0.5 font-mono text-[9px] text-accent-rose">
              {summary.length} {summary.length === 1 ? "pattern" : "patterns"}
            </span>
          )}
          <span className="ml-auto hidden text-[9px] text-ink-500 sm:block">
            hover or tap a signal
          </span>
        </div>

        <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
          {summary.length === 0 ? (
            <p className="py-0.5 text-[10.5px] text-ink-500">
              {value.trim()
                ? "No lexicon hits — still verify budget, deadline and acceptance criteria."
                : "Paste the client's message. Toxic language lights up instantly."}
            </p>
          ) : (
            summary.map(({ rule, count }) => {
              const severity = SEVERITY_STYLES[rule.severity] || SEVERITY_STYLES.medium;
              const active = selected?.rule.id === rule.id;
              return (
                <button
                  key={rule.id}
                  type="button"
                  onMouseEnter={() => setSelectedId(rule.id)}
                  onFocus={() => setSelectedId(rule.id)}
                  onClick={() => setSelectedId(active ? null : rule.id)}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] transition duration-200",
                    active
                      ? "border-accent-rose/35 bg-accent-rose/[0.09] text-white"
                      : "border-white/[0.07] bg-white/[0.025] text-ink-300 hover:border-white/[0.14] hover:text-white"
                  )}
                  aria-pressed={active}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", severity.dot)} />
                  {rule.label}
                  <span className="font-mono text-[8.5px] text-ink-500">×{count}</span>
                </button>
              );
            })
          )}
        </div>

        <AnimatePresence initial={false}>
          {selected && (
            <motion.div
              key={selected.rule.id}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="mt-2.5 rounded-xl border border-accent-rose/15 bg-accent-rose/[0.04] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-white">{selected.rule.label}</p>
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-[0.1em]",
                      SEVERITY_STYLES[selected.rule.severity]?.border,
                      SEVERITY_STYLES[selected.rule.severity]?.bg,
                      SEVERITY_STYLES[selected.rule.severity]?.text
                    )}
                  >
                    {SEVERITY_STYLES[selected.rule.severity]?.label || "Signal"}
                  </span>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-300">
                  {selected.rule.why}
                </p>
                <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-relaxed text-accent-cyan">
                  <Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>
                    <span className="font-medium">Ask:</span> {selected.rule.ask}
                  </span>
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
