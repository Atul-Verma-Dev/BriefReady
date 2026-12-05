import { useId } from "react";
import { motion } from "framer-motion";
import { clamp, cn } from "../../lib/utils";
import { healthBand } from "../../lib/health";
import { useAnimatedNumber } from "../../hooks/useAnimatedNumber";

export default function RadialGauge({
  value = 0,
  size = 188,
  strokeWidth = 10,
  tone,
  label = "Scope health",
  sublabel,
  children,
  className = "",
  animate = true,
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const band = tone || healthBand(value);
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = clamp(value) / 100;
  const display = useAnimatedNumber(value, 1100);
  const ticks = 44;
  const showTicks = size >= 120;

  // Ticks sit outside the stroke, so the canvas is padded: without this the
  // spokes are cut off by the box (and by any overflow-hidden parent).
  const pad = Math.ceil(strokeWidth + 4);
  const canvas = size + pad * 2;
  const center = canvas / 2;

  return (
    <div
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: canvas, height: canvas, overflow: "visible" }}
      role="img"
      aria-label={`${label}: ${Math.round(value)} out of 100, ${band.label}`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-[12%] rounded-full opacity-40 blur-2xl"
        style={{ background: `radial-gradient(circle, ${band.from}55, transparent 68%)` }}
      />
      <svg
        width={canvas}
        height={canvas}
        viewBox={`0 0 ${canvas} ${canvas}`}
        className="relative -rotate-90"
        style={{ overflow: "visible" }}
      >
        <defs>
          <linearGradient id={`gauge-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={band.from} />
            <stop offset="100%" stopColor={band.to} />
          </linearGradient>
        </defs>

        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,.055)"
          strokeWidth={strokeWidth}
        />

        {showTicks &&
          Array.from({ length: ticks }).map((_, index) => {
            const angle = (index / ticks) * Math.PI * 2;
            const active = index / ticks <= pct;
            const inner = radius + strokeWidth * 1.5;
            const outer = inner + (active ? 5.5 : 3.5);
            return (
              <line
                key={index}
                x1={center + Math.cos(angle) * inner}
                y1={center + Math.sin(angle) * inner}
                x2={center + Math.cos(angle) * outer}
                y2={center + Math.sin(angle) * outer}
                stroke={active ? band.from : "rgba(255,255,255,.11)"}
                strokeOpacity={active ? 0.55 : 0.5}
                strokeWidth={1.4}
                strokeLinecap="round"
              />
            );
          })}

        {animate ? (
          <motion.circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={`url(#gauge-${uid})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: circumference * (1 - pct) }}
            transition={{ duration: 1.25, ease: [0.22, 1, 0.36, 1] }}
            style={{ filter: `drop-shadow(0 0 10px ${band.from}66)` }}
          />
        ) : (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={`url(#gauge-${uid})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - pct)}
          />
        )}

        <circle
          cx={center}
          cy={center}
          r={radius - strokeWidth * 1.45}
          fill="none"
          stroke="rgba(255,255,255,.05)"
          strokeWidth={1}
          strokeDasharray="1 5"
        />
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        {children || (
          <>
            <span
              className="num font-semibold leading-none text-white"
              style={{ fontSize: Math.max(20, Math.round(size * 0.235)) }}
            >
              {Math.round(display)}
            </span>
            <span className="mt-1.5 text-[8.5px] font-semibold uppercase tracking-[0.2em] text-ink-400">
              {sublabel || label}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
