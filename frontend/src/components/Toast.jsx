import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "../lib/utils";

const ToastContext = createContext(null);

const ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
};

const TONES = {
  success: "text-accent-lime border-accent-lime/20",
  error: "text-accent-rose border-accent-rose/25",
  info: "text-accent-cyan border-accent-cyan/20",
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const toast = useCallback(
    (input) => {
      const payload = typeof input === "string" ? { title: input } : input || {};
      const id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      const entry = {
        id,
        type: payload.type || "success",
        title: payload.title || "Done",
        description: payload.description,
      };
      setToasts((current) => [...current.slice(-2), entry]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), payload.duration || 4600)
      );
      return id;
    },
    [dismiss]
  );

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed bottom-4 right-4 z-[120] flex w-[min(92vw,360px)] flex-col gap-2.5 sm:bottom-6 sm:right-6">
          <AnimatePresence initial={false}>
            {toasts.map((entry) => {
              const Icon = ICONS[entry.type] || Info;
              return (
                <motion.div
                  key={entry.id}
                  layout
                  initial={{ opacity: 0, y: 18, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 24, scale: 0.97 }}
                  transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                  className={cn(
                    "glass-deep pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-2xl border p-3.5 pr-10",
                    TONES[entry.type] || TONES.info
                  )}
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.055]">
                    <Icon className="h-[15px] w-[15px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-medium text-white">{entry.title}</p>
                    {entry.description && (
                      <p className="mt-1 text-[11.5px] leading-relaxed text-ink-300">
                        {entry.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => dismiss(entry.id)}
                    aria-label="Dismiss notification"
                    className="absolute right-2.5 top-2.5 rounded-md p-1 text-ink-400 transition hover:bg-white/5 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                  <span className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-current/30 to-transparent" />
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside ToastProvider");
  return context;
}
