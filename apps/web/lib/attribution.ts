/**
 * Content-attribution shim — which post, in which channel, brought this
 * session. Privacy-lean by construction: a coarse channel code captured
 * once from the landing URL (`?src=fb-import-p7`), kept in sessionStorage
 * (gone when the tab closes — never a persistent cross-session identifier),
 * attached to funnel events as a plain `src` prop. Strictly validated: the
 * marker is a channel label, never user-supplied free text.
 *
 * First-touch semantics: the FIRST src a session lands with wins and is
 * never overwritten — the analysis question is "what brought them," not
 * "what did they click last."
 */

const STORAGE_KEY = 'diversifi-attr-src';

/** Channel codes: lowercase alnum + dash, 2–32 chars (e.g. x-cedi-p1, wa-p2). */
const SRC_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/;

export function isValidSourceMarker(value: unknown): value is string {
  return typeof value === 'string' && SRC_PATTERN.test(value);
}

/**
 * Read the landing URL once at app boot. Returns the captured marker or null.
 * Idempotent — later calls in the same session never overwrite first touch.
 */
export function captureLandingSource(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const existing = sessionStorage.getItem(STORAGE_KEY);
    if (existing) return existing;
    const raw = new URLSearchParams(window.location.search).get('src');
    if (!isValidSourceMarker(raw)) return null;
    sessionStorage.setItem(STORAGE_KEY, raw);
    return raw;
  } catch {
    return null;
  }
}

/** The session's first-touch marker, if one was ever captured. */
export function sessionSource(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    return isValidSourceMarker(value) ? value : null;
  } catch {
    return null;
  }
}
