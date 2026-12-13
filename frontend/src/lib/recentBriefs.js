import { api } from "./api";
import { sessionId } from "./session";

export const RECENT_BRIEFS_LIMIT = 8;
export const RECENT_BRIEFS_EVENT = "br:recent-briefs-updated";

// StrictMode mounts twice and a double click fires twice: one POST is enough.
const OPEN_GUARD_MS = 2000;
const lastOpenAt = new Map();

/** Cache is namespaced per owner so switching accounts never leaks a list. */
export function recentOwnerKey(email) {
  const clean = String(email || "").trim().toLowerCase();
  return clean || sessionId;
}

function storageKey(email) {
  return `br_recent_briefs:${recentOwnerKey(email)}`;
}

function emit(email) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(RECENT_BRIEFS_EVENT, { detail: { email } }));
}

function normalise(ids) {
  const seen = new Set();
  const next = [];
  for (const value of Array.isArray(ids) ? ids : []) {
    const id = String(value || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
    if (next.length === RECENT_BRIEFS_LIMIT) break;
  }
  return next;
}

export function readRecentBriefs(email) {
  try {
    const raw = JSON.parse(window.localStorage.getItem(storageKey(email)) || "[]");
    return normalise(raw);
  } catch {
    return [];
  }
}

export function writeRecentBriefs(ids, email) {
  const next = normalise(ids);
  try {
    window.localStorage.setItem(storageKey(email), JSON.stringify(next));
  } catch {
    /* ignore blocked storage */
  }
  emit(email);
  return next;
}

function openedTime(project) {
  return new Date(project?.last_opened_at || 0).getTime() || 0;
}

function editedTime(project) {
  return new Date(project?.updated_at || project?.created_at || 0).getTime() || 0;
}

/**
 * Canonical cross-device order: opened briefs first (newest open wins), then the
 * remaining briefs by last edit. Every status is kept, and the list stops at 8.
 */
export function deriveRecentBriefs(projects) {
  const list = (Array.isArray(projects) ? projects : []).filter((project) => project?.id);
  const opened = list
    .filter((project) => project.last_opened_at)
    .sort((a, b) => openedTime(b) - openedTime(a));
  const rest = list
    .filter((project) => !project.last_opened_at)
    .sort((a, b) => editedTime(b) - editedTime(a));
  return [...opened, ...rest].slice(0, RECENT_BRIEFS_LIMIT).map((project) => String(project.id));
}

/** Derive the order from the first server payload and store it once. */
export function hydrateRecentBriefs(projects, email) {
  return writeRecentBriefs(deriveRecentBriefs(projects), email);
}

/** Instant MRU update: open a brief and it jumps to slot #1. */
export function recordRecentBrief(briefId, email) {
  const id = String(briefId || "").trim();
  if (!id) return readRecentBriefs(email);
  const next = [id, ...readRecentBriefs(email).filter((entry) => entry !== id)];
  return writeRecentBriefs(next, email);
}

/** Cached ids resolved against live projects, so deleted briefs never render. */
export function resolveRecentBriefs(ids, projects) {
  const byId = new Map(
    (Array.isArray(projects) ? projects : []).map((project) => [String(project.id), project])
  );
  return (Array.isArray(ids) ? ids : [])
    .map((id) => byId.get(String(id)))
    .filter(Boolean);
}

/**
 * Update the cache now, persist last_opened_at in the background later.
 * Any failure is silent: syncing must never interrupt navigation.
 */
export function markBriefOpened(briefId, email) {
  const id = String(briefId || "").trim();
  if (!id) return;
  recordRecentBrief(id, email);

  const now = Date.now();
  if (now - (lastOpenAt.get(id) || 0) < OPEN_GUARD_MS) return;
  lastOpenAt.set(id, now);
  Promise.resolve(api.markProjectOpened(id)).catch(() => {});
}
