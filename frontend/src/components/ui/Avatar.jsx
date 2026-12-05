import { avatarGradient, cn, initials } from "../../lib/utils";

const SIZES = {
  xs: "h-7 w-7 rounded-[9px] text-[10px]",
  sm: "h-8 w-8 rounded-[10px] text-[11px]",
  md: "h-10 w-10 rounded-xl text-[12px]",
  lg: "h-12 w-12 rounded-[14px] text-[14px]",
};

export default function Avatar({ name = "", size = "md", className = "", glow = false }) {
  const [from, to] = avatarGradient(name);
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-white/10 font-semibold uppercase tracking-[0.04em] text-white",
        SIZES[size] || SIZES.md,
        className
      )}
      style={{
        backgroundImage: `linear-gradient(140deg, ${from}, ${to})`,
        boxShadow: glow ? `0 8px 26px -10px ${from}aa, inset 0 1px 0 rgba(255,255,255,.28)` : "inset 0 1px 0 rgba(255,255,255,.2)",
      }}
    >
      <span className="relative z-[1]">{initials(name)}</span>
      <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-white/20 to-transparent opacity-40" />
    </span>
  );
}
