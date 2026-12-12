import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { cn } from "../../lib/utils";

const TONES = {
  danger: {
    glow: "rgba(255, 110, 138, .18)",
    icon: "border-red-500/25 bg-red-500/10 text-red-400",
    eyebrow: "text-red-400/85",
    confirm:
      "border-red-400/30 bg-red-500 text-white shadow-[0_18px_44px_-18px_rgba(255,80,110,.85)] hover:bg-red-400 focus-visible:ring-red-500/50",
  },
  warning: {
    glow: "rgba(255, 190, 122, .16)",
    icon: "border-accent-amber/25 bg-accent-amber/[0.09] text-accent-amber",
    eyebrow: "text-accent-amber/85",
    confirm:
      "border-accent-amber/30 bg-accent-amber text-ink-950 shadow-[0_18px_44px_-18px_rgba(255,190,122,.8)] hover:brightness-105 focus-visible:ring-accent-amber/50",
  },
  neutral: {
    glow: "rgba(139, 124, 255, .18)",
    icon: "border-white/[0.1] bg-white/[0.05] text-ink-200",
    eyebrow: "text-ink-400",
    confirm:
      "border-white/[0.12] bg-white/[0.08] text-white hover:bg-white/[0.13] focus-visible:ring-white/30",
  },
};

/**
 * Glassmorphic intercept modal. Renders above every surface (z-50), closes on
 * Escape or a backdrop click, and keeps the confirm button busy while the
 * caller's request is in flight.
 */
export default function ActionModal({
  open,
  onClose,
  onConfirm,
  icon: Icon,
  tone = "neutral",
  eyebrow,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  loading = false,
  children,
}) {
  const palette = TONES[tone] || TONES.neutral;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !loading) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.button
            type="button"
            aria-label="Close dialog"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => !loading && onClose?.()}
            className="absolute inset-0 cursor-default bg-ink-950/70 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="action-modal-title"
            aria-describedby="action-modal-description"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="noise glass-deep relative w-full max-w-[420px] overflow-hidden rounded-2xl border border-white/10 p-5 shadow-[0_40px_120px_-40px_rgba(0,0,0,1)]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-14 -top-16 h-40 w-40 rounded-full blur-3xl"
              style={{ background: palette.glow }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
            />

            <div className="relative">
              <div className="flex items-start gap-3">
                {Icon && (
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border",
                      palette.icon
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                )}
                <div className="min-w-0">
                  {eyebrow && (
                    <p
                      className={cn(
                        "text-[9px] font-semibold uppercase tracking-[0.17em]",
                        palette.eyebrow
                      )}
                    >
                      {eyebrow}
                    </p>
                  )}
                  <h2
                    id="action-modal-title"
                    className="mt-1 text-[16px] font-semibold leading-[1.25] tracking-[-0.02em] text-white"
                  >
                    {title}
                  </h2>
                </div>
              </div>

              <p
                id="action-modal-description"
                className="mt-3 text-[11.5px] leading-relaxed text-ink-300"
              >
                {description}
              </p>

              {children ? <div className="mt-3">{children}</div> : null}

              <div className="mt-5 grid gap-2 sm:grid-cols-[1fr_1.15fr]">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={loading}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.035] px-4 text-[12.5px] font-medium text-ink-200 transition hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {cancelLabel}
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={loading}
                  aria-busy={loading}
                  className={cn(
                    "inline-flex h-10 items-center justify-center gap-2 rounded-xl border px-4 text-[12.5px] font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 active:scale-[.985] disabled:cursor-not-allowed disabled:opacity-60",
                    palette.confirm
                  )}
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {confirmLabel}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
