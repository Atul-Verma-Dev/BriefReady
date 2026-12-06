import { motion } from "framer-motion";
import { FilePlus, FlaskConical, Plus } from "lucide-react";
import GlowButton from "./ui/GlowButton";

/**
 * The first thing a new workspace shows. No demo data is pre-seeded — the
 * freelancer either pastes a real brief or explicitly loads the sample.
 */
export default function EmptyStateBriefs({ onNewBrief, onLoadDemo, loadingDemo = false }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col items-center px-5 py-14 text-center sm:py-16"
    >
      <div className="relative flex h-[92px] w-[92px] items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-white/[0.06]"
        />
        <span
          aria-hidden="true"
          className="absolute inset-[10px] rounded-full border border-dashed border-accent-violet/25"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-[radial-gradient(closest-side,rgba(139,124,255,.18),transparent)] blur-md"
        />
        <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-violet/25 bg-accent-violet/[0.08] text-accent-violet">
          <FilePlus className="h-5 w-5" />
        </span>
      </div>

      <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.02em] text-white">
        No briefs yet
      </h3>
      <p className="mt-1.5 max-w-[330px] text-[12px] leading-relaxed text-ink-400">
        Paste a client request to get started. BriefReady will flag the toxic language and price
        the missing scope before you reply.
      </p>

      <div className="mt-6 flex flex-col items-center gap-2 sm:flex-row">
        <GlowButton size="md" icon={Plus} onClick={onNewBrief}>
          New brief
        </GlowButton>
        <GlowButton
          variant="secondary"
          size="md"
          icon={FlaskConical}
          loading={loadingDemo}
          onClick={onLoadDemo}
        >
          Load Demo Brief
        </GlowButton>
      </div>

      <p className="mt-4 text-[9.5px] uppercase tracking-[0.14em] text-ink-600">
        Your workspace stays empty until you add something
      </p>
    </motion.div>
  );
}
