import { clamp } from "./utils";

export const HEALTH_BANDS = [
  {
    key: "rose",
    min: 0,
    max: 41,
    label: "Critical",
    sentence: "Do not sign this. The commercial risk is unpriced.",
    text: "text-accent-rose",
    soft: "bg-accent-rose/10 text-accent-rose border-accent-rose/20",
    from: "#ff6e8a",
    to: "#ff9d7a",
  },
  {
    key: "amber",
    min: 42,
    max: 67,
    label: "At risk",
    sentence: "Material gaps remain. Clarify before you commit.",
    text: "text-accent-amber",
    soft: "bg-accent-amber/10 text-accent-amber border-accent-amber/20",
    from: "#ffbe7a",
    to: "#ff8f72",
  },
  {
    key: "cyan",
    min: 68,
    max: 84,
    label: "Stable",
    sentence: "Close. Tighten the open variables and you can sign.",
    text: "text-accent-cyan",
    soft: "bg-accent-cyan/10 text-accent-cyan border-accent-cyan/20",
    from: "#4fe3e8",
    to: "#89a8ff",
  },
  {
    key: "emerald",
    min: 85,
    max: 100,
    label: "Fortified",
    sentence: "Defensible scope. This is safe to sign.",
    text: "text-accent-lime",
    soft: "bg-accent-lime/10 text-accent-lime border-accent-lime/20",
    from: "#c6f6a6",
    to: "#4fe3e8",
  },
];

export function healthBand(score) {
  if (score === null || score === undefined) {
    return {
      key: "neutral",
      label: "Not analyzed",
      sentence: "Run the Groq extraction to price this scope.",
      text: "text-ink-300",
      soft: "bg-white/[0.04] text-ink-300 border-white/[0.08]",
      from: "#5d6684",
      to: "#8b93ad",
    };
  }
  const value = clamp(score);
  return (
    HEALTH_BANDS.find((band) => value >= band.min && value <= band.max) ||
    HEALTH_BANDS[HEALTH_BANDS.length - 1]
  );
}

export function computeHealth(missing = [], unclear = [], riskFlags = []) {
  const score =
    100 -
    Math.min(58, missing.length * 13) -
    Math.min(26, unclear.length * 6) -
    Math.min(12, riskFlags.length * 3);
  return Math.round(clamp(score, 6, 100));
}

export function statusMeta(status) {
  switch (status) {
    case "pending_client":
      return {
        label: "Pending client",
        dot: "bg-accent-amber",
        pill: "border-accent-amber/20 bg-accent-amber/[0.08] text-accent-amber",
        icon: "clock",
      };
    case "accepted":
      return {
        label: "Accepted",
        dot: "bg-accent-lime",
        pill: "border-accent-lime/20 bg-accent-lime/[0.08] text-accent-lime",
        icon: "check",
      };
    case "declined":
      return {
        label: "Declined",
        dot: "bg-ink-400",
        pill: "border-white/[0.08] bg-white/[0.03] text-ink-400",
        icon: "archive",
      };
    case "drafting":
    default:
      return {
        label: "Drafting",
        dot: "bg-ink-300",
        pill: "border-white/[0.09] bg-white/[0.04] text-ink-200",
        icon: "pen",
      };
  }
}
