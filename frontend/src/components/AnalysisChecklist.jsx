import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Copy,
  ListChecks,
  Sparkles,
} from "lucide-react";
import Spotlight from "./ui/Spotlight";
import { cn, copyText } from "../lib/utils";
import { SEVERITY_STYLES } from "../lib/toxic";
import { useToast } from "./Toast";

const TABS = [
  {
    id: "missing",
    label: "Missing",
    icon: AlertTriangle,
    countClass: "border-accent-rose/20 bg-accent-rose/[0.08] text-accent-rose",
    activeClass: "bg-accent-rose/[0.09] text-white",
  },
  {
    id: "unclear",
    label: "Unclear",
    icon: CircleHelp,
    countClass: "border-accent-amber/20 bg-accent-amber/[0.08] text-accent-amber",
    activeClass: "bg-accent-amber/[0.08] text-white",
  },
  {
    id: "confirmed",
    label: "Confirmed",
    icon: CheckCircle2,
    countClass: "border-accent-lime/20 bg-accent-lime/[0.08] text-accent-lime",
    activeClass: "bg-accent-lime/[0.07] text-white",
  },
];

const EMPTY_COPY = {
  missing: {
    title: "Nothing missing",
    body: "All critical scope variables are present. Verify the commercial terms manually before signing.",
  },
  unclear: {
    title: "No ambiguous language",
    body: "The brief is unusually specific. Lock the revision cap and payment schedule anyway.",
  },
  confirmed: {
    title: "No facts confirmed yet",
    body: "Extract the brief to capture what the client has actually committed to in writing.",
  },
};

export default function AnalysisChecklist({ analysis }) {
  const { toast } = useToast();
  const [tab, setTab] = useState("missing");
  const [expandedId, setExpandedId] = useState(null);

  useEffect(() => {
    if (!analysis) return;
    if (analysis.missing?.length) setTab("missing");
    else if (analysis.unclear?.length) setTab("unclear");
    else if (analysis.confirmed?.length) setTab("confirmed");
  }, [analysis?.analyzed_at]);

  const items = analysis?.[tab] || [];
  const total = analysis
    ? (analysis.confirmed?.length || 0) +
      (analysis.unclear?.length || 0) +
      (analysis.missing?.length || 0)
    : 0;

  const openCount = useMemo(
    () => (analysis?.missing?.length || 0) + (analysis?.unclear?.length || 0),
    [analysis]
  );

  async function copyOne(item) {
    const value = item.question || item.detail || item.label;
    const ok = await copyText(value);
    toast({
      title: ok ? "Question copied" : "Copy blocked",
      description: ok ? "Paste it into your client email or proposal." : "Select the text and copy manually.",
      type: ok ? "success" : "error",
    });
  }

  async function copyAll() {
    if (!analysis) return;
    const questions = [...(analysis.missing || []), ...(analysis.unclear || [])];
    if (!questions.length) return;
    const body = questions
      .map((item, index) => `${index + 1}. ${item.label}\n${item.question || item.detail || ""}`)
      .join("\n\n");
    const ok = await copyText(body);
    toast({
      title: ok ? `${questions.length} questions copied` : "Copy blocked",
      description: ok ? "Send them in one email, or share the magic Q&A link." : "Select the text and copy manually.",
      type: ok ? "success" : "error",
    });
  }

  if (!analysis) {
    return (
      <Spotlight className="glass rounded-2xl p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
            <ListChecks className="h-4 w-4" />
          </span>
          <div>
            <p className="label-caps">Extraction ledger</p>
            <h2 className="mt-0.5 text-[13px] font-medium text-white">Awaiting extraction</h2>
          </div>
        </div>
        <div className="mt-4 space-y-2">
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.id}
                className="flex items-center gap-2.5 rounded-xl border border-dashed border-white/[0.07] px-3 py-2.5"
              >
                <Icon className="h-3.5 w-3.5 text-ink-500" />
                <span className="text-[10.5px] text-ink-400">
                  {item.label} variables will appear here
                </span>
                <span className="ml-auto h-1.5 w-8 rounded-full bg-white/[0.05]" />
              </div>
            );
          })}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[10px] text-ink-500">
          <Sparkles className="h-3 w-3 text-accent-violet/70" />
          Run the extraction to map the whole brief.
        </p>
      </Spotlight>
    );
  }

  const empty = EMPTY_COPY[tab];
  const activeTab = TABS.find((item) => item.id === tab);

  return (
    <Spotlight className="glass overflow-hidden rounded-2xl" glow="139,124,255">
      <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-4 py-3.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
          <ListChecks className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="label-caps">Extraction ledger</p>
          <h2 className="mt-0.5 text-[13px] font-medium text-white">
            {total} findings · {openCount} open
          </h2>
        </div>
        {openCount > 0 && (
          <button
            type="button"
            onClick={copyAll}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 text-[9.5px] font-medium text-ink-300 transition hover:border-accent-violet/30 hover:text-white"
          >
            <Copy className="h-2.5 w-2.5" />
            Copy all
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1 border-b border-white/[0.055] p-2">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          const count = analysis?.[item.id]?.length || 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setExpandedId(null);
              }}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[10.5px] font-medium transition duration-200",
                active ? item.activeClass : "text-ink-400 hover:bg-white/[0.025] hover:text-ink-100"
              )}
            >
              <Icon className="h-3 w-3" />
              {item.label}
              <span
                className={cn(
                  "rounded-md border px-1 py-px font-mono text-[8.5px] leading-none",
                  active ? item.countClass : "border-white/[0.07] bg-white/[0.03] text-ink-500"
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="max-h-[330px] overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-8 text-center">
            <activeTab.icon className={cn("h-4 w-4", tab === "confirmed" ? "text-accent-lime/70" : "text-ink-500")} />
            <p className="mt-2 text-[11.5px] font-medium text-ink-200">{empty.title}</p>
            <p className="mt-1 max-w-[250px] text-[10px] leading-relaxed text-ink-500">{empty.body}</p>
          </div>
        ) : (
          items.map((item) => {
            const expanded = expandedId === item.id;
            const severity = SEVERITY_STYLES[item.severity] || SEVERITY_STYLES.medium;
            const Icon = tab === "confirmed" ? CheckCircle2 : tab === "unclear" ? CircleHelp : AlertTriangle;
            return (
              <div
                key={item.id}
                className={cn(
                  "border-b border-white/[0.05] last:border-0 transition-colors",
                  expanded && "bg-white/[0.018]"
                )}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : item.id)}
                  aria-expanded={expanded}
                  className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-white/[0.02]"
                >
                  <span
                    className={cn(
                      "mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border",
                      tab === "confirmed"
                        ? "border-accent-lime/20 bg-accent-lime/[0.06] text-accent-lime"
                        : tab === "unclear"
                          ? "border-accent-amber/20 bg-accent-amber/[0.06] text-accent-amber"
                          : "border-accent-rose/20 bg-accent-rose/[0.06] text-accent-rose"
                    )}
                  >
                    <Icon className="h-3 w-3" />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11.5px] font-medium leading-snug text-white">
                        {item.label}
                      </span>
                      {item.source === "client" && (
                        <span className="rounded-full border border-accent-lime/20 bg-accent-lime/[0.07] px-1.5 py-px text-[7.5px] font-semibold uppercase tracking-[0.1em] text-accent-lime">
                          client
                        </span>
                      )}
                      {item.source === "contradiction" && (
                        <span className="rounded-full border border-accent-rose/20 bg-accent-rose/[0.07] px-1.5 py-px text-[7.5px] font-semibold uppercase tracking-[0.1em] text-accent-rose">
                          reopened
                        </span>
                      )}
                    </span>
                    {!expanded && (
                      <span className="mt-0.5 line-clamp-1 block text-[10px] text-ink-400">
                        {/* A client-resolved variable must lead with the answer the
                            client actually gave, not the old unanswered question. */}
                        {tab === "confirmed"
                          ? item.resolved_value || item.detail || item.question
                          : item.question || item.detail}
                      </span>
                    )}
                  </span>

                  {item.severity && tab !== "confirmed" && (
                    <span
                      className={cn(
                        "mt-0.5 shrink-0 rounded-full border px-1.5 py-px text-[8px] font-medium",
                        severity.border,
                        severity.bg,
                        severity.text
                      )}
                    >
                      {severity.label}
                    </span>
                  )}

                  <ChevronDown
                    className={cn(
                      "mt-1 h-3 w-3 shrink-0 text-ink-500 transition-transform duration-200",
                      expanded && "rotate-180"
                    )}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="px-3.5 pb-3.5 pl-[38px]">
                        {tab === "confirmed" && (item.resolved_value || item.detail) && (
                          <p className="text-[11px] leading-relaxed text-ink-200">
                            {item.resolved_value || item.detail}
                          </p>
                        )}
                        {tab !== "confirmed" && item.question && (
                          <p className="text-[11px] leading-relaxed text-ink-200">{item.question}</p>
                        )}
                        {tab !== "confirmed" && item.detail && !item.question && (
                          <p className="text-[11px] leading-relaxed text-ink-200">{item.detail}</p>
                        )}
                        {tab === "confirmed" && item.question && (
                          <p className="mt-1 text-[10px] leading-relaxed text-ink-500">
                            <span className="font-medium text-ink-400">Asked: </span>
                            {item.question}
                          </p>
                        )}
                        {item.why && (
                          <p className="mt-1.5 text-[10px] leading-relaxed text-ink-500">
                            <span className="font-medium text-ink-400">Why: </span>
                            {item.why}
                          </p>
                        )}
                        {item.answer && (
                          <div className="mt-2 rounded-lg border border-accent-lime/15 bg-accent-lime/[0.04] px-2.5 py-2">
                            <p className="text-[8px] font-semibold uppercase tracking-[0.12em] text-accent-lime/80">
                              Client answer
                            </p>
                            <p className="mt-1 text-[10.5px] leading-relaxed text-ink-200">{item.answer}</p>
                          </div>
                        )}
                        {tab !== "confirmed" && (
                          <button
                            type="button"
                            onClick={() => copyOne(item)}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-white/[0.07] bg-white/[0.03] px-2 py-1 text-[9px] font-medium text-ink-300 transition hover:border-accent-violet/25 hover:text-white"
                          >
                            <Copy className="h-2.5 w-2.5" />
                            Copy question
                          </button>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-white/[0.055] px-4 py-2.5">
        <p className="text-[9px] text-ink-500">
          {openCount > 0
            ? "Client answers auto-confirm these rows."
            : "Every extracted variable is settled."}
        </p>
        <span className="font-mono text-[8.5px] uppercase tracking-[0.12em] text-ink-600">
          {String(analysis.model_used || analysis.model || analysis.engine || "structured")
            .split("/")
            .pop()}
          {analysis.fallback ? " · fallback" : ""}
        </span>
      </div>
    </Spotlight>
  );
}
