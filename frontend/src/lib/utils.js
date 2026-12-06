export function cn(...values) {
  return values.filter(Boolean).join(" ");
}

export function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

export function initials(name = "") {
  const parts = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "BR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_GRADIENTS = [
  ["#8b7cff", "#4b3ce8"],
  ["#4fe3e8", "#2a83b8"],
  ["#ffbe7a", "#e06a5c"],
  ["#c6f6a6", "#3ea67a"],
  ["#ff8ac2", "#a14bd8"],
  ["#8ec5ff", "#5b6cf0"],
];

export function avatarGradient(name = "") {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997;
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

export function timeAgo(iso) {
  if (!iso) return "just now";
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return "recently";
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// A "YYYY-MM-DD" trend key is a calendar day, not an instant. `new Date(key)`
// parses it as UTC midnight, which renders as the previous day west of UTC, so
// rebuild it at local midnight instead of slicing the raw string.
export function parseDayKey(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDayLabel(value, options = { month: "2-digit", day: "2-digit" }) {
  const date = value instanceof Date ? value : parseDayKey(value);
  if (!date) return "—";
  return date.toLocaleDateString(undefined, options);
}

// Compact chart-axis label: locale-aware parts with a fixed separator, so it
// stays "12-07" whether the browser would otherwise print 12/07, 07.12 or 07/12.
export function formatDayKey(value) {
  const date = value instanceof Date ? value : parseDayKey(value);
  if (!date) return "—";
  const parts = new Intl.DateTimeFormat(undefined, {
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${month}-${day}`;
}

export function wordCount(text = "") {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export async function copyText(value) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return true;
    }
    const node = document.createElement("textarea");
    node.value = value;
    node.setAttribute("readonly", "");
    node.style.position = "fixed";
    node.style.opacity = "0";
    document.body.appendChild(node);
    node.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(node);
    return ok;
  } catch {
    return false;
  }
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return "Still shipping";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
