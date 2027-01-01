import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PlanPreviewCard } from '../PlanPreviewCard';
import { getPlanPreview } from '../plan-preview';

vi.mock('@/components/shared/TokenIcon', () => ({ TokenIcon: () => null }));


afterEach(cleanup);

describe('allocation preview', () => {
  it('states the example and both allocation denominators', () => {
    render(<PlanPreviewCard preview={getPlanPreview({ archetypeId: 'africapitalism', savingsAmount: 15000000 })} currencyPrefix="NGN " />);
    expect(screen.getByText(/Example:/)).toHaveTextContent('Example: 20% of NGN 15,000,000 allocated');
    expect(screen.getByText('Shares within that allocation')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inspect US dollar · Savings core, 45% of the allocation/ })).toBeInTheDocument();
  });

  it('explains each asset as its own object with an honest risk line', async () => {
    render(<PlanPreviewCard preview={getPlanPreview({ archetypeId: 'africapitalism', savingsAmount: 15000000 })} />);
    const chip = screen.getByRole('button', { name: /Inspect US dollar · Savings core/ });
    fireEvent.click(chip);
    // The selected asset becomes the object: name, slice share (the
    // preview slice — never a recomputed number), region, verbatim why,
    // one honest risk line, and a visible preview-only marker.
    expect(await screen.findByRole('heading', { name: 'US dollar' })).toBeInTheDocument();
    expect(document.querySelector('.text-4xl.font-black')?.textContent).toBe('45%');
    expect(screen.getByText(/· Preview only/)).toBeInTheDocument();
    expect(screen.getByText(/Liquid dollar core/)).toBeInTheDocument();
    expect(screen.getByText('Peg, issuer and liquidity risks remain.')).toBeInTheDocument();
    // Chips stay mounted so switching assets is one tap.
    fireEvent.click(screen.getByRole('button', { name: /Inspect Gold/ }));
    expect(await screen.findByRole('heading', { name: 'Gold' })).toBeInTheDocument();
    expect(screen.getByText('Gold prices, issuer reliability and liquidity can affect this holding.')).toBeInTheDocument();
    // Back restores the rest header and returns focus to the chip.
    fireEvent.click(screen.getByRole('button', { name: '← Allocation' }));
    expect(await screen.findByText(/Example:/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inspect US dollar · Savings core/ })).toBeInTheDocument();
  });

  it('an allocation-free preview shows the honest fallback, not blank chrome', () => {
    render(<PlanPreviewCard preview={{ ...getPlanPreview({ archetypeId: 'africapitalism', savingsAmount: 15000000 }), slices: [] }} />);
    expect(screen.getByText('Set your own allocation in Shield. No wallet needed to explore.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Inspect/ })).toBeNull();
  });
});
