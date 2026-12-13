import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Clock3,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  PenLine,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { api } from "../lib/api";
import { BrandMark } from "../components/ui/Logo";
import GlowButton from "../components/ui/GlowButton";
import RadialGauge from "../components/ui/RadialGauge";
import { healthBand } from "../lib/health";
import { SEVERITY_STYLES } from "../lib/toxic";
import { cn, timeAgo } from "../lib/utils";

function DeltaPill({ delta }) {
  if (typeof delta !== "number") return null;
  return (
    <span
      className={cn(
        "rounded-md border px-1.5 py-px font-mono text-[9px]",
        delta > 0
          ? "border-accent-lime/25 bg-accent-lime/[0.07] text-accent-lime"
          : delta < 0
            ? "border-accent-rose/25 bg-accent-rose/[0.07] text-accent-rose"
            : "border-white/[0.08] bg-white/[0.03] text-ink-400"
      )}
    >
      {delta > 0 ? "+" : ""}
      {delta}
    </span>
  );
}

export default function ClientQA() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("structured");
  const [reply, setReply] = useState("");
  const [answers, setAnswers] = useState({});
  const [notes, setNotes] = useState("");
  const [preview, setPreview] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [formError, setFormError] = useState("");
  // Seconds left before submit re-enables after a 429 / 503 from the AI.
  const [coolDown, setCoolDown] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(false);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const response = await api.getQaBrief(token);
        setData(response);
        setError("");
      } catch (requestError) {
        if (!silent) setError(requestError.message || "This link is not available.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (coolDown <= 0) return undefined;
    const timer = window.setTimeout(
      () => setCoolDown((value) => (value > 0 ? value - 1 : 0)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [coolDown]);

  // The freelancer may open another round while the client has the tab open.
  useEffect(() => {
    const onFocus = () => load({ silent: true });
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const openItems = data?.open_items || [];
  const questions = data?.questions || [];
  const turns = data?.turns || [];
  const answeredQuestions = questions.filter((question) => question.answer);
  const total = data?.total_questions || 0;
  const answeredCount = data?.answered_count || 0;
  const progress = total ? Math.round((answeredCount / total) * 100) : 0;

  const score = result?.health_score ?? data?.health_score ?? null;
  const band = healthBand(score);
  const currentScore = preview?.current_score ?? score;
  const projectedScore = preview?.projected_score ?? null;
  const delta = preview?.score_delta ?? null;
  const pending = data?.pending_round;
  const locked = Boolean(data?.accepted);
  const resolvedPreview = preview?.resolved_preview || [];
  const newFlags = preview?.new_risk_flags || [];

  // One request body for both modes. Structured Form sends id -> answer pairs,
  // Quick Reply sends the paragraph, and either may add a note. The key is a
  // string, so the debounce runs once per real edit and never per render.
  const payloadKey = useMemo(() => {
    const cleaned = {};
    for (const item of openItems) {
      const value = String(answers[item.id] || "").trim();
      if (value) cleaned[item.id] = value;
    }
    return JSON.stringify(
      mode === "structured"
        ? { answers: cleaned, notes: notes.trim(), reply: "" }
        : { answers: {}, notes: notes.trim(), reply: reply.trim() }
    );
  }, [mode, answers, notes, reply, openItems]);

  // Live, read-only preview. 400ms debounce, zero LLM calls, zero writes.
  useEffect(() => {
    const body = JSON.parse(payloadKey);
    const filled = Object.keys(body.answers || {}).length > 0;
    const hasContent = filled || body.reply.length >= 3 || body.notes.length >= 3;
    if (!hasContent || data?.accepted) {
      setPreview(null);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .previewQaReply(token, body, controller.signal)
        .then((response) => setPreview(response))
        .catch(() => {});
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [payloadKey, token, data?.accepted]);

  const answeredNow = useMemo(
    () => openItems.filter((item) => String(answers[item.id] || "").trim()).length,
    [answers, openItems]
  );

  const canSubmit = useMemo(() => {
    if (submitting || locked || coolDown > 0) return false;
    const body = JSON.parse(payloadKey);
    return (
      Object.keys(body.answers || {}).length > 0 ||
      body.reply.length >= 3 ||
      body.notes.length >= 3
    );
  }, [payloadKey, submitting, locked, coolDown]);

  async function submit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    setFormError("");
    setSubmitting(true);
    try {
      const response = await api.submitQaTurn(token, JSON.parse(payloadKey));
      setResult(response);
      setReply("");
      setAnswers({});
      setNotes("");
      setPreview(null);
      const refreshed = await api.getQaBrief(token).catch(() => null);
      if (refreshed) setData(refreshed);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (requestError) {
      const status = requestError?.status;
      if (status === 429 || status === 503) {
        setDailyLimit(requestError.quotaScope === "day");
        setCoolDown(Number(requestError.retryAfter) || (status === 429 ? 20 : 10));
      } else {
        setFormError(requestError.message || "Could not send your reply.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center px-4 py-8">
        <div className="w-full max-w-[720px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BrandMark size={34} />
              <div className="space-y-1.5">
                <div className="shimmer h-3 w-24 rounded-full" />
                <div className="shimmer h-2 w-16 rounded-full" />
              </div>
            </div>
            <div className="shimmer h-7 w-28 rounded-full" />
          </div>
          <div className="shimmer mt-10 h-8 w-3/4 rounded-lg" />
          <div className="shimmer mt-3 h-3 w-2/3 rounded-full" />
          <div className="shimmer mt-8 h-[92px] w-full rounded-2xl" />
          <div className="mt-4 space-y-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="glass rounded-2xl p-5">
                <div className="shimmer h-3 w-24 rounded-full" />
                <div className="shimmer mt-3 h-3.5 w-2/3 rounded-full" />
                <div className="shimmer mt-3 h-20 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-dvh flex-col px-4">
        <header className="flex items-center justify-between py-6">
          <div className="flex items-center gap-2.5">
            <BrandMark size={34} />
            <div>
              <p className="text-[13px] font-semibold text-white">BriefReady</p>
              <p className="text-[8px] font-medium uppercase tracking-[0.18em] text-ink-400">
                Client scope portal
              </p>
            </div>
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center pb-20">
          <div className="glass w-full max-w-[440px] rounded-3xl p-7 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-accent-rose/20 bg-accent-rose/[0.06] text-accent-rose">
              <AlertTriangle className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-[22px] font-semibold tracking-[-0.03em] text-white">
              This link isn&apos;t active
            </h1>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-300">{error}</p>
            <p className="mt-3 text-[10.5px] leading-relaxed text-ink-500">
              Ask your freelancer to resend the Q&amp;A link. Links are unique to each project and
              never require a password.
            </p>
            <GlowButton variant="secondary" size="sm" icon={RefreshCw} onClick={load} className="mt-5">
              Try again
            </GlowButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh pb-12">
      {/* Live Scope-Delta Bar: current → projected, debounced, deterministic. */}
      <div className="sticky top-0 z-30 border-b border-white/[0.07] bg-ink-950/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[720px] flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5">
          <Activity className="h-3.5 w-3.5 shrink-0 text-accent-cyan" />
          <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-400">
            Scope Health
          </span>
          <span className={cn("num text-[13px] font-semibold", band.text)}>
            {currentScore ?? "—"}
          </span>
          {projectedScore !== null && projectedScore !== currentScore ? (
            <>
              <ArrowRight className="h-3 w-3 text-ink-500" />
              <span className="num text-[13px] font-semibold text-white">{projectedScore}</span>
              <DeltaPill delta={delta} />
              <span className="text-[9px] text-ink-500">live preview · not saved</span>
            </>
          ) : (
            <span className="text-[9px] text-ink-500">updates as you type</span>
          )}
          {newFlags.length > 0 ? (
            <span className="ml-auto rounded-full border border-accent-amber/25 bg-accent-amber/[0.07] px-2 py-0.5 text-[8.5px] font-medium text-accent-amber">
              {newFlags.length} new risk {newFlags.length === 1 ? "signal" : "signals"}
            </span>
          ) : null}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[720px] px-4">
        <header className="flex items-center justify-between gap-3 py-5 sm:py-7">
          <div className="flex items-center gap-2.5">
            <BrandMark size={36} />
            <div>
              <p className="text-[13px] font-semibold tracking-[-0.01em] text-white">BriefReady</p>
              <p className="text-[8px] font-medium uppercase tracking-[0.18em] text-ink-400">
                Client scope portal
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[9.5px] font-medium text-ink-300">
            <LockKeyhole className="h-3 w-3 text-accent-lime" />
            Secure · no login
          </span>
        </header>

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cyan/20 bg-accent-cyan/[0.06] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-accent-cyan">
              <Sparkles className="h-3 w-3" />
              Scope clarification
            </span>
            {turns.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[9px] text-ink-300">
                <MessageSquare className="h-3 w-3 text-accent-cyan" />
                {turns.length} {turns.length === 1 ? "exchange" : "exchanges"} saved
              </span>
            )}
          </div>
          <h1 className="mt-4 text-[30px] font-semibold leading-[1.08] tracking-[-0.045em] text-white sm:text-[38px]">
            A few questions
            <br />
            <span className="text-gradient">before we start.</span>
          </h1>
          <p className="mt-3 max-w-[560px] text-[12.5px] leading-relaxed text-ink-300">
            Answer one question at a time, or write one message that covers everything. Leave a
            question blank if you do not know yet — your replies are saved and the freelancer sees
            the scope score move.
          </p>
        </div>

        <div className="glass mt-6 rounded-2xl p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
              <Briefcase className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[8.5px] font-semibold uppercase tracking-[0.15em] text-ink-500">
                {data?.client_name ? `Prepared for ${data.client_name}` : "Your project"}
              </p>
              <h2 className="mt-1 truncate text-[14px] font-medium text-white">
                {data?.title || "Project brief"}
              </h2>
            </div>
            {score !== null && (
              <span
                className={cn(
                  "hidden shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-medium sm:inline-flex",
                  band.soft
                )}
              >
                Clarity {score}/100
              </span>
            )}
          </div>
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <span className="text-[9.5px] text-ink-400">
                {answeredCount} of {total} confirmed
              </span>
              <span className="font-mono text-[9px] text-ink-500">{progress}%</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${answeredCount ? Math.max(4, progress) : 0}%` }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-[linear-gradient(90deg,#8b7cff,#4fe3e8)]"
              />
            </div>
          </div>
        </div>

        {result ? (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-accent-lime/20 bg-accent-lime/[0.05] px-4 py-3"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent-lime" />
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-medium text-white">Reply delivered.</p>
              <p className="mt-0.5 text-[10.5px] leading-relaxed text-ink-300">
                {result.resolved?.length
                  ? `${result.resolved.length} ${result.resolved.length === 1 ? "item" : "items"} confirmed · `
                  : ""}
                Scope Health {result.previous_health_score} → {result.health_score} (
                {result.score_delta > 0 ? "+" : ""}
                {result.score_delta}). You can add more below.
              </p>
            </div>
            {result.previous_health_score !== null && (
              <RadialGauge
                value={result.health_score}
                tone={healthBand(result.health_score)}
                size={62}
                strokeWidth={5}
                label="Scope clarity"
              >
                <span className="num text-[15px] font-semibold text-white">{result.health_score}</span>
              </RadialGauge>
            )}
          </motion.div>
        ) : null}

        {pending ? (
          <div className="mt-4 rounded-2xl border border-accent-violet/25 bg-accent-violet/[0.06] px-4 py-3.5">
            <p className="flex items-center gap-1.5 text-[8.5px] font-semibold uppercase tracking-[0.14em] text-accent-violet">
              <MessageSquare className="h-3 w-3" />
              Your freelancer asked a follow-up
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-100">
              {String(pending.note || "").trim() ||
                "Please answer the open questions below — whatever you know right now."}
            </p>
            {pending.asked_at ? (
              <p className="mt-1 text-[9px] text-ink-500">asked {timeAgo(pending.asked_at)}</p>
            ) : null}
          </div>
        ) : null}

        {locked ? (
          <div className="glass mt-4 rounded-2xl p-5 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-accent-lime/25 bg-accent-lime/[0.07] text-accent-lime">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <h2 className="mt-3 text-[18px] font-semibold text-white">This scope is signed</h2>
            <p className="mx-auto mt-1.5 max-w-[380px] text-[11.5px] leading-relaxed text-ink-300">
              The Q&amp;A is closed because the contract is locked. Contact your freelancer for a
              change order.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 flex items-center gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-1">
              {[
                { id: "structured", label: "Structured form", icon: ListChecks },
                { id: "quick", label: "Quick reply", icon: PenLine },
              ].map((option) => {
                const Icon = option.icon;
                const active = mode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setMode(option.id)}
                    aria-pressed={active}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-medium transition",
                      active
                        ? "bg-white/[0.07] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.06)]"
                        : "text-ink-400 hover:text-ink-100"
                    )}
                  >
                    <Icon className={cn("h-3 w-3", active && "text-accent-cyan")} />
                    {option.label}
                  </button>
                );
              })}
            </div>

            {openItems.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">
                  {openItems.length} open {openItems.length === 1 ? "question" : "questions"}
                  {mode === "structured"
                    ? " · answer what you know, skip the rest"
                    : " · one reply can cover them all"}
                </p>
                {openItems.map((item, index) => {
                  const severity = SEVERITY_STYLES[item.severity] || SEVERITY_STYLES.high;
                  return (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(index * 0.04, 0.24), duration: 0.3 }}
                      className="glass rounded-2xl p-4"
                    >
                      <div className="flex items-start gap-3">
                        <span className="num mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] font-mono text-[10px] text-ink-300">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "rounded-full border px-1.5 py-0.5 text-[8px] font-medium",
                                severity.border,
                                severity.bg,
                                severity.text
                              )}
                            >
                              {severity.label} priority
                            </span>
                            {resolvedPreview.some((entry) => entry.id === item.id) ||
                            (mode === "structured" && String(answers[item.id] || "").trim()) ? (
                              <span className="inline-flex items-center gap-1 text-[8px] font-medium uppercase tracking-[0.1em] text-accent-lime">
                                <Check className="h-2.5 w-2.5" />
                                looks answered
                              </span>
                            ) : null}
                          </div>
                          <h3 className="mt-1.5 text-[12.5px] font-medium leading-snug text-white">
                            {item.label}
                          </h3>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-200">
                            {item.question}
                          </p>
                          {item.why ? (
                            <p className="mt-1 text-[10px] leading-relaxed text-ink-500">
                              <span className="font-medium text-ink-400">Why: </span>
                              {item.why}
                            </p>
                          ) : null}
                          {mode === "structured" ? (
                            <div className="mt-2.5">
                              <label htmlFor={`answer-${item.id}`} className="sr-only">
                                {item.label}
                              </label>
                              <textarea
                                id={`answer-${item.id}`}
                                value={answers[item.id] || ""}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setAnswers((current) => ({ ...current, [item.id]: value }));
                                  setFormError("");
                                }}
                                rows={2}
                                maxLength={2000}
                                disabled={submitting}
                                placeholder="Type your answer — leave blank if you do not know yet."
                                className="field min-h-[52px] w-full resize-y text-[12px] leading-relaxed"
                              />
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              <div className="glass mt-4 rounded-2xl p-5 text-center">
                <CheckCircle2 className="mx-auto h-5 w-5 text-accent-lime" />
                <p className="mt-2 text-[12px] font-medium text-white">Nothing left to clarify</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-ink-400">
                  You can still add a note below if something changes.
                </p>
              </div>
            )}

            {newFlags.length > 0 || (preview?.resolved_preview || []).length > 0 ? (
              <div className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                {preview.resolved_preview.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-accent-lime">
                      Resolves
                    </span>
                    {preview.resolved_preview.map((entry) => (
                      <span
                        key={entry.id}
                        className="rounded-md border border-accent-lime/20 bg-accent-lime/[0.05] px-1.5 py-px text-[8.5px] text-accent-lime"
                      >
                        {entry.label}
                      </span>
                    ))}
                  </div>
                ) : null}
                {newFlags.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <span className="text-[8.5px] font-semibold uppercase tracking-[0.1em] text-accent-rose">
                      New risk
                    </span>
                    {newFlags.map((flag) => (
                      <span
                        key={flag.id}
                        className="rounded-md border border-accent-rose/20 bg-accent-rose/[0.05] px-1.5 py-px text-[8.5px] text-accent-rose/90"
                      >
                        {flag.label}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <form onSubmit={submit} className="mt-4">
              <div className="glass rounded-2xl p-4">
                {mode === "structured" ? (
                  <>
                    <label
                      htmlFor="client-notes"
                      className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-300"
                    >
                      Additional notes / counter-proposal
                      <span className="font-normal normal-case tracking-normal text-ink-500">
                        optional
                      </span>
                    </label>
                    <textarea
                      id="client-notes"
                      value={notes}
                      onChange={(event) => {
                        setNotes(event.target.value);
                        setFormError("");
                      }}
                      rows={3}
                      maxLength={2000}
                      disabled={submitting}
                      placeholder="Anything else we should know, or a counter-proposal on price, timeline or scope."
                      className="field mt-2 min-h-[76px] w-full resize-y text-[12.5px] leading-relaxed"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[9px] text-ink-500">
                      <span>
                        {answeredNow} of {openItems.length} answered
                      </span>
                      <span className="text-ink-600">·</span>
                      <span>Blank answers are fine.</span>
                      <span className="ml-auto font-mono uppercase tracking-[0.1em]">
                        {preview ? "preview ready" : "saved on send"}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <label
                      htmlFor="client-reply"
                      className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-300"
                    >
                      Your reply
                    </label>
                    <textarea
                      id="client-reply"
                      value={reply}
                      onChange={(event) => {
                        setReply(event.target.value);
                        setFormError("");
                      }}
                      rows={5}
                      maxLength={4000}
                      disabled={submitting}
                      placeholder="Example: The budget is $18,000 in total — 50% upfront and 50% on delivery. Launch must be 15 March. Two revision rounds are included; extra rounds are billed hourly. We own hosting and the domain."
                      className="field mt-2 min-h-[128px] w-full resize-y text-[13px] leading-relaxed"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[9px] text-ink-500">
                      <span>{reply.trim() ? reply.trim().split(/\s+/).length : 0} words</span>
                      <span className="text-ink-600">·</span>
                      <span>One message can answer every question.</span>
                      <span className="ml-auto font-mono uppercase tracking-[0.1em]">
                        {preview ? "preview ready" : "saved on send"}
                      </span>
                    </div>
                    <label
                      htmlFor="client-notes-quick"
                      className="mt-3 block text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-300"
                    >
                      Additional notes / counter-proposal{" "}
                      <span className="font-normal normal-case tracking-normal text-ink-500">
                        optional
                      </span>
                    </label>
                    <textarea
                      id="client-notes-quick"
                      value={notes}
                      onChange={(event) => {
                        setNotes(event.target.value);
                        setFormError("");
                      }}
                      rows={2}
                      maxLength={2000}
                      disabled={submitting}
                      placeholder="Optional context, or a counter-proposal on price or timeline."
                      className="field mt-2 min-h-[64px] w-full resize-y text-[12.5px] leading-relaxed"
                    />
                  </>
                )}
              </div>

              <div className="sticky bottom-3 z-20 mt-3">
                <div className="glass-deep rounded-2xl border border-white/[0.09] p-3 shadow-[0_30px_80px_-30px_rgba(0,0,0,1)]">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-medium text-ink-200">
                        {openItems.length
                          ? `${openItems.length} open ${openItems.length === 1 ? "item" : "items"}`
                          : "No open items"}
                      </p>
                      <p className="mt-0.5 text-[9px] leading-relaxed text-ink-500">
                        {mode === "structured"
                          ? "Only the questions you answer are saved."
                          : "Your reply goes straight to the project owner."}
                      </p>
                    </div>
                    <GlowButton type="submit" size="md" loading={submitting} icon={Send} disabled={!canSubmit}>
                      {dailyLimit && coolDown > 0
                        ? "Daily limit reached"
                        : coolDown > 0
                        ? `Retry in ${coolDown}s`
                        : mode === "structured"
                          ? "Send answers"
                          : "Send reply"}
                    </GlowButton>
                  </div>
                  {coolDown > 0 ? (
                    <p className="mt-2 text-[10.5px] leading-relaxed text-accent-rose">
                      {dailyLimit
                        ? "Daily AI request limit reached — please try again later."
                        : `Too many requests — please try again in ${coolDown}s.`}
                    </p>
                  ) : formError ? (
                    <p className="mt-2 text-[10.5px] leading-relaxed text-accent-rose">{formError}</p>
                  ) : null}
                </div>
              </div>
            </form>
          </>
        )}

        {answeredQuestions.length > 0 ? (
          <div className="mt-6">
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">
              Already confirmed
            </p>
            <div className="mt-2 space-y-1.5">
              {answeredQuestions.map((question) => (
                <div
                  key={question.id}
                  className="rounded-xl border border-accent-lime/15 bg-accent-lime/[0.04] px-3 py-2.5"
                >
                  <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-white">
                    <CheckCircle2 className="h-3 w-3 text-accent-lime" />
                    {question.label}
                  </p>
                  <p className="mt-1 line-clamp-3 text-[10.5px] leading-relaxed text-ink-300">
                    {question.answer}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {turns.length > 0 ? (
          <div className="mt-6">
            <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">
              Conversation history
            </p>
            <div className="mt-2 space-y-1.5">
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={cn(
                    "rounded-xl border px-3 py-2.5",
                    turn.actor === "client"
                      ? "border-white/[0.07] bg-white/[0.02]"
                      : "border-accent-violet/20 bg-accent-violet/[0.05]"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-full border px-1.5 py-px text-[8px] font-semibold uppercase tracking-[0.08em]",
                        turn.actor === "client"
                          ? "border-accent-cyan/25 bg-accent-cyan/[0.07] text-accent-cyan"
                          : "border-accent-violet/25 bg-accent-violet/[0.08] text-accent-violet"
                      )}
                    >
                      {turn.actor === "client" ? "You" : "Freelancer"}
                    </span>
                    <span className="font-mono text-[8.5px] text-ink-500">
                      {typeof turn.score_before === "number"
                        ? `${turn.score_before} → ${turn.score_after}`
                        : ""}
                    </span>
                    <DeltaPill delta={turn.score_delta} />
                    <span className="ml-auto font-mono text-[8px] text-ink-600">
                      {timeAgo(turn.created_at)}
                    </span>
                  </div>
                  {turn.reply ? (
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-200">{turn.reply}</p>
                  ) : null}
                  {turn.note ? (
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-100">{turn.note}</p>
                  ) : null}
                  {(turn.resolved || []).length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {turn.resolved.map((item) => (
                        <span
                          key={item.id || item.label}
                          className="rounded border border-accent-lime/20 bg-accent-lime/[0.05] px-1.5 py-px text-[8.5px] text-accent-lime"
                        >
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {(turn.concessions || []).length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {turn.concessions.map((item, index) => (
                        <span
                          key={`${item.label}-${index}`}
                          className="rounded border border-accent-rose/20 bg-accent-rose/[0.05] px-1.5 py-px text-[8.5px] text-accent-rose/90"
                        >
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <footer className="mt-8 flex flex-col items-center gap-1.5 text-center">
          <p className="flex items-center gap-1.5 text-[9px] uppercase tracking-[0.16em] text-ink-600">
            <ShieldCheck className="h-3 w-3" />
            Powered by BriefReady
          </p>
          <p className="flex items-center gap-1.5 text-[9.5px] text-ink-500">
            <Clock3 className="h-3 w-3" />
            This private link is unique to your project and needs no account.
          </p>
        </footer>
      </div>
    </div>
  );
}
