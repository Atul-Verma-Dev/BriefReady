import { sessionId } from "./session";

const RAW_BASE = import.meta.env.VITE_API_URL || "";
const BASE = RAW_BASE.replace(/\/$/, "");

// Idempotent GETs get two silent retries so a Neon/Vercel cold start never
// flashes an error banner before the first request has had time to wake up.
const GET_RETRY_DELAYS_MS = [700, 1500];
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

const UNREACHABLE_MESSAGE =
  "We couldn't connect to the BriefReady server right now — it may be waking up. Please try again in a moment.";

// Kept inside the DEV branch so the production bundle cannot contain it.
function devHintText() {
  if (import.meta.env.DEV) {
    return "Start the FastAPI server on port 8000 and retry.";
  }
  return "";
}

export function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

// Local server hints belong to development against a localhost API only.
export function canShowDevHint() {
  if (!import.meta.env.DEV) return false;
  if (!BASE) return true;
  try {
    const host = new URL(BASE).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

export function connectionErrorCopy() {
  if (isOffline()) {
    return {
      title: "You're offline",
      copy: "Check your internet connection and retry to load your briefs.",
      devHint: "",
    };
  }
  return {
    title: "Unable to reach BriefReady",
    copy: UNREACHABLE_MESSAGE,
    devHint: canShowDevHint() ? devHintText() : "",
  };
}

export class ApiError extends Error {
  constructor(message, status = 0, details = null, retryAfter = 0, quotaScope = "minute") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
    // Seconds to wait on 429 / 503, so the UI can count down and re-enable.
    this.retryAfter = retryAfter;
    this.retryAfterSeconds = retryAfter;
    // "minute" or "day": a daily limit needs a different message.
    this.quotaScope = quotaScope === "day" ? "day" : "minute";
  }
}

function normaliseDetail(detail, fallback) {
  if (!detail) return fallback;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((entry) => (typeof entry === "string" ? entry : entry?.msg || entry?.message))
      .filter(Boolean)
      .join(" · ") || fallback;
  }
  if (typeof detail === "object") return detail.message || fallback;
  return fallback;
}

async function requestOnce(path, options = {}) {
  const {
    method = "GET",
    body,
    timeout = 30000,
    auth = true,
    signal,
    cache,
  } = options;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const abortFromOutside = () => controller.abort();
  if (signal) signal.addEventListener("abort", abortFromOutside, { once: true });

  try {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth) headers["X-Session-Id"] = sessionId;

    const response = await fetch(`${BASE}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "include",
      signal: controller.signal,
      cache,
    });

    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    if (!response.ok) {
      const message = normaliseDetail(
        payload?.detail ?? payload?.message ?? payload,
        `Request failed (${response.status})`
      );
      const fallbackRetry = response.status === 429 ? 20 : response.status === 503 ? 10 : 0;
      const bodyRetry = Number(payload?.retry_after_seconds);
      const headerRetry = Math.ceil(Number(response.headers.get("retry-after")));
      const retryAfter =
        bodyRetry > 0
          ? Math.ceil(bodyRetry)
          : headerRetry > 0
            ? headerRetry
            : fallbackRetry;
      const quotaScope = payload?.quota_scope === "day" ? "day" : "minute";
      throw new ApiError(message, response.status, payload, retryAfter, quotaScope);
    }
    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error.name === "AbortError") {
      throw new ApiError("The request took too long. Please try again.", 0);
    }
    const hintText = canShowDevHint() ? devHintText() : "";
    const hint = hintText ? ` ${hintText}` : "";
    throw new ApiError(`${UNREACHABLE_MESSAGE}${hint}`, 0);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", abortFromOutside);
  }
}

async function request(path, options = {}) {
  // Reads only: a POST must never run twice because of a retry.
  const retrySafe = (options.method || "GET") === "GET";
  const delays = retrySafe ? GET_RETRY_DELAYS_MS : [];

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestOnce(path, options);
    } catch (error) {
      const retryable =
        error instanceof ApiError && (error.status === 0 || RETRYABLE_STATUSES.has(error.status));
      if (!retryable || attempt >= delays.length || options.signal?.aborted) throw error;
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      if (options.signal?.aborted) throw error;
    }
  }
}

export const api = {
  health: () => request("/health", { auth: false, timeout: 8000 }),

  me: () => request("/auth/me", { timeout: 12000 }),
  requestOtp: (email) =>
    request("/auth/request-otp", { method: "POST", body: { email }, timeout: 20000 }),
  verifyOtp: (email, code) =>
    request("/auth/verify-otp", {
      method: "POST",
      body: { email, code },
      timeout: 20000,
    }),
  // Validates a code without claiming the session or burning the code. Used by
  // "Switch account" so a mistyped digit can never detach a live workspace.
  checkOtp: (email, code) =>
    request("/auth/verify-otp", {
      method: "POST",
      body: { email, code, claim: false },
      timeout: 20000,
    }),
  saveName: (name) =>
    request("/auth/name", { method: "POST", body: { name }, timeout: 12000 }),
  signOut: () => request("/auth/signout", { method: "POST", timeout: 12000 }),

  listProjects: (signal) => request("/projects", { signal }),
  loadDemoBrief: () => request("/projects/demo", { method: "POST", timeout: 20000 }),
  createProject: (payload) =>
    request("/projects", { method: "POST", body: payload }),
  getProject: (id) => request(`/projects/${id}`),
  // Background "recently opened" sync. Never retried, never blocking navigation.
  markProjectOpened: (id) =>
    request(`/projects/${id}/open`, { method: "POST", timeout: 8000 }),
  updateProject: (id, payload) =>
    request(`/projects/${id}`, { method: "PATCH", body: payload }),
  deleteProject: (id) => request(`/projects/${id}`, { method: "DELETE" }),
  analyzeProject: (id, text) =>
    request(`/projects/${id}/analyze`, {
      method: "POST",
      body: text === undefined ? {} : { text },
      timeout: 60000,
    }),
  shareProject: (id) => request(`/projects/${id}/share`, { method: "POST" }),
  // force=true is only used after the workspace warning modal has named the
  // unpriced variables; the safe path keeps the server-side gates.
  acceptProject: (id, { force = false } = {}) =>
    request(`/projects/${id}/accept${force ? "?force=true" : ""}`, { method: "POST" }),
  declineProject: (id) => request(`/projects/${id}/decline`, { method: "POST" }),
  // Returns an accepted or declined brief to active review. Nothing is deleted.
  reopenBrief: (id) => request(`/briefs/${id}/reopen`, { method: "POST" }),

  // ── Round 3 ──────────────────────────────────────────────────────────────
  // Rotating sample bank. excludeIds lists every sample already seen, so the
  // server can avoid repeats across clicks, modals and refreshes.
  getSampleBrief: (excludeIds = []) => {
    const ids = (Array.isArray(excludeIds) ? excludeIds : [excludeIds])
      .filter(Boolean)
      .map(String);
    const query = ids.length ? `?exclude_ids=${encodeURIComponent(ids.join(","))}` : "";
    return request(`/samples/brief${query}`, {
      auth: false,
      timeout: 12000,
      cache: "no-store",
    });
  },

  getBrief: (id) => request(`/briefs/${id}`),
  getSimilarBriefs: (id) => request(`/briefs/${id}/similar`),

  // The server enforces the same Scope Health gate as accept. A 409 carries
  // detail.blocking, so the caller can name every unpriced variable.
  generateSow: (id, { force = false } = {}) =>
    request(`/briefs/${id}/sow`, { method: "POST", body: { force }, timeout: 30000 }),
  getLatestSow: (id) => request(`/briefs/${id}/sow/latest`),

  getNegotiation: (id) => request(`/briefs/${id}/negotiation`),
  sendCounterRound: (id, payload) =>
    request(`/briefs/${id}/negotiation/counter`, {
      method: "POST",
      body: payload,
      timeout: 30000,
    }),

  getQaBrief: (token) => request(`/qa/${token}`, { auth: false, timeout: 20000 }),
  // Both client modes send the same body: `answers` for the Structured Form,
  // `reply` for Quick Reply, and an optional `notes` counter-proposal. The
  // server composes one evaluation text, so the live bar and the save agree.
  previewQaReply: (token, payload, signal) =>
    request(`/qa/${token}/preview`, {
      method: "POST",
      auth: false,
      body: payload,
      timeout: 12000,
      signal,
    }),
  submitQaTurn: (token, payload) =>
    request(`/qa/${token}`, {
      method: "POST",
      auth: false,
      body: payload,
      timeout: 30000,
    }),

  // The server groups the daily trend by calendar day, so it needs to know
  // which timezone those days belong to. getTimezoneOffset() is minutes behind
  // UTC (IST = -330); sending it keeps "today" from reporting as yesterday.
  telemetry: (tzOffset = new Date().getTimezoneOffset()) =>
    request(`/telemetry?tz_offset=${tzOffset}`, { auth: false, timeout: 12000 }),

  getPublicBrief: (token) =>
    request(`/public/${token}`, { auth: false, timeout: 20000 }),
  getMissingDetails: (identifier) =>
    request(`/projects/${identifier}/missing-details`, { auth: false, timeout: 20000 }),
  submitPublicAnswers: (token, answers, respondentEmail) =>
    request(`/public/${token}/answers`, {
      method: "POST",
      auth: false,
      body: { answers, respondent_email: respondentEmail || null },
      timeout: 30000,
    }),
};

export function isOfflineError(error) {
  return error instanceof ApiError && error.status === 0;
}
