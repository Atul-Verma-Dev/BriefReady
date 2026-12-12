import { motion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
  Zap,
} from "lucide-react";
import GlowButton, { buttonStyles } from "./ui/GlowButton";
import { cn } from "../lib/utils";
import { isLocalOrigin } from "../lib/clientLink";
import { healthBand } from "../lib/health";

export default function RiskUltimatum({
  project,
  analysis,
  magicUrl,
  generating = false,
  accepting = false,
  copied = false,
  onGenerate,
  onCopy,
  onAccept,
  onDecline,
  onReopen,
  reopening = false,
}) {
  const missing = analysis?.missing || [];
  const unclear = analysis?.unclear || [];
  const risks = analysis?.risk_flags || [];
  const score = typeof analysis?.health_score === "number" ? analysis.health_score : null;
  const band = healthBand(score);
  const accepted = project?.status === "accepted";
  const declined = project?.status === "declined";
  // The 65 line is the same on both sides: green when nothing blocks, amber
  // (override path) otherwise. A critical pillar keeps it closed at any score.
  const openCritical = Boolean(analysis?.open_critical);
  const ready =
    Boolean(analysis) && missing.length === 0 && !openCritical && (score ?? 0) >= 65;
  const answered = analysis?.newly_confirmed?.length || 0;
  const risky = !ready;
  const verdict = analysis?.verdict_live || analysis?.verdict;

  const tone = declined
    ? {
        shell: "border-white/[0.09] bg-[linear-gradient(158deg,rgba(255,255,255,0.03),rgba(9,12,20,0.92)_60%)]",
        glow: "rgba(255,255,255,.08)",
        icon: "border-white/[0.12] bg-white/[0.05] text-ink-300",
        badge: "border-white/[0.1] bg-white/[0.04] text-ink-300",
        dot: "bg-ink-400",
      }
    : accepted || ready
    ? {
        shell: "border-accent-lime/20 bg-[linear-gradient(158deg,rgba(198,246,166,0.085),rgba(9,12,20,0.9)_58%)]",
        glow: "rgba(198,246,166,.18)",
        icon: "border-accent-lime/25 bg-accent-lime/[0.09] text-accent-lime",
        badge: "border-accent-lime/25 bg-accent-lime/[0.08] text-accent-lime",
        dot: "bg-accent-lime",
      }
    : analysis
      ? band.key === "rose"
        ? {
            shell: "border-accent-rose/22 bg-[linear-gradient(158deg,rgba(255,110,138,0.10),rgba(9,12,20,0.92)_60%)]",
            glow: "rgba(255,110,138,.16)",
            icon: "border-accent-rose/25 bg-accent-rose/[0.09] text-accent-rose",
            badge: "border-accent-rose/25 bg-accent-rose/[0.08] text-accent-rose",
            dot: "bg-accent-rose",
          }
        : {
            shell: "border-accent-amber/22 bg-[linear-gradient(158deg,rgba(255,190,122,0.09),rgba(9,12,20,0.92)_60%)]",
            glow: "rgba(255,190,122,.14)",
            icon: "border-accent-amber/25 bg-accent-amber/[0.09] text-accent-amber",
            badge: "border-accent-amber/25 bg-accent-amber/[0.08] text-accent-amber",
            dot: "bg-accent-amber",
          }
      : {
          shell: "border-accent-violet/20 bg-[linear-gradient(158deg,rgba(139,124,255,0.09),rgba(9,12,20,0.92)_60%)]",
          glow: "rgba(139,124,255,.15)",
          icon: "border-accent-violet/25 bg-accent-violet/[0.09] text-accent-violet",
          badge: "border-white/[0.1] bg-white/[0.04] text-ink-300",
          dot: "bg-ink-400",
        };

  const headline = accepted
    ? "Scope accepted. You're protected."
    : declined
      ? "Brief declined. Reopen it to keep working."
      : !analysis
        ? "Price the risk before you reply."
        : ready
          ? "This scope can be signed."
          : missing.length > 0
            ? `${missing.length} unpriced ${missing.length === 1 ? "variable" : "variables"} still open.`
            : `${unclear.length} open ${unclear.length === 1 ? "question" : "questions"} still unpriced.`;

  return (
    <section
      className={cn(
        "noise relative overflow-hidden rounded-2xl border p-4 sm:p-5",
        tone.shell
      )}
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full blur-3xl"
        style={{ background: tone.glow }}
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />

      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className={cn("flex h-8 w-8 items-center justify-center rounded-[10px] border", tone.icon)}>
              {accepted || ready ? <ShieldCheck className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
            </span>
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.17em] text-ink-300">
              Risk ultimatum
            </span>
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[8.5px] font-semibold uppercase tracking-[0.1em]",
              tone.badge
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot, !accepted && !ready && "animate-pulse")} />
            {declined
              ? "Declined"
              : accepted || ready
                ? "Sign-off clear"
                : analysis
                  ? "Unpriced risk"
                  : "Unpriced"}
          </span>
        </div>

        <h3 className="mt-3.5 text-[18px] font-semibold leading-[1.2] tracking-[-0.025em] text-white sm:text-[20px]">
          {headline}
        </h3>

        {verdict ? (
          <p className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-ink-300">
            &ldquo;{verdict}&rdquo;
          </p>
        ) : (
          <p className="mt-2 text-[11px] leading-relaxed text-ink-300">
            Extract the scope first. The client Q&amp;A link unlocks once the missing variables are priced.
          </p>
        )}

        {answered > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-3 flex items-start gap-2 rounded-xl border border-accent-lime/20 bg-accent-lime/[0.06] px-2.5 py-2"
          >
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-lime" />
            <p className="text-[10px] leading-relaxed text-accent-lime/90">
              {answered} client {answered === 1 ? "answer" : "answers"} merged into confirmed scope.
              Health recalculated automatically.
            </p>
          </motion.div>
        )}

        {risks.length > 0 && !accepted && !declined && (
          <div className="mt-3.5 space-y-1.5">
            {risks.slice(0, 3).map((risk) => (
              <div key={risk} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-accent-rose/75" />
                <p className="text-[10.5px] leading-snug text-ink-200">{risk}</p>
              </div>
            ))}
            {risks.length > 3 && (
              <p className="pl-5 text-[9.5px] text-ink-500">+{risks.length - 3} more risk signals</p>
            )}
          </div>
        )}

        <div className="mt-4">
          {accepted ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 rounded-xl border border-accent-lime/20 bg-accent-lime/[0.06] px-3 py-2.5">
                <LockKeyhole className="h-3.5 w-3.5 shrink-0 text-accent-lime" />
                <p className="text-[10.5px] leading-relaxed text-accent-lime/90">
                  Scope locked{project?.client_submitted_at ? " after client clarification" : ""}. This
                  brief is now protected against scope creep.
                </p>
              </div>
              <button
                type="button"
                onClick={onReopen}
                disabled={reopening}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] text-[10.5px] font-medium text-ink-300 transition hover:border-white/[0.16] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {reopening ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Reopen brief
              </button>
            </div>
          ) : declined ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 py-2.5">
                <Archive className="h-3.5 w-3.5 shrink-0 text-ink-300" />
                <p className="text-[10.5px] leading-relaxed text-ink-300">
                  Brief declined and archived. Nothing was deleted — reopen it to review the
                  scope again.
                </p>
              </div>
              <button
                type="button"
                onClick={onReopen}
                disabled={reopening}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-accent-violet/25 bg-accent-violet/[0.08] text-[10.5px] font-medium text-accent-violet transition hover:bg-accent-violet/[0.14] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {reopening ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Reopen brief
              </button>
            </div>
          ) : magicUrl ? (
            <div>
              <div className="flex items-center justify-between">
                <span className="label-caps text-accent-cyan/80">Client portal live</span>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[8.5px] text-ink-300">
                  No login
                </span>
              </div>
              <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-white/[0.09] bg-ink-950/65 p-1.5 pl-2.5">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-accent-cyan" />
                <input
                  readOnly
                  value={magicUrl}
                  onFocus={(event) => event.target.select()}
                  aria-label="Client magic Q&A link"
                  className="min-w-0 flex-1 truncate bg-transparent font-mono text-[10px] text-ink-200 outline-none"
                />
                <button
                  type="button"
                  onClick={onCopy}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.055] px-2 text-[10px] font-medium text-white transition hover:border-accent-violet/30"
                >
                  {copied ? <Check className="h-3 w-3 text-accent-lime" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              {/* Acceptance lives only in the "Your call" bar below, so the
                  portal widget cannot sign the scope a second time. */}
              <div className="mt-2">
                <a
                  href={magicUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={buttonStyles("secondary", "sm", "w-full")}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Preview as client
                </a>
              </div>
              {isLocalOrigin() ? (
                <p className="mt-2 flex items-start gap-1.5 text-[9.5px] leading-relaxed text-accent-amber/85">
                  <AlertTriangle className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                  Local URL only — set VITE_PUBLIC_APP_URL to a public address before sending it.
                </p>
              ) : (
                <p className="mt-2 flex items-center gap-1.5 text-[9.5px] leading-relaxed text-ink-500">
                  <Zap className="h-2.5 w-2.5 text-accent-amber/70" />
                  Answers merge into this notebook automatically.
                </p>
              )}
            </div>
          ) : ready ? (
            <GlowButton
              variant="secondary"
              size="md"
              icon={Sparkles}
              onClick={onGenerate}
              loading={generating}
              className="w-full"
            >
              Send Q&amp;A
            </GlowButton>
          ) : (
            <>
              <GlowButton
                size="lg"
                icon={Sparkles}
                loading={generating}
                disabled={!analysis}
                onClick={onGenerate}
                className="w-full shadow-[0_18px_50px_-16px_rgba(124,92,255,1)]"
              >
                Generate magic Q&amp;A link
              </GlowButton>
              <p className="mt-2 flex items-center justify-center gap-1.5 text-[9.5px] text-ink-500">
                <LockKeyhole className="h-2.5 w-2.5" />
                {analysis
                  ? `${unclear.length + missing.length} open variables · one secure client link`
                  : "Run the extraction to unlock the client link"}
              </p>
            </>
          )}
        </div>

        {!accepted && !declined && analysis && (
          <div className="mt-4 border-t border-white/[0.055] pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="label-caps">Your call</span>
              <span
                className={cn(
                  "text-[8.5px] font-semibold uppercase tracking-[0.12em]",
                  risky ? "text-red-400/80" : "text-emerald-400/80"
                )}
              >
                {risky
                  ? `${missing.length} unpriced ${missing.length === 1 ? "variable" : "variables"}`
                  : "fully priced"}
              </span>
            </div>

            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={onAccept}
                aria-busy={accepting}
                className={cn(
                  "group inline-flex h-10 items-center justify-center gap-2 rounded-xl border text-[12.5px] font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:scale-[.985]",
                  risky
                    ? "border-red-500/50 bg-red-500/10 text-red-500 hover:border-red-500/70 hover:bg-red-500/15 focus-visible:ring-red-500/40"
                    : "border-emerald-400/40 bg-emerald-500 text-white shadow-[0_16px_38px_-18px_rgba(16,185,129,.9)] hover:bg-emerald-400 focus-visible:ring-emerald-500/40",
                  accepting && "opacity-70"
                )}
              >
                {accepting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {risky ? "Accept anyway" : "Accept scope"}
              </button>

              <button
                type="button"
                onClick={onDecline}
                className={cn(
                  "group inline-flex h-10 items-center justify-center gap-2 rounded-xl border text-[12.5px] font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:scale-[.985]",
                  risky
                    ? "border-emerald-400/40 bg-emerald-500 text-white shadow-[0_16px_38px_-18px_rgba(16,185,129,.9)] hover:bg-emerald-400 focus-visible:ring-emerald-500/40"
                    : "border-red-500/25 bg-red-500/10 text-red-500 hover:border-red-500/40 hover:bg-red-500/[0.14] focus-visible:ring-red-500/40"
                )}
              >
                <XCircle className="h-3.5 w-3.5" />
                Decline
              </button>
            </div>

            <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[9.5px] leading-relaxed text-ink-500">
              {risky
                ? `Accepting absorbs ${missing.length + unclear.length} unpriced ${
                    missing.length + unclear.length === 1 ? "variable" : "variables"
                  } as your risk.`
                : "Nothing unpriced — accepting is instant, no confirmation."}
            </p>
          </div>
        )}

        {!accepted && !declined && (unclear.length > 0 || missing.length > 0) && (
          <div className="mt-3 flex items-center justify-between border-t border-white/[0.055] pt-2.5">
            <p className="text-[9px] text-ink-500">
              Open: {missing.length} missing · {unclear.length} unclear
            </p>
            <button
              type="button"
              onClick={onGenerate}
              disabled={!analysis || generating || Boolean(magicUrl)}
              className="inline-flex items-center gap-1 text-[9.5px] font-medium text-accent-violet transition hover:text-white disabled:cursor-not-allowed disabled:text-ink-600"
            >
              {magicUrl ? "Link active" : "Clarify now"}
              <ArrowUpRight className="h-2.5 w-2.5" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
