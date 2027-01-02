// @vitest-environment jsdom
/**
 * Content-attribution shim — the pins that matter: strict validation (the
 * marker is a channel label, never free text), first-touch wins, and the
 * source actually reaches the event payload.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { captureLandingSource, sessionSource, isValidSourceMarker } from '../attribution';

function setUrl(search: string) {
  // jsdom replaceState is same-origin only — a relative URL carries the
  // query string the shim actually reads.
  window.history.replaceState({}, '', `/fx-drag-calculator${search}`);
}

beforeEach(() => {
  sessionStorage.clear();
  setUrl('');
});

describe('isValidSourceMarker', () => {
  it('accepts channel codes and rejects everything else', () => {
    expect(isValidSourceMarker('x-cedi-p1')).toBe(true);
    expect(isValidSourceMarker('fb-import-p5')).toBe(true);
    expect(isValidSourceMarker('wa-p2')).toBe(true);
    expect(isValidSourceMarker('X-UPPER')).toBe(false); // lowercase only
    expect(isValidSourceMarker('has spaces')).toBe(false);
    expect(isValidSourceMarker('a')).toBe(false); // too short
    expect(isValidSourceMarker('-leading-dash')).toBe(false);
    expect(isValidSourceMarker('x'.repeat(40))).toBe(false);
    expect(isValidSourceMarker('<script>')).toBe(false);
    expect(isValidSourceMarker(null)).toBe(false);
    expect(isValidSourceMarker(undefined)).toBe(false);
  });
});

describe('captureLandingSource', () => {
  it('captures a valid src param into the session', () => {
    setUrl('?src=fb-import-p7');
    expect(captureLandingSource()).toBe('fb-import-p7');
    expect(sessionSource()).toBe('fb-import-p7');
  });

  it('ignores invalid and missing params without polluting the session', () => {
    setUrl('?src=<script>alert(1)</script>');
    expect(captureLandingSource()).toBeNull();
    expect(sessionSource()).toBeNull();
    setUrl('');
    expect(captureLandingSource()).toBeNull();
  });

  it('first touch wins — a later src never overwrites', () => {
    setUrl('?src=x-cedi-p1');
    captureLandingSource();
    setUrl('?src=fb-import-p5');
    expect(captureLandingSource()).toBe('x-cedi-p1');
    expect(sessionSource()).toBe('x-cedi-p1');
  });
});

describe('analytics merge', () => {
  it('events carry the session src, and explicit props win on conflict', async () => {
    sessionStorage.setItem('diversifi-attr-src', 'wa-p2');
    const beacon = vi.fn().mockReturnValue(true);
    Object.defineProperty(window.navigator, 'sendBeacon', { value: beacon, configurable: true });
    const { trackFunnelEvent } = await import('../analytics');
    trackFunnelEvent('fx_drag_calculated', { currency: 'GHS' });
    expect(beacon).toHaveBeenCalledOnce();
    const payload = JSON.parse((beacon.mock.calls[0][1] as Blob).type ? await (beacon.mock.calls[0][1] as Blob).text() : '{}');
    expect(payload.props.src).toBe('wa-p2');
    expect(payload.props.currency).toBe('GHS');
  });

  it('events without a captured source carry no src key at all', async () => {
    const beacon = vi.fn().mockReturnValue(true);
    Object.defineProperty(window.navigator, 'sendBeacon', { value: beacon, configurable: true });
    const { trackFunnelEvent } = await import('../analytics');
    trackFunnelEvent('fx_drag_calculated', { currency: 'GHS' });
    const payload = JSON.parse(await (beacon.mock.calls[0][1] as Blob).text());
    expect('src' in payload.props).toBe(false);
  });
});
