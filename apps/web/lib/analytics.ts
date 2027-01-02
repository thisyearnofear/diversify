/**
 * First-party funnel tracking. Fire-and-forget, privacy-lean:
 * anonymous per-browser session id, allowlisted events (see
 * models/FunnelEvent.ts), coarse string props only, Do Not Track
 * respected. Never throws, never blocks rendering.
 */

import { apiUrl } from '@/lib/api-url';
import { sessionSource } from '@/lib/attribution';

const SESSION_KEY = 'diversifi-anon-session';

function sessionId(): string | null {
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export function trackFunnelEvent(event: string, props?: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  if (navigator.doNotTrack === '1') return;
  const id = sessionId();
  if (!id) return;

  // First-touch content attribution: the channel code captured at landing
  // rides every event in the session — analysis dedupes by sessionId. Never
  // overrides an explicit prop the caller set.
  const src = sessionSource();
  const mergedProps = src ? { src, ...props } : props;
  const body = JSON.stringify({ sessionId: id, event, props: mergedProps });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon(apiUrl('/api/analytics/event'), new Blob([body], { type: 'application/json' }));
    } else {
      void fetch(apiUrl('/api/analytics/event'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Analytics must never break the app.
  }
}
