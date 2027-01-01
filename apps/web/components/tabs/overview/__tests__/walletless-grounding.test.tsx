// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const { features } = vi.hoisted(() => ({
  features: { PRIVY_ENABLED: true, PRIVY_APP_ID: 'app' },
}));
vi.mock('../../../../config/features', () => ({ WALLET_FEATURES: features }));
const { track, provenanceOverride } = vi.hoisted(() => ({
  track: vi.fn(),
  provenanceOverride: { current: null as null | ((code: string) => unknown) },
}));
vi.mock('@/lib/analytics', () => ({ trackFunnelEvent: track }));
vi.mock('@diversifi/shared/src/constants/token-provenance', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@diversifi/shared/src/constants/token-provenance')>();
  return {
    ...orig,
    provenanceFor: (code: string) =>
      provenanceOverride.current ? provenanceOverride.current(code) : orig.provenanceFor(code),
  };
});

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  readonly options: IntersectionObserverInit | undefined;
  private readonly callback: IntersectionObserverCallback;
  disconnected = false;
  constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = cb;
    this.options = options;
    MockIntersectionObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
  takeRecords() {
    return [];
  }
  emit(entry: Partial<IntersectionObserverEntry>) {
    this.callback([entry as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

function lastObserver() {
  const io = MockIntersectionObserver.instances.at(-1);
  if (!io) throw new Error('expected an IntersectionObserver');
  return io;
}

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

beforeEach(() => {
  track.mockClear();
  MockIntersectionObserver.instances = [];
  provenanceOverride.current = null;
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  setVisibilityState('visible');
});

afterEach(() => {
  vi.unstubAllGlobals();
  setVisibilityState('visible');
});

import { SignInPrimer } from '../SignInPrimer';

describe('SignInPrimer', () => {
  it('keeps the sheet closed until asked, then states the trust facts', () => {
    render(<SignInPrimer />);
    expect(screen.queryByTestId('sign-in-primer')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What happens when I sign in?' }));
    expect(track).toHaveBeenCalledWith('sign_in_primer_opened', { source: 'home_walletless' });
    const sheet = screen.getByTestId('sign-in-primer');
    expect(sheet).toHaveTextContent('DiversiFi holds nothing');
    expect(sheet).toHaveTextContent('Sign in with email or a social account');
    expect(sheet).toHaveTextContent('Nothing moves without you');
  });

  it('does not promise email sign-in when it is not configured', () => {
    features.PRIVY_ENABLED = false;
    render(<SignInPrimer />);
    fireEvent.click(screen.getByRole('button', { name: 'What happens when I sign in?' }));
    expect(screen.getByTestId('sign-in-primer')).not.toHaveTextContent('email');
    features.PRIVY_ENABLED = true;
  });
});
