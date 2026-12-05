const CONFIGURED = (import.meta.env.VITE_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");

/**
 * Origin used in shareable client links. Defaults to wherever the app is being
 * viewed; set VITE_PUBLIC_APP_URL when that origin is not reachable by clients
 * (localhost, 127.0.0.1, a LAN address behind a firewall).
 */
export const publicOrigin = CONFIGURED || (typeof window !== "undefined" ? window.location.origin : "");

export function isLocalOrigin(origin = publicOrigin) {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local")
    );
  } catch {
    return false;
  }
}

export function clientQaUrl(token, origin = publicOrigin) {
  if (!token) return "";
  return `${origin}/q/${token}`;
}
