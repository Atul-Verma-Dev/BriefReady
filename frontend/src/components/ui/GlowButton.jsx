import { Loader2 } from "lucide-react";
import { cn } from "../../lib/utils";

const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-xl font-medium transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-violet/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 disabled:cursor-not-allowed disabled:opacity-50";

const SIZES = {
  xs: "h-8 rounded-[10px] px-3 text-[12px]",
  sm: "h-9 rounded-[10px] px-3.5 text-[12.5px]",
  md: "h-10 px-4 text-[13px]",
  lg: "h-12 px-5 text-[14px]",
};

const VARIANTS = {
  primary:
    "text-white bg-[linear-gradient(120deg,#a89cff_0%,#7564ff_42%,#4f3ee0_100%)] shadow-[0_14px_34px_-14px_rgba(124,92,255,.9),inset_0_1px_0_rgba(255,255,255,.32)] hover:brightness-[1.08] hover:shadow-[0_18px_46px_-14px_rgba(124,92,255,1)] active:scale-[.985]",
  secondary:
    "border border-white/[0.09] bg-white/[0.045] text-ink-100 hover:border-white/[0.16] hover:bg-white/[0.075] active:scale-[.985]",
  ghost: "text-ink-300 hover:bg-white/[0.05] hover:text-white",
  outline:
    "border border-accent-violet/30 bg-accent-violet/[0.06] text-accent-violet hover:bg-accent-violet/[0.12] hover:border-accent-violet/45",
  lime:
    "text-ink-950 bg-[linear-gradient(120deg,#e0ffc8_0%,#bdf39e_60%,#9de886_100%)] shadow-[0_14px_32px_-14px_rgba(168,237,138,.7)] hover:brightness-105 active:scale-[.985]",
  danger:
    "border border-accent-rose/25 bg-accent-rose/[0.08] text-accent-rose hover:border-accent-rose/40 hover:bg-accent-rose/[0.14]",
  dark: "border border-white/[0.08] bg-ink-900/80 text-ink-100 hover:bg-ink-800 active:scale-[.985]",
};

export function buttonStyles(variant = "primary", size = "md", className = "") {
  return cn(BASE, SIZES[size] || SIZES.md, VARIANTS[variant] || VARIANTS.primary, className);
}

export default function GlowButton({
  children,
  variant = "primary",
  size = "md",
  icon: Icon,
  iconRight: IconRight,
  loading = false,
  className = "",
  type = "button",
  disabled = false,
  ...props
}) {
  return (
    <button
      type={type}
      className={buttonStyles(variant, size, className)}
      disabled={loading || disabled}
      {...props}
    >
      {variant === "primary" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 animate-shine bg-gradient-to-r from-transparent via-white/25 to-transparent blur-[1px]"
        />
      )}
      {loading ? (
        <Loader2 className="relative h-[15px] w-[15px] animate-spin" aria-hidden="true" />
      ) : (
        Icon && <Icon className="relative h-[15px] w-[15px]" aria-hidden="true" />
      )}
      <span className="relative">{children}</span>
      {IconRight && !loading && (
        <IconRight
          className="relative h-[15px] w-[15px] transition-transform duration-300 group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      )}
    </button>
  );
}
