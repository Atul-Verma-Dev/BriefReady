import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Fingerprint,
  Gauge,
  Layers,
  Link2,
  ListChecks,
  LockKeyhole,
  Menu,
  MessageSquare,
  PenLine,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import Logo from "../components/ui/Logo";
import GlowButton, { buttonStyles } from "../components/ui/GlowButton";
import Spotlight from "../components/ui/Spotlight";
import RadialGauge from "../components/ui/RadialGauge";
import { useAuth } from "../components/AuthProvider";
import { healthBand } from "../lib/health";
import { cn } from "../lib/utils";

const NAV_LINKS = [
  { label: "Product", href: "#product" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Risk engine", href: "#risk-engine" },
  { label: "FAQ", href: "#faq" },
];

const CAUGHT = [
  "ASAP",
  "simple clone",
  "flexible budget",
  "unlimited revisions",
  "we'll know it when we see it",
  "exposure + a small fee",
  "a few tweaks after launch",
];

const STEPS = [
  {
    n: "01",
    icon: PenLine,
    title: "Paste the real message",
    copy:
      "The email, the Slack thread, the WhatsApp voice-note transcript. The regex engine flags toxic language instantly, locally, before a single request leaves the browser.",
  },
  {
    n: "02",
    icon: Sparkles,
    title: "Price the missing scope",
    copy:
      "Groq extracts confirmed facts, unclear asks and missing variables into a strict Pydantic schema. Every item is validated and repriced before it reaches the UI.",
  },
  {
    n: "03",
    icon: Link2,
    title: "Let the client fill the gaps",
    copy:
      "Send one no-login Q&A link. Answers merge into the brief, questions become confirmed scope, health recalculates and your dashboard updates live.",
  },
];

const CHECKS = [
  {
    icon: Wallet,
    label: "Budget ceiling",
    copy: "A cash number and payment schedule — never exposure masquerading as a fee.",
  },
  {
    icon: CalendarClock,
    label: "Hard launch date",
    copy: "A fixed date with review buffer, or an explicit acknowledgement of the risk.",
  },
  {
    icon: BadgeCheck,
    label: "Acceptance criteria",
    copy: "Observable sign-off, so “we'll know it when we see it” stops passing as a spec.",
  },
  {
    icon: RefreshCw,
    label: "Revision cap",
    copy: "A finite number of rounds and a clear trigger for a change order.",
  },
  {
    icon: LockKeyhole,
    label: "Ownership & handover",
    copy: "Hosting, store accounts, source files and maintenance assigned on day one.",
  },
];

const LEDGER = [
  {
    kind: "Missing",
    label: "Budget ceiling",
    severity: "Critical",
    question: "What is the approved budget range for this phase?",
  },
  {
    kind: "Missing",
    label: "Hard launch date",
    severity: "Critical",
    question: "What exact date must the MVP be live?",
  },
  {
    kind: "Missing",
    label: "Acceptance criteria",
    severity: "High",
    question: "What must be true for you to accept the work?",
  },
  {
    kind: "Unclear",
    label: "Revision ceiling",
    severity: "Critical",
    question: "How many revision rounds are included?",
  },
  {
    kind: "Confirmed",
    label: "Stripe payments",
    severity: "Fact",
    question: "Named explicitly in the brief.",
  },
];

const FAQ = [
  {
    q: "Do I need an account to try it?",
    a: "No. BriefReady drops a silent session cookie on first load. You can paste a brief, run the extraction and share a client Q&A link without an email. Claim the session with a six-digit OTP whenever you want it tied to you.",
  },
  {
    q: "What happens when the client answers?",
    a: "Their answers merge into the JSONB brief state, move questions from Missing and Unclear into Confirmed, and recompute scope health. The freelancer dashboard polls and updates within seconds — no refresh, no email chain.",
  },
  {
    q: "Is my brief sent to an AI provider?",
    a: "When a Groq API key is configured, yes — the brief is sent to Groq for structured extraction and validated with Pydantic. Without a key, a deterministic local risk model runs instead, so the workflow never dead-ends.",
  },
  {
    q: "Does BriefReady replace a contract?",
    a: "No. BriefReady prices ambiguity and prepares a defensible scope before you sign. It is not legal advice and not a substitute for a statement of work reviewed by a professional.",
  },
];

function SectionHeading({ eyebrow, title, copy }) {
  return (
    <div className="mx-auto max-w-[720px] text-center">
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-violet/20 bg-accent-violet/[0.06] px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-accent-violet">
        {eyebrow}
      </span>
      <h2 className="mt-4 text-[30px] font-semibold leading-[1.05] tracking-[-0.045em] text-white text-balance sm:text-[42px]">
        {title}
      </h2>
      {copy && (
        <p className="mx-auto mt-3 max-w-[580px] text-[12.5px] leading-relaxed text-ink-300 sm:text-[13px]">
          {copy}
        </p>
      )}
    </div>
  );
}

function HeroPreview() {
  const band = healthBand(40);
  return (
    <div className="relative mx-auto w-full max-w-[570px]">
      <div
        aria-hidden="true"
        className="absolute -inset-7 rounded-[40px] bg-[radial-gradient(closest-side,rgba(139,124,255,.18),transparent)] blur-2xl"
      />

      <motion.div
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.18, duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className="glass-deep relative overflow-hidden rounded-[24px] border-white/[0.11] shadow-[0_50px_140px_-50px_rgba(0,0,0,1)]"
      >
        <div className="flex items-center gap-2 border-b border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
          <span className="flex gap-1.5">
            <span className="h-2 w-2 rounded-full bg-accent-rose/60" />
            <span className="h-2 w-2 rounded-full bg-accent-amber/60" />
            <span className="h-2 w-2 rounded-full bg-accent-lime/60" />
          </span>
          <span className="mx-auto flex items-center gap-1.5 rounded-md border border-white/[0.06] bg-ink-950/60 px-2.5 py-1 font-mono text-[8.5px] text-ink-400">
            <LockKeyhole className="h-2.5 w-2.5 text-accent-lime/70" />
            briefready.app/workspace/woofly
          </span>
          <span className="hidden rounded-md border border-accent-violet/20 bg-accent-violet/[0.07] px-1.5 py-1 text-[8px] font-medium text-accent-violet sm:block">
            LIVE
          </span>
        </div>

        <div className="p-3 sm:p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent-violet/20 bg-accent-violet/[0.09] text-accent-violet">
              <PenLine className="h-3 w-3" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-white">Woofly — marketplace MVP</p>
              <p className="text-[8px] text-ink-500">Maya Chen · Woofly</p>
            </div>
            <span className="rounded-full border border-accent-amber/20 bg-accent-amber/[0.07] px-2 py-0.5 text-[8px] font-medium text-accent-amber">
              Pending client
            </span>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1.12fr_.88fr]">
            <div className="rounded-xl border border-white/[0.07] bg-ink-950/55 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[7.5px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                  Living notebook
                </span>
                <span className="flex items-center gap-1 font-mono text-[7.5px] text-accent-rose">
                  <span className="h-1 w-1 animate-pulse rounded-full bg-accent-rose" />
                  13 risks
                </span>
              </div>
              <p className="mt-2 text-[10px] leading-[1.9] text-ink-200">
                We need a{" "}
                <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                  simple clone
                </span>{" "}
                of Rover. It should be quick.{" "}
                <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                  Budget is flexible
                </span>
                . We can launch{" "}
                <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                  ASAP
                </span>
                . A few tweaks after launch are fine.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1">
                {["Effort minimisation ×2", "Unpriced budget", "Compressed timeline"].map((chip) => (
                  <span
                    key={chip}
                    className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[7.5px] text-ink-300"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col items-center rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
              <RadialGauge value={40} tone={band} size={94} strokeWidth={6} label="Scope health">
                <span className="num text-[22px] font-semibold leading-none text-white">40</span>
                <span className="mt-0.5 text-[6.5px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                  of 100
                </span>
              </RadialGauge>
              <span className="mt-1 rounded-full border border-accent-rose/20 bg-accent-rose/[0.07] px-2 py-0.5 text-[7.5px] font-medium text-accent-rose">
                Critical
              </span>
              <p className="mt-1.5 text-center text-[7.5px] leading-relaxed text-ink-500">
                Not signable. Three critical variables are undefined.
              </p>
            </div>
          </div>

          <div className="mt-2 rounded-xl border border-white/[0.07] bg-ink-950/50 p-2.5">
            <div className="flex items-center gap-1.5">
              <ListChecks className="h-3 w-3 text-accent-violet" />
              <span className="text-[7.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">
                Missing
              </span>
              <span className="ml-auto font-mono text-[7.5px] text-accent-rose">3 open</span>
            </div>
            <div className="mt-1.5 space-y-1">
              {["Budget ceiling", "Hard launch date", "Acceptance criteria"].map((item) => (
                <div key={item} className="flex items-center gap-1.5 text-[8.5px] text-ink-200">
                  <span className="h-1 w-1 rounded-full bg-accent-rose" />
                  {item}
                  <span className="ml-auto rounded border border-accent-rose/15 bg-accent-rose/[0.05] px-1 py-px text-[6.5px] uppercase tracking-[0.08em] text-accent-rose/80">
                    critical
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-accent-violet/25 bg-[linear-gradient(120deg,rgba(139,124,255,.16),rgba(79,227,232,.07))] px-3 py-2">
            <span className="flex items-center gap-1.5 text-[8.5px] font-medium text-white">
              <Sparkles className="h-3 w-3 text-accent-violet" />
              Generate magic Q&amp;A link
            </span>
            <ChevronRight className="h-3 w-3 text-white/60" />
          </div>
        </div>
      </motion.div>

      <div className="animate-float absolute -right-3 top-20 hidden items-center gap-2 rounded-xl border border-white/[0.1] bg-ink-900/90 px-3 py-2 shadow-[0_20px_50px_-20px_rgba(0,0,0,1)] backdrop-blur-xl md:flex">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-accent-cyan/20 bg-accent-cyan/[0.08] text-accent-cyan">
          <Layers className="h-3 w-3" />
        </span>
        <div>
          <p className="text-[9px] font-medium text-white">Structured by Groq</p>
          <p className="text-[7.5px] text-ink-500">Pydantic · 0 unvalidated fields</p>
        </div>
      </div>

      <div
        className="animate-float absolute -left-4 bottom-16 hidden items-center gap-2 rounded-xl border border-white/[0.1] bg-ink-900/90 px-3 py-2 shadow-[0_20px_50px_-20px_rgba(0,0,0,1)] backdrop-blur-xl md:flex"
        style={{ animationDelay: "1.6s" }}
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-accent-lime/20 bg-accent-lime/[0.08] text-accent-lime">
          <MessageSquare className="h-3 w-3" />
        </span>
        <div>
          <p className="text-[9px] font-medium text-white">Client replied</p>
          <p className="text-[7.5px] text-accent-lime/80">Clarity 40 → 72 · synced live</p>
        </div>
      </div>
    </div>
  );
}

export default function Landing() {
  const navigate = useNavigate();
  const { email, openAuth } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  function goToWorkspace() {
    setMenuOpen(false);
    navigate("/dashboard");
  }

  const gaugeBand = healthBand(58);

  return (
    <div id="top" className="relative min-h-dvh overflow-x-hidden">
      <header className="sticky top-0 z-50 border-b border-white/[0.055] bg-ink-950/70 backdrop-blur-2xl">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-3 px-4 sm:px-6">
          <Logo />

          <nav className="ml-5 hidden items-center gap-0.5 md:flex" aria-label="Primary">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-lg px-3 py-2 text-[11.5px] font-medium text-ink-300 transition hover:bg-white/[0.04] hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {email ? (
              <span className="hidden items-center gap-1.5 rounded-full border border-accent-lime/20 bg-accent-lime/[0.05] px-2.5 py-1.5 text-[10px] font-medium text-accent-lime/90 sm:inline-flex">
                <Check className="h-3 w-3" />
                {email.split("@")[0]}
              </span>
            ) : (
              <button
                type="button"
                onClick={openAuth}
                className="hidden rounded-lg border border-white/[0.08] bg-white/[0.025] px-3 py-2 text-[11.5px] font-medium text-ink-300 transition hover:border-white/[0.16] hover:text-white sm:block"
              >
                Claim workspace
              </button>
            )}

            <GlowButton size="sm" icon={ArrowUpRight} onClick={goToWorkspace}>
              Open workspace
            </GlowButton>

            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              className="icon-btn md:hidden"
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {menuOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden border-t border-white/[0.055] md:hidden"
            >
              <div className="space-y-1 px-4 py-4">
                {NAV_LINKS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="block rounded-xl px-3 py-2.5 text-[12.5px] font-medium text-ink-200 transition hover:bg-white/[0.04] hover:text-white"
                  >
                    {item.label}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openAuth();
                  }}
                  className="block w-full rounded-xl px-3 py-2.5 text-left text-[12.5px] font-medium text-accent-violet transition hover:bg-accent-violet/[0.06]"
                >
                  {email ? "Account linked" : "Claim workspace with email"}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <section className="relative overflow-hidden">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
          <div className="absolute left-1/2 top-[-22rem] h-[42rem] w-[64rem] -translate-x-1/2 rounded-full bg-accent-violet/[0.13] blur-[120px]" />
          <div className="absolute -right-40 top-20 h-[26rem] w-[26rem] rounded-full bg-accent-cyan/[0.07] blur-[100px]" />
          <div className="absolute inset-x-0 top-0 h-full bg-[linear-gradient(to_right,rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,.035)_1px,transparent_1px)] bg-[length:72px_72px] [mask-image:radial-gradient(ellipse_70%_55%_at_50%_0%,black,transparent_75%)]" />
        </div>

        <div className="relative z-[1] mx-auto grid max-w-[1240px] items-center gap-12 px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20 lg:grid-cols-[1.02fr_.98fr] lg:gap-8">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              className="inline-flex flex-wrap items-center gap-2"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-violet/20 bg-accent-violet/[0.06] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-accent-violet">
                <span className="status-dot bg-accent-violet" />
                Scope intelligence for freelancers
              </span>
              <span className="rounded-full border border-white/[0.07] bg-white/[0.02] px-2.5 py-1 font-mono text-[8.5px] uppercase tracking-[0.14em] text-ink-400">
                Scope risk · closed loop
              </span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.06, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 text-[44px] font-semibold leading-[0.97] tracking-[-0.055em] text-white text-balance sm:text-[62px] lg:text-[72px]"
            >
              Never sign a
              <span className="block text-gradient">vague brief</span>
              again.
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.13, duration: 0.55 }}
              className="mt-5 max-w-[520px] text-[13px] leading-relaxed text-ink-300 sm:text-[14px]"
            >
              BriefReady turns a dangerous client message into a defensible scope — parsed,
              risk-priced and clarified <span className="text-white">before</span> you send the
              proposal. Built for freelancers who are tired of working for free.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.55 }}
              className="mt-7 flex flex-wrap items-center gap-2.5"
            >
              <GlowButton size="lg" icon={Sparkles} iconRight={ArrowRight} onClick={goToWorkspace}>
                Open the live workspace
              </GlowButton>
              <a href="#how-it-works" className={buttonStyles("secondary", "lg")}>
                See how it works
              </a>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.28, duration: 0.5 }}
              className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10.5px] text-ink-400"
            >
              <span className="flex items-center gap-1.5">
                <Fingerprint className="h-3.5 w-3.5 text-accent-cyan/80" />
                No signup. Silent session.
              </span>
              <span className="hidden h-3 w-px bg-white/10 sm:block" />
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-accent-lime/80" />
                Seeded demo pipeline included
              </span>
              <span className="hidden h-3 w-px bg-white/10 sm:block" />
              <span className="flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-accent-amber/80" />
                Instant local regex
              </span>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.34, duration: 0.5 }}
              className="mt-8 grid max-w-[430px] grid-cols-3 divide-x divide-white/[0.07] border-y border-white/[0.06] py-3.5"
            >
              {[
                ["15", "toxic patterns"],
                ["<1s", "first signal"],
                ["0", "passwords"],
              ].map(([value, label]) => (
                <div key={label} className="px-3 first:pl-0">
                  <p className="num text-[20px] font-semibold text-white">{value}</p>
                  <p className="mt-0.5 text-[9px] uppercase tracking-[0.1em] text-ink-500">{label}</p>
                </div>
              ))}
            </motion.div>
          </div>

          <HeroPreview />
        </div>
      </section>

      <div className="border-y border-white/[0.06] bg-ink-950/40">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-2 px-4 py-4 sm:px-6">
          <span className="mr-1 inline-flex items-center gap-1.5 text-[8.5px] font-semibold uppercase tracking-[0.16em] text-ink-500">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-rose" />
            Caught instantly
          </span>
          {CAUGHT.map((phrase) => (
            <span
              key={phrase}
              className="rounded-full border border-white/[0.06] bg-white/[0.02] px-2.5 py-1 text-[10px] text-ink-300 line-through decoration-accent-rose/60 decoration-1"
            >
              {phrase}
            </span>
          ))}
          <span className="ml-auto hidden text-[9.5px] text-ink-500 lg:block">
            No API calls. Pure client-side regex.
          </span>
        </div>
      </div>

      <section id="product" className="scroll-mt-24 py-16 sm:py-24">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
          <SectionHeading
            eyebrow="The workspace"
            title="A CRM for the risk in the room."
            copy="Not another note-taking app. BriefReady reads the client's words, exposes what is missing, and gives you one professional way to close the gap."
          />

          <div className="mt-10 grid grid-cols-1 gap-3.5 md:grid-cols-12">
            <Spotlight className="glass h-full rounded-2xl p-5 md:col-span-7 sm:p-6" glow="255,110,138">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-rose/20 bg-accent-rose/[0.07] text-accent-rose">
                    <PenLine className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="label-caps">Living notebook</p>
                    <h3 className="mt-0.5 text-[14px] font-medium text-white">
                      Your client&apos;s words, mirrored.
                    </h3>
                  </div>
                </div>
                <span className="hidden rounded-full border border-white/[0.07] bg-white/[0.03] px-2 py-1 font-mono text-[8.5px] text-ink-400 sm:block">
                  ZERO LATENCY
                </span>
              </div>

              <p className="mt-3 max-w-[540px] text-[11.5px] leading-relaxed text-ink-300">
                Toxic language is flagged the instant it lands, before a single token leaves the
                browser. Hover any signal for the exact question to ask the client.
              </p>

              <div className="mt-4 rounded-xl border border-white/[0.07] bg-ink-950/50 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[8px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                    Client email · pasted verbatim
                  </span>
                  <span className="font-mono text-[8px] text-accent-rose">13 signals</span>
                </div>
                <p className="mt-2.5 text-[11.5px] leading-[1.95] text-ink-200">
                  We need a{" "}
                  <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                    simple clone
                  </span>{" "}
                  of Rover. Budget is{" "}
                  <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                    flexible
                  </span>
                  , launch is{" "}
                  <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                    ASAP
                  </span>{" "}
                  and{" "}
                  <span className="rounded bg-accent-rose/[0.12] px-0.5 text-accent-rose underline decoration-accent-rose/50 decoration-wavy underline-offset-2">
                    unlimited revisions
                  </span>{" "}
                  are expected.
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {["Effort minimisation ×2", "Unpriced budget", "Compressed timeline", "Borrowed reference"].map(
                    (chip) => (
                      <span
                        key={chip}
                        className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[9px] text-ink-300"
                      >
                        {chip}
                      </span>
                    )
                  )}
                </div>
              </div>
            </Spotlight>

            <Spotlight className="aurora-card h-full rounded-2xl border border-white/[0.08] p-5 md:col-span-5 sm:p-6" glow="79,227,232">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-cyan/20 bg-accent-cyan/[0.07] text-accent-cyan">
                    <Gauge className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="label-caps">Scope health</p>
                    <h3 className="mt-0.5 text-[14px] font-medium text-white">One number to defend.</h3>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-4">
                <RadialGauge value={58} tone={gaugeBand} size={120} strokeWidth={8} label="Example score">
                  <span className="num text-[27px] font-semibold leading-none text-white">58</span>
                  <span className="mt-1 text-[6.5px] font-semibold uppercase tracking-[0.14em] text-ink-400">
                    at risk
                  </span>
                </RadialGauge>
                <div className="min-w-0 flex-1 space-y-2.5">
                  {[
                    ["Confirmed", "3", "bg-accent-lime"],
                    ["Unclear", "2", "bg-accent-amber"],
                    ["Missing", "3", "bg-accent-rose"],
                  ].map(([label, value, dot]) => (
                    <div key={label} className="flex items-center gap-2">
                      <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
                      <span className="text-[10px] text-ink-300">{label}</span>
                      <span className="num ml-auto text-[12px] font-semibold text-white">{value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <p className="mt-4 text-[11.5px] leading-relaxed text-ink-300">
                Recalculated from the actual weight of what is confirmed, unclear and absent — not
                a vibe score. It moves the moment a client answers.
              </p>
              <div className="mt-3 flex items-center gap-1.5 text-[9.5px] text-ink-500">
                <CheckCircle2 className="h-3 w-3 text-accent-lime/70" />
                Visible on every brief and across the whole portfolio.
              </div>
            </Spotlight>

            <Spotlight className="glass h-full rounded-2xl p-5 md:col-span-4 sm:p-6" glow="79,227,232">
              <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-cyan/20 bg-accent-cyan/[0.07] text-accent-cyan">
                <Link2 className="h-4 w-4" />
              </span>
              <h3 className="mt-3 text-[14px] font-medium text-white">A link, not a meeting.</h3>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-300">
                Send the missing questions as a private, no-login portal the client can answer from
                their phone.
              </p>
              <div className="mt-3.5 flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-ink-950/60 p-2">
                <LockKeyhole className="h-3 w-3 shrink-0 text-accent-lime/70" />
                <span className="truncate font-mono text-[8.5px] text-ink-300">
                  /q/69197352-a1f0…
                </span>
                <span className="ml-auto shrink-0 rounded bg-accent-cyan/10 px-1.5 py-0.5 text-[7.5px] text-accent-cyan">
                  NO LOGIN
                </span>
              </div>
            </Spotlight>

            <Spotlight className="glass h-full rounded-2xl p-5 md:col-span-4 sm:p-6" glow="139,124,255">
              <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
                <Layers className="h-4 w-4" />
              </span>
              <h3 className="mt-3 text-[14px] font-medium text-white">Structure, not vibes.</h3>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-300">
                Every extraction is validated against a strict schema before React sees it.
                Hallucinations become fallbacks, not crashes.
              </p>
              <div className="mt-3 space-y-1.5">
                {[
                  ["Confirmed", "bg-accent-lime/80"],
                  ["Unclear", "bg-accent-amber/80"],
                  ["Missing", "bg-accent-rose/80"],
                ].map(([label, dot]) => (
                  <div
                    key={label}
                    className="flex items-center gap-2 rounded-md border border-white/[0.06] bg-white/[0.025] px-2 py-1.5"
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
                    <span className="text-[9.5px] text-ink-200">{label}</span>
                    <span className="ml-auto font-mono text-[7.5px] text-ink-500">validated</span>
                  </div>
                ))}
              </div>
            </Spotlight>

            <Spotlight className="glass h-full rounded-2xl p-5 md:col-span-4 sm:p-6" glow="198,246,166">
              <span className="flex h-9 w-9 items-center justify-center rounded-[11px] border border-accent-lime/20 bg-accent-lime/[0.07] text-accent-lime">
                <Fingerprint className="h-4 w-4" />
              </span>
              <h3 className="mt-3 text-[14px] font-medium text-white">No signup wall. No lost work.</h3>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink-300">
                A silent session holds your drafts immediately. Claim it with a six-digit email code
                only when you are ready.
              </p>
              <button
                type="button"
                onClick={openAuth}
                className="mt-3.5 flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-ink-950/60 px-2.5 py-2 text-left transition hover:border-accent-lime/25"
              >
                <span className="flex items-center gap-1.5">
                  <span className="status-dot bg-accent-lime" />
                  <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-ink-300">
                    session {email ? "claimed" : "this browser"}
                  </span>
                </span>
                <span className="text-[8.5px] font-medium text-accent-lime">
                  {email ? "linked" : "claim"}
                </span>
              </button>
            </Spotlight>
          </div>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-24 border-y border-white/[0.055] bg-ink-950/30 py-16 sm:py-24">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
          <SectionHeading
            eyebrow="How it works"
            title="From dangerous message to defensible scope in three moves."
            copy="No onboarding call. No blank dashboard. Paste the brief and the workflow starts."
          />

          <div className="relative mt-10 grid gap-3.5 md:grid-cols-3">
            <div
              aria-hidden="true"
              className="absolute left-[16%] right-[16%] top-[52px] hidden h-px bg-gradient-to-r from-transparent via-accent-violet/30 to-transparent md:block"
            />
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <Spotlight key={step.n} className="glass relative h-full rounded-2xl p-5 sm:p-6" glow="139,124,255">
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="num font-mono text-[22px] font-semibold text-white/[0.12]">
                      {step.n}
                    </span>
                  </div>
                  <h3 className="mt-4 text-[15px] font-semibold tracking-[-0.015em] text-white">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-ink-300">{step.copy}</p>
                </Spotlight>
              );
            })}
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
            <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-ink-500">
              Built with
            </span>
            {["React + Vite", "FastAPI", "Groq", "Neon PostgreSQL", "Brevo"].map((tech) => (
              <span
                key={tech}
                className="rounded-full border border-white/[0.07] bg-white/[0.02] px-2.5 py-1 text-[9.5px] text-ink-400"
              >
                {tech}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section id="risk-engine" className="scroll-mt-24 py-16 sm:py-24">
        <div className="mx-auto grid max-w-[1240px] gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_.92fr] lg:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-rose/20 bg-accent-rose/[0.06] px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-accent-rose">
              The risk engine
            </span>
            <h2 className="mt-4 max-w-[560px] text-[30px] font-semibold leading-[1.05] tracking-[-0.045em] text-white text-balance sm:text-[42px]">
              It doesn&apos;t summarize your brief. It interrogates it.
            </h2>
            <p className="mt-3 max-w-[540px] text-[12.5px] leading-relaxed text-ink-300 sm:text-[13px]">
              A scope is only safe when the expensive ambiguities are named. BriefReady checks the
              five variables that decide whether a project is profitable.
            </p>

            <div className="mt-6 space-y-2">
              {CHECKS.map((check) => {
                const Icon = check.icon;
                return (
                  <div
                    key={check.label}
                    className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 transition hover:border-white/[0.12] hover:bg-white/[0.035]"
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-accent-violet">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="text-[11.5px] font-medium text-white">{check.label}</p>
                      <p className="mt-0.5 text-[10.5px] leading-relaxed text-ink-400">{check.copy}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex items-center gap-2 text-[10px] text-ink-500">
              <ShieldCheck className="h-3.5 w-3.5 text-accent-lime/70" />
              Every question is client-readable. No jargon, no interrogation tone.
            </div>
          </div>

          <div className="relative">
            <div
              aria-hidden="true"
              className="absolute -inset-6 rounded-[36px] bg-[radial-gradient(closest-side,rgba(139,124,255,.12),transparent)] blur-2xl"
            />
            <div className="glass-deep noise relative overflow-hidden rounded-3xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
                <div>
                  <p className="label-caps">Extraction ledger</p>
                  <h3 className="mt-0.5 text-[13px] font-medium text-white">Woofly — marketplace MVP</h3>
                </div>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[8.5px] text-ink-400">
                  8 findings
                </span>
              </div>

              <div className="mt-2.5 divide-y divide-white/[0.05]">
                {LEDGER.map((row) => {
                  const missing = row.kind === "Missing";
                  const unclear = row.kind === "Unclear";
                  return (
                    <div key={row.label} className="flex items-start gap-2.5 py-2.5">
                      <span
                        className={cn(
                          "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border",
                          missing
                            ? "border-accent-rose/20 bg-accent-rose/[0.06] text-accent-rose"
                            : unclear
                              ? "border-accent-amber/20 bg-accent-amber/[0.06] text-accent-amber"
                              : "border-accent-lime/20 bg-accent-lime/[0.06] text-accent-lime"
                        )}
                      >
                        {missing ? (
                          <ShieldAlert className="h-3 w-3" />
                        ) : unclear ? (
                          <MessageSquare className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[11px] font-medium text-white">{row.label}</p>
                          <span
                            className={cn(
                              "rounded border px-1.5 py-px text-[7.5px] font-medium uppercase tracking-[0.08em]",
                              missing
                                ? "border-accent-rose/15 bg-accent-rose/[0.05] text-accent-rose/85"
                                : unclear
                                  ? "border-accent-amber/15 bg-accent-amber/[0.05] text-accent-amber/85"
                                  : "border-accent-lime/15 bg-accent-lime/[0.05] text-accent-lime/85"
                            )}
                          >
                            {row.severity}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[9.5px] text-ink-400">{row.question}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-2 rounded-xl border border-accent-rose/15 bg-accent-rose/[0.05] px-3 py-2.5">
                <div className="flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-accent-rose" />
                  <span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-accent-rose">
                    Not signable
                  </span>
                  <span className="ml-auto font-mono text-[9px] text-accent-rose/80">40/100</span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-ink-300">
                  Budget, launch date and acceptance criteria are undefined. The revision clause is
                  unbounded.
                </p>
              </div>

              <button
                type="button"
                onClick={goToWorkspace}
                className="mt-3 flex w-full items-center justify-between rounded-xl border border-accent-violet/25 bg-accent-violet/[0.08] px-3 py-2.5 text-left transition hover:bg-accent-violet/[0.13]"
              >
                <span className="flex items-center gap-1.5 text-[10px] font-medium text-white">
                  <Sparkles className="h-3.5 w-3.5 text-accent-violet" />
                  Open the demo dashboard
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-accent-violet" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <section id="faq" className="scroll-mt-24 border-t border-white/[0.055] py-16 sm:py-24">
        <div className="mx-auto max-w-[860px] px-4 sm:px-6">
          <SectionHeading
            eyebrow="FAQ"
            title="The honest answers."
            copy="What BriefReady does, what it doesn't do, and where your data goes."
          />
          <div className="mt-8 space-y-2.5">
            {FAQ.map((item) => (
              <details key={item.q} className="group glass rounded-2xl">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-4 sm:px-5">
                  <span className="text-[12.5px] font-medium text-white">{item.q}</span>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-ink-400 transition group-open:rotate-45 group-open:text-accent-violet">
                    <Plus className="h-3.5 w-3.5" />
                  </span>
                </summary>
                <div className="px-4 pb-4 sm:px-5">
                  <p className="max-w-[720px] border-t border-white/[0.05] pt-3 text-[11.5px] leading-relaxed text-ink-300">
                    {item.a}
                  </p>
                </div>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="pb-16 sm:pb-24">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
          <div className="aurora-card noise relative overflow-hidden rounded-[28px] border border-white/[0.09] px-6 py-12 text-center sm:px-12 sm:py-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,.03)_1px,transparent_1px)] bg-[length:48px_48px] [mask-image:radial-gradient(ellipse_60%_60%_at_50%_50%,black,transparent_80%)]"
            />
            <div className="relative">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.03] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.15em] text-ink-300">
                <span className="status-dot bg-accent-lime" />
                No signup · seeded demo included
              </span>
              <h2 className="mx-auto mt-4 max-w-[680px] text-[30px] font-semibold leading-[1.05] tracking-[-0.045em] text-white text-balance sm:text-[42px]">
                Price the risk before you send the proposal.
              </h2>
              <p className="mx-auto mt-3 max-w-[520px] text-[12.5px] leading-relaxed text-ink-300">
                Your next client message is already in your inbox. Paste it into BriefReady first
                and find out what it could cost you.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <GlowButton size="lg" icon={Sparkles} iconRight={ArrowRight} onClick={goToWorkspace}>
                  Open the live workspace
                </GlowButton>
                <button
                  type="button"
                  onClick={openAuth}
                  className={buttonStyles("secondary", "lg")}
                >
                  <Fingerprint className="h-4 w-4" />
                  Claim this session
                </button>
              </div>
              <p className="mt-4 text-[9.5px] text-ink-500">
                Silent session · OTP when you want it · no credit card
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/[0.06] bg-ink-950/50">
        <div className="mx-auto max-w-[1240px] px-4 py-10 sm:px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr]">
            <div>
              <Logo />
              <p className="mt-3 max-w-[300px] text-[11px] leading-relaxed text-ink-400">
                Scope intelligence for freelancers. Turn ambiguous client messages into signed,
                defensible work.
              </p>
              <Link
                to="/system-status"
                className="mt-3 inline-flex items-center gap-1.5 text-[9.5px] text-ink-500 transition hover:text-white"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-accent-lime" />
                All systems nominal · view telemetry
              </Link>
            </div>

            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-ink-500">Product</p>
              <div className="mt-3 space-y-2">
                <Link to="/dashboard" className="block text-[11px] text-ink-300 transition hover:text-white">
                  Live workspace
                </Link>
                <a href="#how-it-works" className="block text-[11px] text-ink-300 transition hover:text-white">
                  How it works
                </a>
                <a href="#risk-engine" className="block text-[11px] text-ink-300 transition hover:text-white">
                  Risk engine
                </a>
                <a href="#faq" className="block text-[11px] text-ink-300 transition hover:text-white">
                  FAQ
                </a>
                <Link
                  to="/system-status"
                  className="block text-[11px] text-ink-300 transition hover:text-white"
                >
                  System status
                </Link>
              </div>
            </div>

            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-ink-500">Access</p>
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={openAuth}
                  className="block text-[11px] text-ink-300 transition hover:text-white"
                >
                  {email ? "Account linked" : "Claim workspace"}
                </button>
                <a
                  href="/api/docs"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="block text-[11px] text-ink-300 transition hover:text-white"
                >
                  API reference
                </a>
                <a href="#top" className="block text-[11px] text-ink-300 transition hover:text-white">
                  Back to top
                </a>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-2 border-t border-white/[0.055] pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[9px] uppercase tracking-[0.14em] text-ink-600">
              © 2026 BriefReady · Scope risk priced before you sign
            </p>
            <p className="text-[9px] text-ink-600">
              Not legal advice. Always sign a statement of work.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
