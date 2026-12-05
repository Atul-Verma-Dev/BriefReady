import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Clock3,
  LockKeyhole,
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

export default function ClientQA() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState({});
  const [view, setView] = useState("form");
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.getPublicBrief(token);
      setData(response);
      setAnswers(
        Object.fromEntries((response.questions || []).map((question) => [question.id, question.answer || ""]))
      );
      setView(response.already_submitted ? "success" : "form");
    } catch (requestError) {
      setError(requestError.message || "This link is not available.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const questions = data?.questions || [];
  const total = questions.length;
  const answeredCount = useMemo(
    () => Object.values(answers).filter((value) => value && value.trim().length > 0).length,
    [answers]
  );
  const progress = total ? Math.round((answeredCount / total) * 100) : 0;
  const score = result?.health_score ?? data?.health_score ?? null;
  const previousScore = result?.previous_health_score;
  const band = healthBand(score);

  async function submit(event) {
    event.preventDefault();
    setFormError("");
    const payload = {};
    Object.entries(answers).forEach(([key, value]) => {
      if (value && value.trim()) payload[key] = value.trim();
    });

    if (Object.keys(payload).length === 0) {
      setFormError("Answer at least one question so your freelancer can move forward.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await api.submitPublicAnswers(token, payload, null);
      setResult(response);
      setData((current) => ({
        ...current,
        health_score: response.health_score,
        answered_count: response.answered_count,
        submitted_at: response.submitted_at,
        already_submitted: true,
      }));
      setView("success");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (requestError) {
      setFormError(requestError.message || "Could not send your answers.");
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

  const showSuccess = view === "success";

  return (
    <div className="min-h-dvh px-4 pb-10">
      <div className="mx-auto w-full max-w-[720px]">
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

        {showSuccess ? (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="glass relative overflow-hidden rounded-3xl p-6 text-center sm:p-9"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-accent-lime/10 blur-3xl"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 -right-20 h-64 w-64 rounded-full bg-accent-violet/10 blur-3xl"
            />

            <motion.div
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 240, damping: 18, delay: 0.1 }}
              className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-accent-lime/30 bg-accent-lime/[0.09]"
            >
              <span className="absolute inset-0 animate-ping rounded-full border border-accent-lime/20" />
              <Check className="h-7 w-7 text-accent-lime" strokeWidth={2.5} />
            </motion.div>

            <span className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-accent-lime/20 bg-accent-lime/[0.06] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-accent-lime">
              <ShieldCheck className="h-3 w-3" />
              Answers delivered
            </span>
            <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-[-0.04em] text-white sm:text-[34px]">
              Scope clarified.
            </h1>
            <p className="mx-auto mt-2 max-w-[420px] text-[12.5px] leading-relaxed text-ink-300">
              Your answers went straight back to the{" "}
              <span className="text-white">{data?.title || "project"}</span> workspace. The
              freelancer can now finalise a defensible scope.
            </p>

            <div className="mt-6 flex flex-col items-center justify-center gap-5 sm:flex-row">
              {score !== null && (
                <RadialGauge value={score} tone={band} size={132} strokeWidth={8} label="Scope clarity">
                  <span className="num text-[32px] font-semibold leading-none text-white">{score}</span>
                  <span className="mt-1 text-[7px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                    clarity
                  </span>
                </RadialGauge>
              )}
              <div className="w-full max-w-[240px] space-y-2 text-left">
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5">
                  <p className="text-[8.5px] uppercase tracking-[0.12em] text-ink-500">
                    Clarity gained
                  </p>
                  <p className="num mt-0.5 text-[16px] font-semibold text-white">
                    {previousScore !== undefined && previousScore !== null ? (
                      <>
                        {previousScore} <span className="text-ink-500">→</span>{" "}
                        <span className="text-accent-lime">{score}</span>
                      </>
                    ) : (
                      <span className="text-accent-lime">{band.label}</span>
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5">
                    <p className="text-[8px] uppercase tracking-[0.1em] text-ink-500">Answers</p>
                    <p className="num mt-0.5 text-[15px] font-semibold text-white">
                      {result?.answered_count ?? data?.answered_count ?? answeredCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5">
                    <p className="text-[8px] uppercase tracking-[0.1em] text-ink-500">Confirmed</p>
                    <p className="num mt-0.5 text-[15px] font-semibold text-accent-lime">
                      {result?.confirmed_count ?? "—"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col items-center gap-3">
              <p className="flex items-center gap-1.5 text-[10px] text-ink-500">
                <Clock3 className="h-3 w-3" />
                Submitted {data?.submitted_at ? timeAgo(data.submitted_at) : "just now"} · you can
                close this tab
              </p>
              {total > 0 && (
                <button
                  type="button"
                  onClick={() => setView("form")}
                  className="text-[10.5px] font-medium text-accent-violet transition hover:text-white"
                >
                  Something changed? Update your answers
                </button>
              )}
            </div>
          </motion.div>
        ) : (
          <>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cyan/20 bg-accent-cyan/[0.06] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-accent-cyan">
                  <Sparkles className="h-3 w-3" />
                  Scope clarification
                </span>
                {data?.submitted_at && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[9px] text-ink-300">
                    <CheckCircle2 className="h-3 w-3 text-accent-lime" />
                    Previously answered · edit freely
                  </span>
                )}
              </div>
              <h1 className="mt-4 text-[30px] font-semibold leading-[1.08] tracking-[-0.045em] text-white sm:text-[38px]">
                A few questions
                <br />
                <span className="text-gradient">before we start.</span>
              </h1>
              <p className="mt-3 max-w-[560px] text-[12.5px] leading-relaxed text-ink-300">
                Your freelancer reviewed the brief and found gaps that could put the project at
                risk. Clear them up here — no account, no call, no back-and-forth.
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
                    {answeredCount} of {total} answered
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

            {total === 0 ? (
              <div className="glass mt-4 rounded-3xl p-8 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-accent-lime/25 bg-accent-lime/[0.07] text-accent-lime">
                  <CheckCircle2 className="h-6 w-6" />
                </span>
                <h2 className="mt-4 text-[22px] font-semibold tracking-[-0.03em] text-white">
                  Nothing left to clarify
                </h2>
                <p className="mx-auto mt-2 max-w-[380px] text-[12px] leading-relaxed text-ink-300">
                  This scope is already complete. Your freelancer has everything needed to start —
                  no further input is required.
                </p>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-4">
                <div className="space-y-3">
                  {questions.map((question, index) => {
                    const severity = SEVERITY_STYLES[question.severity] || SEVERITY_STYLES.high;
                    const isMissing = question.kind === "missing";
                    return (
                      <motion.div
                        key={question.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.05, 0.3), duration: 0.35 }}
                        className={cn(
                          "glass rounded-2xl p-4 transition duration-300 sm:p-5",
                          answers[question.id]?.trim() ? "border-accent-lime/15" : ""
                        )}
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
                              <span
                                className={cn(
                                  "rounded-full border px-1.5 py-0.5 text-[8px] font-medium",
                                  isMissing
                                    ? "border-accent-rose/20 bg-accent-rose/[0.05] text-accent-rose/90"
                                    : "border-accent-amber/20 bg-accent-amber/[0.05] text-accent-amber/90"
                                )}
                              >
                                {isMissing ? "Missing detail" : "Needs clarity"}
                              </span>
                              {answers[question.id]?.trim() && (
                                <span className="inline-flex items-center gap-1 text-[8px] font-medium uppercase tracking-[0.1em] text-accent-lime">
                                  <Check className="h-2.5 w-2.5" />
                                  answered
                                </span>
                              )}
                            </div>

                            <h3 className="mt-2 text-[13.5px] font-medium leading-snug text-white">
                              {question.label}
                            </h3>
                            <p className="mt-1 text-[12px] leading-relaxed text-ink-200">
                              {question.question}
                            </p>
                            {question.why && (
                              <p className="mt-1.5 text-[10px] leading-relaxed text-ink-500">
                                <span className="font-medium text-ink-400">Why it matters: </span>
                                {question.why}
                              </p>
                            )}

                            <textarea
                              value={answers[question.id] || ""}
                              onChange={(event) => {
                                setAnswers((current) => ({
                                  ...current,
                                  [question.id]: event.target.value,
                                }));
                                setFormError("");
                              }}
                              rows={3}
                              maxLength={2000}
                              aria-label={question.question}
                              placeholder="Type your answer here…"
                              className="field mt-3 min-h-[86px] resize-y text-[13px] leading-relaxed"
                            />
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>

                <div className="sticky bottom-3 z-20 mt-4">
                  <div className="glass-deep rounded-2xl border border-white/[0.09] p-3 shadow-[0_30px_80px_-30px_rgba(0,0,0,1)]">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-medium text-ink-200">
                          {answeredCount} of {total} answered
                        </p>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full bg-[linear-gradient(90deg,#8b7cff,#4fe3e8)] transition-all duration-500"
                            style={{ width: `${answeredCount ? Math.max(4, progress) : 0}%` }}
                          />
                        </div>
                      </div>
                      <GlowButton
                        type="submit"
                        size="md"
                        loading={submitting}
                        icon={Send}
                        disabled={answeredCount === 0}
                      >
                        Send answers
                      </GlowButton>
                    </div>
                    {formError && (
                      <p className="mt-2 text-[10.5px] leading-relaxed text-accent-rose">{formError}</p>
                    )}
                    <p className="mt-1.5 text-[8.5px] leading-relaxed text-ink-500">
                      Answers go directly to the project owner. Answer what you can — you can update
                      them later with this same link.
                    </p>
                  </div>
                </div>
              </form>
            )}
          </>
        )}

        <footer className="mt-8 flex flex-col items-center gap-1.5 text-center">
          <p className="flex items-center gap-1.5 text-[9px] uppercase tracking-[0.16em] text-ink-600">
            <ShieldCheck className="h-3 w-3" />
            Powered by BriefReady
          </p>
          <p className="text-[9.5px] text-ink-500">
            This private link is unique to your project. Answers sync to the freelancer&apos;s
            workspace in real time.
          </p>
        </footer>
      </div>
    </div>
  );
}
