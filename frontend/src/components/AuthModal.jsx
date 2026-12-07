import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Check,
  Fingerprint,
  Loader2,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Modal from "./ui/Modal";
import GlowButton from "./ui/GlowButton";
import { BrandMark } from "./ui/Logo";
import { TextField } from "./ui/Field";
import { api } from "../lib/api";
import { cn } from "../lib/utils";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthModal({ open, onClose, onLinked, beforeVerify }) {
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [digits, setDigits] = useState(Array(6).fill(""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(null);
  const [resendIn, setResendIn] = useState(0);
  const inputsRef = useRef([]);
  const closingRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setStep("email");
    setError("");
    setDigits(Array(6).fill(""));
    setBusy(false);
    setSent(null);
    setResendIn(0);
    return () => {
      if (closingRef.current) clearTimeout(closingRef.current);
    };
  }, [open]);

  useEffect(() => {
    if (step !== "otp" || resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, resendIn]);

  useEffect(() => {
    if (step !== "done") return undefined;
    closingRef.current = setTimeout(() => onClose?.(), 1750);
    return () => clearTimeout(closingRef.current);
  }, [step, onClose]);

  useEffect(() => {
    if (step === "otp") {
      const frame = requestAnimationFrame(() => inputsRef.current[0]?.focus());
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [step]);

  async function requestCode(event) {
    event?.preventDefault();
    setError("");
    const clean = email.trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) {
      setError("Enter a valid email address so we can deliver your code.");
      return;
    }
    setBusy(true);
    try {
      const response = await api.requestOtp(clean);
      setEmail(clean);
      setSent(response);
      setStep("otp");
      setDigits(Array(6).fill(""));
      setResendIn(30);
    } catch (requestError) {
      setError(requestError.message || "Could not send the code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event) {
    event?.preventDefault();
    const code = digits.join("");
    if (code.length !== 6) {
      setError("Enter all six digits.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      // Switching accounts swaps the session only once a code is really verified:
      // beforeVerify pre-flights the code and leaves the current session alone if
      // it is wrong.
      if (beforeVerify) await beforeVerify(email, code);
      const response = await api.verifyOtp(email, code);
      setStep("done");
      onLinked?.(response?.email || email);
    } catch (verifyError) {
      // A rejected code is a 400 (429 once attempts run out) on the submitted
      // digits — not a session/auth failure. Show it inline and keep whatever
      // session the person is already signed into.
      if (verifyError?.status === 400) {
        setError(verifyError.message || "Incorrect code");
        setDigits(Array(6).fill(""));
        inputsRef.current[0]?.focus();
      } else {
        setError(verifyError.message || "That code did not verify.");
      }
    } finally {
      setBusy(false);
    }
  }

  function setDigit(index, raw) {
    const value = raw.replace(/\D/g, "").slice(-1);
    setDigits((current) => {
      const next = [...current];
      next[index] = value;
      return next;
    });
    if (value && index < 5) inputsRef.current[index + 1]?.focus();
  }

  function onKeyDown(index, event) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
    if (event.key === "ArrowLeft" && index > 0) inputsRef.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < 5) inputsRef.current[index + 1]?.focus();
  }

  function onPaste(event) {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const next = Array(6).fill("");
    pasted.split("").forEach((char, index) => {
      next[index] = char;
    });
    setDigits(next);
    inputsRef.current[Math.min(pasted.length, 6) - 1]?.focus();
  }

  function autofill() {
    if (!sent?.dev_code) return;
    const next = sent.dev_code.padEnd(6, " ").slice(0, 6).split("");
    setDigits(next);
    inputsRef.current[5]?.focus();
  }

  return (
    <Modal open={open} onClose={onClose} size="sm" className="p-0" label="Save and sync your workspace">
      <div className="relative px-6 pb-7 pt-7 sm:px-8">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-accent-violet/20 blur-3xl"
        />

        <div className="relative mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark size={32} />
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-300">
              BriefReady
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10px] font-medium text-ink-300">
            <LockKeyhole className="h-3 w-3 text-accent-lime" />
            Secure sync
          </span>
        </div>

        <AnimatePresence mode="wait">
          {step === "email" && (
            <motion.div
              key="email"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
              <div className="mb-6">
                <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-accent-violet/25 bg-accent-violet/[0.1] text-accent-violet">
                  <Fingerprint className="h-5 w-5" />
                </div>
                <h2 className="text-[23px] font-semibold tracking-[-0.03em] text-white">
                  Save &amp; sync workspace
                </h2>
                <p className="mt-2 text-[13px] leading-relaxed text-ink-300">
                  New to BriefReady? We&apos;ll securely save this brief to a new account.
                  Returning? We&apos;ll merge this session directly into your existing
                  workspace history.
                </p>
              </div>

              <form onSubmit={requestCode} className="space-y-4">
                <TextField
                  label="Email address"
                  icon={Mail}
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder="you@studio.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError("");
                  }}
                  error={error}
                  autoFocus
                  required
                />
                <GlowButton type="submit" size="lg" className="w-full" loading={busy} icon={Sparkles}>
                  Send secure code
                </GlowButton>
              </form>

              <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-lime/80" />
                <p className="text-[11px] leading-relaxed text-ink-400">
                  We use secure, passwordless authentication. Your data is encrypted and never
                  shared.
                </p>
              </div>
            </motion.div>
          )}

          {step === "otp" && (
            <motion.div
              key="otp"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setError("");
                }}
                className="mb-5 inline-flex items-center gap-1.5 text-[11.5px] text-ink-400 transition hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Use a different email
              </button>

              <h2 className="text-[23px] font-semibold tracking-[-0.03em] text-white">
                Check your inbox
              </h2>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-300">
                We sent a six-digit code to{" "}
                <span className="font-medium text-white">{email}</span>.
              </p>

              <form onSubmit={verify} className="mt-6 space-y-5">
                <div>
                  <span className="field-label">Verification code</span>
                  <div className="grid grid-cols-6 gap-2">
                    {digits.map((digit, index) => (
                      <input
                        key={index}
                        ref={(node) => {
                          inputsRef.current[index] = node;
                        }}
                        value={digit}
                        onChange={(event) => setDigit(index, event.target.value)}
                        onKeyDown={(event) => onKeyDown(index, event)}
                        onPaste={onPaste}
                        inputMode="numeric"
                        autoComplete={index === 0 ? "one-time-code" : "off"}
                        maxLength={1}
                        aria-label={`Digit ${index + 1}`}
                        className={cn(
                          "h-12 w-full rounded-xl border bg-white/[0.03] text-center text-[19px] font-semibold text-white outline-none transition duration-200",
                          digit
                            ? "border-accent-violet/55 bg-accent-violet/[0.07] shadow-[0_0_20px_-8px_rgba(124,92,255,.7)]"
                            : "border-white/[0.09]",
                          "focus:border-accent-violet/70 focus:bg-accent-violet/[0.08] focus:ring-4 focus:ring-accent-violet/10"
                        )}
                      />
                    ))}
                  </div>
                  {error && <p className="mt-2 text-[11.5px] text-accent-rose">{error}</p>}
                </div>

                {sent?.dev_code && (
                  <button
                    type="button"
                    onClick={autofill}
                    className="group flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-accent-cyan/25 bg-accent-cyan/[0.04] px-3.5 py-2.5 text-left transition hover:border-accent-cyan/45 hover:bg-accent-cyan/[0.07]"
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent-cyan/80">
                      Dev inbox
                    </span>
                    <span className="font-mono text-[16px] tracking-[0.34em] text-white">
                      {sent.dev_code}
                    </span>
                    <span className="text-[10px] text-ink-400 transition group-hover:text-accent-cyan">
                      tap to fill
                    </span>
                  </button>
                )}

                <GlowButton
                  type="submit"
                  size="lg"
                  className="w-full"
                  loading={busy}
                  icon={Check}
                  disabled={digits.join("").length !== 6}
                >
                  Verify &amp; save workspace
                </GlowButton>
              </form>

              <div className="mt-5 flex items-center justify-between text-[11.5px]">
                <span className="text-ink-400">Didn&apos;t get it?</span>
                <button
                  type="button"
                  onClick={requestCode}
                  disabled={resendIn > 0 || busy}
                  className="inline-flex items-center gap-1.5 font-medium text-accent-violet transition hover:text-white disabled:cursor-not-allowed disabled:text-ink-500"
                >
                  {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                  {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
                </button>
              </div>

              <p className="mt-4 text-center text-[10.5px] text-ink-500">
                Passwordless access · the code expires in 10 minutes
              </p>
            </motion.div>
          )}

          {step === "done" && (
            <motion.div
              key="done"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center py-8 text-center"
            >
              <motion.div
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 18 }}
                className="relative flex h-16 w-16 items-center justify-center rounded-full border border-accent-lime/30 bg-accent-lime/[0.09]"
              >
                <span className="absolute inset-0 animate-ping rounded-full border border-accent-lime/20" />
                <Check className="h-7 w-7 text-accent-lime" strokeWidth={2.5} />
              </motion.div>
              <h2 className="mt-5 text-[22px] font-semibold tracking-[-0.03em] text-white">
                Workspace saved
              </h2>
              <p className="mt-2 max-w-[260px] text-[12.5px] leading-relaxed text-ink-300">
                {email} is now synced with this workspace, and nothing previously saved was
                overwritten. Closing in a moment…
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Modal>
  );
}
