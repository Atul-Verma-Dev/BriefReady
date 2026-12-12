import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Loader2,
  MessageSquare,
  Radar,
  Sparkles,
} from "lucide-react";
import {
  MARGIN_NOTES,
  SEVERITY_STYLES,
  detectRisks,
  riskSummary,
} from "../lib/toxic";
import { cn, timeAgo, wordCount } from "../lib/utils";

/**
 * Rules rendered as hand-drawn circles. Everything else gets a wavy underline.
 * Circles anchor scope and price; squiggles flag language that needs a question.
 */
const CIRCLE_RULES = new Set([
  "clone",
  "fixed-price",
  "flexible-budget",
  "budget-pressure",
  "deferred-payment",
]);

const NOTE_TILTS = ["-5deg", "4deg", "-3deg", "5deg", "-4deg", "3deg"];

/**
 * Pure regex parser. Returns text tokens, flagged tokens and the deduplicated
 * margin remarks. Adjacent hits that share a remark are circled as one phrase.
 */
export function parseBrief(text = "") {
  // "Uber clone" reads as one scope anchor, so pull a capitalised lead word
  // into the clone match (without swallowing an already-flagged neighbour).
  let previousEnd = -2;
  const hits = detectRisks(text).map((hit) => {
    const expanded = hit;
    let start = hit.start;
    if (hit.rule.id === "clone") {
      const lead = text.slice(0, hit.start).match(/([A-Z][A-Za-z0-9.&'-]*)\s+$/);
      if (lead && hit.start - lead[0].length > previousEnd + 1) {
        start = hit.start - lead[0].length;
      }
    }
    previousEnd = hit.end;
    return start === hit.start
      ? expanded
      : { ...hit, start, phrase: text.slice(start, hit.end) };
  });

  const groups = [];

  for (const hit of hits) {
    const noteText = MARGIN_NOTES[hit.rule.id];
    const previous = groups[groups.length - 1];
    if (
      previous &&
      noteText &&
      noteText === previous.noteText &&
      hit.start <= previous.end + 1
    ) {
      previous.end = Math.max(previous.end, hit.end);
      previous.circle = previous.circle || CIRCLE_RULES.has(hit.rule.id);
      continue;
    }
    groups.push({
      start: hit.start,
      end: hit.end,
      rule: hit.rule,
      noteText,
      circle: CIRCLE_RULES.has(hit.rule.id),
    });
  }

  const tokens = [];
  const notes = [];
  const noted = new Set();
  let cursor = 0;

  groups.forEach((group, index) => {
    if (group.start > cursor) {
      tokens.push({ type: "text", value: text.slice(cursor, group.start), key: `t-${index}` });
    }

    let noteId = null;
    if (group.noteText && !noted.has(group.noteText)) {
      noted.add(group.noteText);
      noteId = `note-${notes.length + 1}`;
      notes.push({
        id: noteId,
        text: group.noteText,
        tilt: NOTE_TILTS[index % NOTE_TILTS.length],
      });
    }

    tokens.push({
      type: "flag",
      value: text.slice(group.start, group.end),
      key: `f-${index}`,
      mark: {
        rule: group.rule,
        circle: group.circle,
        noteId,
      },
    });
    cursor = group.end;
  });

  if (cursor < text.length) {
    tokens.push({ type: "text", value: text.slice(cursor), key: "tail" });
  }

  return { tokens, notes, riskCount: hits.length };
}

/** One flagged phrase: an organic pen ring or a wavy underline. */
function FlaggedWord({ mark, children }) {
  return (
    <span
      className={cn("flagged", mark.circle ? "flagged-circle" : "flagged-squiggle")}
      data-rule={mark.rule.id}
      data-note-target={mark.noteId || undefined}
    >
      {children}
      {mark.circle && (
        <>
          <span className="flagged-ring" aria-hidden="true" />
          <span className="flagged-ring flagged-ring-alt" aria-hidden="true" />
        </>
      )}
    </span>
  );
}

function briefNumber(projectId) {
  const raw = String(projectId || "").replace(/-/g, "").slice(0, 8) || "0";
  const parsed = Number.parseInt(raw, 16);
  return String(Number.isFinite(parsed) ? parsed % 10000 : 0).padStart(4, "0");
}

export default function AnnotatedBriefPanel({
  project,
  value,
  onChange,
  placeholder = "Paste the client's email, Slack message or proposal request…",
  disabled = false,
  analyzing = false,
  saving = false,
  dirty = false,
}) {
  const textareaRef = useRef(null);
  const displayRef = useRef(null);
  const [selectedId, setSelectedId] = useState(null);

  const { tokens, notes, riskCount } = useMemo(() => parseBrief(value), [value]);
  const summary = useMemo(() => riskSummary(detectRisks(value)), [value]);
  const analysis = project?.analysis;
  const turns = project?.turns || [];
  // Hydrated from brief_state.client_answers on every load: no LLM, no rewrite
  // of the original brief. This is the living brief inside the notebook.
  const clarifications = analysis?.clarifications || [];
  const words = wordCount(value);
  const selected = selectedId
    ? summary.find((entry) => entry.rule.id === selectedId) || null
    : null;
  const stamp = summary.length >= 2;
  const number = briefNumber(project?.id);
  const fields = analysis
    ? (analysis.confirmed?.length || 0) +
      (analysis.unclear?.length || 0) +
      (analysis.missing?.length || 0)
    : 0;
  // A cache hit must never show the cache read time (~0.02s). The backend sends
  // the first-run latency as `original_latency`; while the draft is edited the
  // cached state stops being true, so the badge goes back to the live extraction.
  // Autosave clears `dirty`, so the authoritative test is the draft against the
  // text the extraction was produced from.
  const analyzedText =
    typeof analysis?.analyzed_text === "string" ? analysis.analyzed_text.trim() : null;
  const cached =
    Boolean(analysis?.is_cached) &&
    (analyzedText === null ? !dirty : analyzedText === value.trim());
  const latencyMs = cached
    ? typeof analysis?.original_latency === "number"
      ? analysis.original_latency
      : analysis?.latency_ms
    : analysis?.latency_ms;
  const latency = typeof latencyMs === "number" ? latencyMs / 1000 : null;

  // Park each remark just above the phrase it belongs to, the way a teacher
  // would write it. Clamp inside the paper and nudge when two remarks collide.
  // Re-run once the handwriting webfont lands so note widths are real.
  useLayoutEffect(() => {
    const root = displayRef.current;
    if (!root) return undefined;
    let cancelled = false;

    const place = () => {
      if (cancelled) return;
      const rootRect = root.getBoundingClientRect();
      const maxLeft = Math.max(10, root.clientWidth - 12);
      const placed = [];

      root.querySelectorAll("[data-note-target]").forEach((node) => {
        const note = root.querySelector(`[data-note="${node.dataset.noteTarget}"]`);
        if (!note) return;
        const flag = node.getBoundingClientRect();
        const width = note.offsetWidth || 120;
        const height = note.offsetHeight || 16;

        // Prefer hovering above the tail of the phrase, like a superscript.
        let left = flag.right - rootRect.left - width * 0.18;
        let top = flag.top - rootRect.top + root.scrollTop - height - 4;

        left = Math.min(Math.max(10, left), Math.max(10, maxLeft - width));
        top = Math.max(2, top);

        for (const other of placed) {
          const overlapsX = left < other.right + 8 && left + width > other.left - 8;
          const overlapsY = top < other.bottom + 4 && top + height > other.top - 4;
          if (!overlapsX || !overlapsY) continue;
          left = Math.max(10, other.left - width - 10);
          if (left <= 12) {
            left = Math.min(other.left, maxLeft - width);
            top = other.bottom + 6;
          }
        }

        note.style.left = `${Math.round(left)}px`;
        note.style.top = `${Math.round(top)}px`;
        placed.push({ left, top, right: left + width, bottom: top + height });
      });
    };

    place();
    document.fonts?.ready.then(place).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tokens]);

  function syncScroll(event) {
    if (displayRef.current) displayRef.current.scrollTop = event.currentTarget.scrollTop;
  }

  return (
    <section className="glass relative flex min-h-[440px] flex-col overflow-hidden rounded-2xl sm:min-h-[520px] lg:min-h-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <span className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-ink-300">
          <FileText className="h-3 w-3 text-accent-rose/80" aria-hidden="true" />
          Client brief
          <span className="text-ink-500">№ {number}</span>
        </span>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => textareaRef.current?.focus()}
            className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 font-mono text-[8.5px] uppercase tracking-[0.16em] text-ink-400 transition hover:border-white/[0.16] hover:text-white"
          >
            Raw input
          </button>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[8.5px] uppercase tracking-[0.16em]",
              cached
                ? "border-white/[0.1] bg-white/[0.03] text-ink-300"
                : analysis
                  ? "border-accent-violet/30 bg-accent-violet/[0.08] text-accent-violet"
                  : "border-white/[0.08] bg-white/[0.03] text-ink-400"
            )}
          >
            {analyzing ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
            ) : (
              <span
                className={cn(
                  "h-1 w-1 rounded-full",
                  cached ? "bg-ink-400" : analysis ? "bg-accent-violet" : "bg-ink-500"
                )}
              />
            )}
            {analyzing
              ? "Analyzing…"
              : cached
                ? `Brief unchanged • ${latency === null ? "stored" : `${latency.toFixed(1)}s`}`
                : analysis
                  ? `Analyzed · ${latency === null ? "done" : `${latency.toFixed(1)}s`}`
                  : "Awaiting parse"}
          </span>
        </div>
      </div>

      <div className="px-4 pb-2.5 pt-3">
        <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[19px]">
          The client&apos;s request, annotated live.
        </h2>
      </div>

      <div className="mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.07] border-l-2 border-l-red-900/60 bg-ink-950/45 sm:mx-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-white/[0.045] px-4 py-2.5 font-mono text-[8px] uppercase tracking-[0.18em] text-ink-500">
          <span className="text-ink-400">Inbox</span>
          <span aria-hidden="true">·</span>
          <span>{analysis ? "Structured" : "Unstructured"}</span>
          <span aria-hidden="true" className="text-ink-600">|</span>
          <span>
            {analysis ? `${fields} fields detected` : "No fields detected"}
          </span>

          <span className="ml-auto flex items-center gap-2 text-ink-500">
            Risk
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-accent-rose/45 bg-accent-rose/[0.06] font-mono text-[10px] text-accent-rose">
              {riskCount}
            </span>
          </span>
        </div>

        <div className="relative flex min-h-[240px] flex-1 flex-col">
          <div ref={displayRef} aria-hidden="true" className="editor-underlay">
            {tokens.map((token) =>
              token.type === "text" ? (
                <span key={token.key}>{token.value}</span>
              ) : (
                <FlaggedWord key={token.key} mark={token.mark}>
                  {token.value}
                </FlaggedWord>
              )
            )}
            {notes.map((note) => (
              <span
                key={note.id}
                data-note={note.id}
                className="exam-note hidden sm:block"
                style={{ "--note-tilt": note.tilt }}
              >
                {note.text}
              </span>
            ))}
          </div>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onScroll={syncScroll}
            placeholder={placeholder}
            disabled={disabled}
            spellCheck
            aria-label="Client brief"
            className="editor-surface no-scrollbar absolute inset-0"
          />

          {stamp && (
            <div className="exam-stamp hidden sm:flex" aria-hidden="true">
              <span className="exam-stamp-title">Needs clarification</span>
              <span className="exam-stamp-meta">Hold before proposal · {number}</span>
            </div>
          )}
        </div>

        {/* Living brief: client-confirmed facts, appended to the bottom of the
            document. The raw brief above is immutable; this block is generated
            from stored answers, so F5 rebuilds it with zero model calls. */}
        {clarifications.length > 0 ? (
          <div className="shrink-0 border-t border-white/[0.07] bg-accent-lime/[0.015] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-3 w-3 shrink-0 text-accent-lime" aria-hidden="true" />
              <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-accent-lime/90">
                Client clarifications
              </span>
              <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-px font-mono text-[8.5px] text-ink-400">
                {clarifications.length}
              </span>
              <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.1em] text-ink-600">
                saved · no re-analysis
              </span>
            </div>
            <div className="no-scrollbar mt-1.5 max-h-[132px] divide-y divide-white/[0.05] overflow-y-auto">
              {clarifications.map((item) => (
                <div key={item.id} className="py-1.5 first:pt-0 last:pb-0">
                  <div className="flex items-baseline gap-1.5">
                    <p className="min-w-0 flex-1 truncate text-[10px] font-medium text-ink-100">
                      {item.label}
                    </p>
                    {item.answered_at ? (
                      <span className="shrink-0 font-mono text-[7.5px] text-ink-600">
                        {timeAgo(item.answered_at)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-ink-200">{item.value}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Persisted client replies: read from negotiation_turns on every load, so a
          hard refresh rebuilds them. The original brief above is never rewritten. */}
      {turns.length > 0 ? (
        <div className="mx-3 mb-2 shrink-0 overflow-hidden rounded-xl border border-accent-cyan/15 bg-accent-cyan/[0.03] sm:mx-4">
          <div className="flex items-center gap-2 border-b border-white/[0.05] px-3 py-2">
            <MessageSquare className="h-3 w-3 text-accent-cyan" aria-hidden="true" />
            <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-ink-300">
              Client replies
            </span>
            <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-px font-mono text-[8.5px] text-ink-400">
              {turns.length}
            </span>
            <span className="ml-auto font-mono text-[8px] uppercase tracking-[0.1em] text-ink-600">
              saved · survives refresh
            </span>
          </div>
          <div className="no-scrollbar max-h-[168px] space-y-1.5 overflow-y-auto p-2">
            {turns.map((turn) => {
              const resolved = turn.resolved || [];
              const concessions = turn.concessions || [];
              const delta = typeof turn.score_delta === "number" ? turn.score_delta : null;
              return (
                <div
                  key={turn.id}
                  className="rounded-lg border border-white/[0.06] bg-ink-950/40 px-2.5 py-2"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-full border px-1.5 py-px text-[7.5px] font-semibold uppercase tracking-[0.08em]",
                        turn.actor === "client"
                          ? "border-accent-cyan/25 bg-accent-cyan/[0.07] text-accent-cyan"
                          : "border-accent-violet/25 bg-accent-violet/[0.08] text-accent-violet"
                      )}
                    >
                      {turn.actor === "client" ? "Client" : "You"}
                    </span>
                    <span className="font-mono text-[8px] text-ink-500">#{turn.turn_number}</span>
                    {delta !== null ? (
                      <span
                        className={cn(
                          "rounded font-mono text-[8px]",
                          delta > 0
                            ? "text-accent-lime"
                            : delta < 0
                              ? "text-accent-rose"
                              : "text-ink-500"
                        )}
                      >
                        {delta > 0 ? "+" : ""}
                        {delta}
                      </span>
                    ) : null}
                    <span className="ml-auto font-mono text-[7.5px] text-ink-600">
                      {timeAgo(turn.created_at)}
                    </span>
                  </div>
                  {turn.reply ? (
                    <p className="mt-1 text-[10.5px] leading-relaxed text-ink-200">{turn.reply}</p>
                  ) : null}
                  {turn.note ? (
                    <p className="mt-1 text-[10px] leading-relaxed text-ink-300">
                      <span className="font-medium text-accent-violet">Asked: </span>
                      {turn.note}
                    </p>
                  ) : null}
                  {resolved.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {resolved.map((item) => (
                        <span
                          key={item.id || item.label}
                          className="inline-flex items-center gap-1 rounded border border-accent-lime/20 bg-accent-lime/[0.05] px-1.5 py-px text-[8px] text-accent-lime"
                        >
                          <CheckCircle2 className="h-2 w-2" />
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {concessions.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {concessions.map((item, index) => (
                        <span
                          key={`${item.label}-${index}`}
                          className="rounded border border-accent-rose/20 bg-accent-rose/[0.05] px-1.5 py-px text-[8px] text-accent-rose/90"
                        >
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="shrink-0 border-t border-white/[0.06] bg-ink-950/25 px-4 py-3">
        <div className="flex items-center gap-2">
          <Radar className="h-3.5 w-3.5 text-accent-rose/80" aria-hidden="true" />
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-ink-400">
            Risk radar
          </span>
          {summary.length > 0 && (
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

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.055] px-4 py-2.5">
        <p className="text-[9px] text-ink-500">
          Every word is saved to this silent session automatically.
        </p>
        <span className="inline-flex items-center gap-1.5 font-mono text-[8.5px] uppercase tracking-[0.12em] text-ink-500">
          <span
            className={cn(
              "h-1 w-1 rounded-full",
              saving
                ? "bg-accent-amber"
                : dirty
                  ? "bg-accent-amber/70"
                  : "bg-accent-cyan/70"
            )}
          />
          {saving ? "saving" : dirty ? "unsaved" : "saved"} · {words}{" "}
          {words === 1 ? "word" : "words"}
        </span>
      </div>
    </section>
  );
}
