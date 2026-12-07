import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Clock3,
  Database,
  Gauge,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import Logo from "../components/ui/Logo";
import GlowButton from "../components/ui/GlowButton";
import { api } from "../lib/api";
import { cn, formatDayKey, timeAgo } from "../lib/utils";

// Only engines this product actually ships may reach the ledger, so stale or
// hand-written telemetry rows can never render as an inference model.
const ALLOWED_ENGINES = new Set(["openai/gpt-oss-20b", "gemini-3.5-flash-lite"]);

function ms(value) {
  if (value === null || value === undefined) return "—";
  return `${Math.round(value)} ms`;
}

function pct(value) {
  if (value === null || value === undefined) return "—";
  return `${value}%`;
}

function Metric({ label, value, note, icon: Icon, tone }) {
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl border", tone)}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="rounded-md border border-white/[0.07] bg-white/[0.025] px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-[0.14em] text-ink-400">
          live
        </span>
      </div>
      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">
        {label}
      </p>
      <p className="num mt-2 text-[34px] font-semibold leading-none text-white">{value}</p>
      {note && <p className="mt-2.5 text-[10.5px] leading-relaxed text-ink-500">{note}</p>}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="glass rounded-2xl p-5">
          <div className="shimmer h-10 w-10 rounded-xl" />
          <div className="shimmer mt-6 h-2.5 w-28 rounded-full" />
          <div className="shimmer mt-3 h-9 w-24 rounded-lg" />
          <div className="shimmer mt-3 h-2.5 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

export default function SystemStatus() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [syncedAt, setSyncedAt] = useState(null);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const response = await api.telemetry();
      setData(response);
      setSyncedAt(new Date());
      setError("");
    } catch (requestError) {
      setError(requestError.message || "Could not load platform telemetry.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") load({ silent: true });
    }, 15000);
    return () => clearInterval(interval);
  }, [load]);

  const ledger = useMemo(() => {
    const pipelines = (data?.pipelines || []).filter((row) =>
      ALLOWED_ENGINES.has(row.model)
    );
    const known = new Set(pipelines.map((row) => row.model));
    const extras = (data?.models || []).filter(
      (row) => ALLOWED_ENGINES.has(row.model) && !known.has(row.model)
    );
    return { pipelines, extras };
  }, [data]);
  const ledgerEmpty =
    ledger.pipelines.every((row) => !row.runs) && ledger.extras.length === 0;

  const trend = data?.trend || [];
  const trendMax = useMemo(
    () => Math.max(1, ...trend.map((point) => Number(point.analyses) || 0)),
    [trend]
  );
  const healthy = !error;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-white/[0.055] bg-ink-950/75 backdrop-blur-2xl">
        <div className="mx-auto flex h-[70px] max-w-[1240px] items-center gap-3 px-4 sm:px-6">
          <Logo to="/" />
          <span className="hidden rounded-full border border-white/[0.07] bg-white/[0.025] px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-400 sm:inline">
            system telemetry
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/dashboard" className="hidden sm:block">
              <GlowButton variant="secondary" size="sm" icon={ArrowLeft}>
                Workspace
              </GlowButton>
            </Link>
            <GlowButton
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              loading={refreshing}
              onClick={() => load({ silent: true })}
            >
              Refresh
            </GlowButton>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1240px] px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-lime/20 bg-accent-lime/[0.05] px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-accent-lime/90">
              <span className={cn("status-dot", healthy ? "bg-accent-lime" : "bg-accent-rose")} />
              {healthy ? "All engines reporting" : "Telemetry degraded"}
            </span>
            <h1 className="mt-4 max-w-[620px] text-[36px] font-semibold leading-[1.02] tracking-[-0.05em] text-white sm:text-[46px]">
              System telemetry
            </h1>
            <p className="mt-3 max-w-[560px] text-[13px] leading-relaxed text-ink-300">
              Read-only platform metrics. No client briefs, emails or project content are exposed
              here — only extraction performance and schema safety.
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-500">
              last sync
            </p>
            <p className="mt-1 text-[11.5px] text-ink-300">
              {syncedAt ? timeAgo(syncedAt.toISOString()) : "connecting…"}
            </p>
            {data?.last_analysis_at && (
              <p className="mt-0.5 text-[10px] text-ink-500">
                last extraction {timeAgo(data.last_analysis_at)}
              </p>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-accent-rose/20 bg-accent-rose/[0.05] px-4 py-3 sm:flex-row sm:items-center">
            <TriangleAlert className="h-4 w-4 shrink-0 text-accent-rose" />
            <p className="flex-1 text-[11.5px] leading-relaxed text-ink-200">{error}</p>
            <GlowButton variant="secondary" size="sm" icon={RefreshCw} onClick={() => load()}>
              Retry
            </GlowButton>
          </div>
        )}

        <div className="mt-8">
          {loading ? (
            <Skeleton />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric
                icon={BrainCircuit}
                label="Briefs processed"
                value={data?.total_briefs ?? 0}
                note={`${data?.total_analyses ?? 0} extractions recorded across this workspace store.`}
                tone="border-accent-violet/20 bg-accent-violet/[0.08] text-accent-violet"
              />
              <Metric
                icon={Clock3}
                label="Avg GPT-OSS-20B latency"
                value={ms(data?.avg_latency_ms)}
                note={
                  data?.p95_latency_ms
                    ? `p95 ${ms(data.p95_latency_ms)} · ${data?.primary_runs ?? 0} runs on the primary model.`
                    : "No primary-model runs recorded yet; local fallback timing is excluded."
                }
                tone="border-accent-cyan/20 bg-accent-cyan/[0.08] text-accent-cyan"
              />
              <Metric
                icon={ShieldCheck}
                label="Hallucination catch rate"
                value={pct(data?.hallucination_catch_rate)}
                note={`${data?.validation_failures ?? 0} Pydantic validation failures were rejected before reaching the UI.`}
                tone="border-accent-lime/20 bg-accent-lime/[0.08] text-accent-lime"
              />
              <Metric
                icon={Gauge}
                label="Schema pass rate"
                value={pct(data?.primary_success_rate)}
                note={`${data?.repaired_responses ?? 0} response(s) recovered after a single repair pass.`}
                tone="border-accent-amber/20 bg-accent-amber/[0.08] text-accent-amber"
              />
            </div>
          )}
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          <div className="glass rounded-2xl p-5 lg:col-span-7">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="label-caps">Extraction volume</p>
                <h2 className="mt-1 text-[14px] font-medium text-white">Last seven days</h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.03] px-2 py-1 font-mono text-[8.5px] uppercase tracking-[0.12em] text-ink-400">
                <Activity className="h-2.5 w-2.5" />
                rolling
              </span>
            </div>

            <div className="mt-6 flex h-[190px] items-end gap-2 sm:gap-3">
              {trend.map((point) => {
                const height = Math.round((Number(point.analyses) / trendMax) * 100);
                return (
                  <div key={point.date} className="group flex h-full flex-1 flex-col justify-end gap-1.5">
                    <span className="text-center font-mono text-[9px] text-ink-400 opacity-0 transition group-hover:opacity-100">
                      {point.analyses}
                    </span>
                    <div className="relative flex-1 overflow-hidden rounded-t-md bg-white/[0.035]">
                      <div
                        className="absolute inset-x-0 bottom-0 rounded-t-md bg-[linear-gradient(180deg,rgba(139,124,255,.95),rgba(79,227,232,.45))] transition-all duration-700"
                        style={{ height: `${Math.max(point.analyses ? 6 : 0, height)}%` }}
                      />
                      {point.failures > 0 && (
                        <div
                          className="absolute inset-x-0 bottom-0 rounded-t-md bg-accent-rose/70"
                          style={{ height: `${Math.max(3, Math.round((point.failures / trendMax) * 100))}%` }}
                        />
                      )}
                    </div>
                    <span className="text-center font-mono text-[8px] text-ink-500">
                      {formatDayKey(point.date)}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-white/[0.055] pt-3 text-[9.5px] text-ink-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-accent-violet" />
                successful extractions
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-accent-rose" />
                validation failures caught
              </span>
            </div>
          </div>

          <div className="glass rounded-2xl p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="label-caps">Inference engines</p>
                <h2 className="mt-1 text-[14px] font-medium text-white">Model ledger</h2>
              </div>
              <Database className="h-4 w-4 text-ink-500" />
            </div>

            <div className="mt-4 space-y-1">
              {ledgerEmpty ? (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-6 text-center text-[11px] text-ink-400">
                  No extraction runs recorded yet. Analyze a brief to populate the ledger.
                </p>
              ) : (
                ledger.pipelines.map((row) => (
                  <div
                    key={`${row.role}-${row.model}`}
                    className="flex items-center gap-3 rounded-xl border border-white/[0.055] bg-white/[0.02] px-3 py-2.5"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-ink-300">
                      {row.role === "Primary" ? (
                        <BrainCircuit className="h-3.5 w-3.5 text-accent-violet" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-accent-amber" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate font-mono text-[10.5px] text-ink-100">
                        <span className="rounded border border-white/[0.08] px-1 py-px font-sans text-[8px] uppercase tracking-[0.1em] text-ink-400">
                          {row.role}
                        </span>
                        <span className="truncate">{row.model}</span>
                      </p>
                      <p className="mt-0.5 text-[9.5px] text-ink-500">
                        {row.engine === "groq" ? "Groq · " : "Gemini · "}
                        {row.runs} run{row.runs === 1 ? "" : "s"} · {ms(row.avg_latency_ms)} avg
                      </p>
                    </div>
                    {row.failures > 0 ? (
                      <span className="rounded-md border border-accent-rose/20 bg-accent-rose/[0.07] px-1.5 py-0.5 font-mono text-[8.5px] text-accent-rose">
                        {row.failures} caught
                      </span>
                    ) : (
                      <span className="rounded-md border border-accent-lime/20 bg-accent-lime/[0.06] px-1.5 py-0.5 font-mono text-[8.5px] text-accent-lime/90">
                        clean
                      </span>
                    )}
                  </div>
                ))
              )}

              {ledger.extras.map((row) => (
                <div
                  key={row.model}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.055] bg-white/[0.02] px-3 py-2.5"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-ink-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[10.5px] text-ink-100">{row.model}</p>
                    <p className="mt-0.5 text-[9.5px] text-ink-500">
                      {row.runs} run{row.runs === 1 ? "" : "s"} · {ms(row.avg_latency_ms)} avg
                    </p>
                  </div>
                  {row.failures > 0 ? (
                    <span className="rounded-md border border-accent-rose/20 bg-accent-rose/[0.07] px-1.5 py-0.5 font-mono text-[8.5px] text-accent-rose">
                      {row.failures} caught
                    </span>
                  ) : (
                    <span className="rounded-md border border-accent-lime/20 bg-accent-lime/[0.06] px-1.5 py-0.5 font-mono text-[8.5px] text-accent-lime/90">
                      clean
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                <p className="text-[8.5px] uppercase tracking-[0.14em] text-ink-500">
                  Primary runs
                </p>
                <p className="num mt-1 text-[16px] font-semibold text-accent-violet">
                  {data?.primary_runs ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                <p className="text-[8.5px] uppercase tracking-[0.14em] text-ink-500">
                  Gemini fallbacks
                </p>
                <p className="num mt-1 text-[16px] font-semibold text-accent-amber">
                  {data?.gemini_runs ?? 0}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="glass mt-4 flex flex-col gap-3 rounded-2xl p-5 sm:flex-row sm:items-center">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent-cyan/20 bg-accent-cyan/[0.06] text-accent-cyan">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-white">Strict schema, safe fallbacks</p>
            <p className="mt-1 text-[10.5px] leading-relaxed text-ink-400">
              Every model response is validated with Pydantic before it reaches a workspace. A
              response that breaks the schema is logged here and replaced by the deterministic
              deterministic rules engine, so the UI never receives markdown or partial JSON.
            </p>
          </div>
          <Link
            to="/"
            className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-accent-violet transition hover:text-white"
          >
            Back to site
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>

        {refreshing && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-[10px] text-ink-500">
            <Loader2 className="h-3 w-3 animate-spin" />
            refreshing telemetry
          </p>
        )}
      </div>
    </div>
  );
}
