// Seen sample ids survive modal close, workspace navigation and F5.
const SEEN_KEY = "briefready_seen_sample_ids";

export function readSeenSampleIds() {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === "string" && id);
  } catch {
    // Private mode or blocked storage: rotation still works per click.
    return [];
  }
}

export function rememberSampleId(id, totalSamples) {
  if (!id) return [];
  const total = Number(totalSamples) > 0 ? Number(totalSamples) : 0;
  const seen = readSeenSampleIds().filter((value) => value !== id);
  seen.push(id);
  // A finished cycle restarts at the current brief, so the next click differs.
  const next = total && seen.length >= total ? [id] : seen;
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    // Ignore: the in-form id still guards against an immediate repeat.
  }
  return next;
}
