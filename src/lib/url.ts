/**
 * URL validation & normalization helpers shared across API routes and UI.
 *
 * Explicitly restricts links to safe web/mail schemes (http:, https:, mailto:)
 * and device endpoints to http:/https:, blocking javascript:, data:, file:, etc.
 */

const BLOCKED_SCHEME = /^(javascript|data|vbscript|file|blob):/i;

/**
 * Normalize and validate a user-entered tile URL.
 * Defaults bare hostnames/IPs (e.g. "192.168.1.10:8096", "localhost:3000") to
 * http://, allows http:, https:, and mailto:, and returns null for unsafe or
 * malformed values.
 */
export function normalizeTileUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (BLOCKED_SCHEME.test(trimmed)) return null;

  const candidate =
    /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)
      ? trimmed
      : `http://${trimmed}`;

  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "mailto:") {
      return null;
    }
    if ((u.protocol === "http:" || u.protocol === "https:") && !u.hostname) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Validate a device endpoint URL (pier-agent or Proxmox VE API).
 * Requires an explicit http:// or https:// URL with a non-empty hostname.
 */
export function validateHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) return null;
    return trimmed;
  } catch {
    return null;
  }
}

/** Return the normalized origin (scheme + host + port) of an HTTP(S) URL, or null. */
export function urlOrigin(raw: string): string | null {
  try {
    return new URL(raw.trim()).origin;
  } catch {
    return null;
  }
}

/**
 * Defensive client-side href guard: returns the URL only if its scheme is
 * http:, https:, or mailto:, preventing script execution from legacy/tampered rows.
 */
export function safeHref(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  return undefined;
}
