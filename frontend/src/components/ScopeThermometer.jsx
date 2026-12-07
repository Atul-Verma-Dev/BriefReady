import { Gauge, Loader2, Quote, Sparkles } from "lucide-react";
import Spotlight from "./ui/Spotlight";
import RadialGauge from "./ui/RadialGauge";
import { cn } from "../lib/utils";
import { healthBand } from "../lib/health";

/** "openai/gpt-oss-20b" -> "gpt-oss-20b" */
function shortModel(model) {
  const value = String(model || "").trim();
  return value.includes("/") ? value.split("/").pop() : value;
}

function engineMeta(analysis) {
  if (!analysis) {
    return { label: "Not parsed", className: "border-white/[0.08] bg-white/[0.03] text-ink-400" };
  }
  const model = shortModel(analysis.model_used || analysis.model);
  if (analysis.fallback || analysis.engine === "gemini") {
    return {
      label: `${model || "gemini-3.5-flash-lite"} · Fallback Model`,
      className: "border-accent-amber/25 bg-accent-amber/[0.07] text-accent-amber",
    };
  }
  if (analysis.engine === "groq") {
    return {
      label: model || "gpt-oss-20b",
      className: "border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet",
    };
  }
  if (analysis.engine === "heuristic") {
    // Deterministic rules engine, not a model: show the id the backend actually
    // reported instead of fabricating a model name for it.
    return {
      label: model || "rules",
      className: "border-accent-cyan/20 bg-accent-cyan/[0.06] text-accent-cyan",
    };
  }
  // The backend reported no engine: render the failure, never guess a model.
  return {
    label: "Extraction failed",
    className: "border-accent-rose/25 bg-accent-rose/[0.07] text-accent-rose",
  };
}

export default function ScopeThermometer({ analysis, analyzing = false }) {
  const score = typeof analysis?.health_score === "number" ? analysis.health_score : null;
  const band = healthBand(score);
  const confirmed = analysis?.confirmed?.length || 0;
  const unclear = analysis?.unclear?.length || 0;
  const missing = analysis?.missing?.length || 0;
  const answered = analysis?.newly_confirmed?.length || 0;
  const engine = engineMeta(analysis);

  return (
    <Spotlight className="glass relative rounded-2xl p-4 sm:p-5" glow="79,227,232" clip={false}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-cyan/20 bg-accent-cyan/[0.07] text-accent-cyan">
            <Gauge className="h-4 w-4" />
          </span>
          <div>
            <p className="label-caps">Scope health</p>
            <h2 className="mt-0.5 text-[13px] font-medium text-white">Risk thermometer</h2>
          </div>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[9px] font-medium",
            engine.className
          )}
        >
          {analyzing ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Sparkles className="h-2.5 w-2.5" />}
          {analyzing ? "Analyzing…" : engine.label}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:gap-4">
        <RadialGauge
          value={score ?? 0}
          tone={band}
          size={144}
          strokeWidth={8}
          label="Scope health"
          className={cn(analyzing && "animate-pulse-soft")}
        >
          <span className="num text-[36px] font-semibold leading-none text-white">
            {score === null ? "—" : score}
          </span>
          <span className="mt-1 text-[7.5px] font-semibold uppercase tracking-[0.18em] text-ink-400">
            of 100
          </span>
        </RadialGauge>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-full border px-2.5 py-1 text-[10px] font-medium", band.soft)}>
              {analysis ? band.label : "Unpriced"}
            </span>
            {answered > 0 && (
              <span className="rounded-full border border-accent-lime/20 bg-accent-lime/[0.07] px-2 py-1 text-[9px] font-medium text-accent-lime">
                +{answered} from client
              </span>
            )}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-ink-300">
            {analysis
              ? band.sentence
              : "Paste the brief and run the extraction. BriefReady prices ambiguity before it becomes unpaid work."}
          </p>
          {analysis?.summary && (
            <p className="mt-2.5 line-clamp-3 flex gap-1.5 text-[10px] leading-relaxed text-ink-400">
              <Quote className="mt-0.5 h-3 w-3 shrink-0 text-ink-500" />
              {analysis.summary}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-3 gap-1.5">
        {[
          { label: "Confirmed", value: confirmed, color: "text-accent-lime", dot: "bg-accent-lime" },
          { label: "Unclear", value: unclear, color: "text-accent-amber", dot: "bg-accent-amber" },
          { label: "Missing", value: missing, color: "text-accent-rose", dot: "bg-accent-rose" },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-white/[0.065] bg-white/[0.022] px-2.5 py-2"
          >
            <div className="flex items-center gap-1.5">
              <span className={cn("h-1.5 w-1.5 rounded-full", item.dot)} />
              <span className="text-[8.5px] font-medium uppercase tracking-[0.1em] text-ink-500">
                {item.label}
              </span>
            </div>
            <p className={cn("num mt-1 text-[18px] font-semibold leading-none", item.color)}>
              {item.value}
            </p>
          </div>
        ))}
      </div>
    </Spotlight>
  );
}
