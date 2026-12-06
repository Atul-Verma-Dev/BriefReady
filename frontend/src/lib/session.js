const COOKIE_NAME = "br_session";
const STORAGE_KEY = "br_session_id";
const ONE_YEAR = 60 * 60 * 24 * 365;

function readCookie(name) {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const match = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return match ? decodeURIComponent(match.slice(prefix.length)) : null;
}

function writeCookie(name, value, maxAge = ONE_YEAR) {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function fallbackUuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Frictionless entry: every visitor gets a stable, silent session UUID.
 * The cookie survives refreshes; localStorage is a belt-and-braces fallback.
 */
export function ensureSession() {
  let id = readCookie(COOKIE_NAME);
  if (!id) {
    try {
      id = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      id = null;
    }
  }
  if (!id || !UUID_PATTERN.test(id)) {
    id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : fallbackUuid();
  }
  writeCookie(COOKIE_NAME, id);
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* storage can be blocked — the cookie is enough */
  }
  return id;
}

export let sessionId = ensureSession();

/** Drop the anonymous UUID entirely so the next load starts a clean workspace. */
export function clearSession() {
  if (typeof document !== "undefined") {
    document.cookie = `${COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
  }
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage can be blocked */
  }
}

/**
 * Start a brand-new anonymous session in this tab (used by "Switch Account").
 * Importers read the live binding, so every later API call uses the new UUID.
 */
export function renewSession() {
  clearSession();
  sessionId = ensureSession();
  return sessionId;
}

export function shortSession(id = sessionId, length = 8) {
  return id.replace(/-/g, "").slice(0, length).toUpperCase();
}
