import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Fingerprint, Loader2, Sparkles, UserRound } from "lucide-react";
import Modal from "./ui/Modal";
import GlowButton from "./ui/GlowButton";
import { BrandMark } from "./ui/Logo";

export default function NameModal({ open, onClose, onSave }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setValue("");
    setError("");
    setBusy(false);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  async function submit(event) {
    event?.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await onSave?.(value);
    } catch (saveError) {
      setError(saveError.message || "Could not save that name. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} size="sm" className="p-0" label="Choose your display name">
      <div className="relative px-6 pb-7 pt-7 sm:px-8">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 -top-20 h-52 w-52 rounded-full bg-accent-violet/25 blur-3xl"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-16 h-52 w-52 rounded-full bg-accent-cyan/10 blur-3xl"
        />

        <div className="relative mb-7 flex items-center gap-2.5">
          <BrandMark size={30} />
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-ink-300">
            BriefReady
          </span>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-accent-lime/20 bg-accent-lime/[0.05] px-2.5 py-1 text-[9.5px] font-medium text-accent-lime/90">
            <span className="h-1 w-1 rounded-full bg-accent-lime" />
            Workspace claimed
          </span>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
        >
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-violet/25 bg-accent-violet/[0.1] text-accent-violet shadow-[0_0_40px_-16px_rgba(139,124,255,.9)]">
            <Fingerprint className="h-5 w-5" />
          </div>

          <h2 className="text-[23px] font-semibold leading-tight tracking-[-0.03em] text-white">
            Welcome to BriefReady.
            <span className="mt-1 block text-ink-200">What should we call you?</span>
          </h2>
          <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-300">
            We use it to label your workspace and the briefs your clients see. You can change it
            at any time.
          </p>

          <form onSubmit={submit} className="mt-6 space-y-4" id="name-form">
            <label htmlFor="display-name" className="field-label">
              Your name
            </label>
            <div className="field-glow-wrap relative">
              <UserRound
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                id="display-name"
                name="name"
                autoComplete="given-name"
                placeholder="Atul"
                maxLength={80}
                value={value}
                onChange={(event) => {
                  setValue(event.target.value);
                  setError("");
                }}
                aria-invalid={Boolean(error)}
                className="field h-11 pl-10"
                required
              />
            </div>
            {error && <p className="text-[11.5px] text-accent-rose">{error}</p>}

            <GlowButton type="submit" size="lg" className="w-full" loading={busy} icon={ArrowRight}>
              Continue to workspace
            </GlowButton>
          </form>

          <button
            type="button"
            onClick={onClose}
            className="mt-4 flex w-full items-center justify-center gap-1.5 text-[11px] text-ink-400 transition hover:text-white"
          >
            <Sparkles className="h-3 w-3" />
            Keep it as Freelancer Workspace for now
          </button>
        </motion.div>
      </div>
    </Modal>
  );
}
