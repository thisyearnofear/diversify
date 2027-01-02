/**
 * Strategy (philosophy) catalogue — the plain data array, pure and
 * edge-safe so share cards (`/api/og/plan-card`) can derive content
 * without pulling React/context. `useFinancialStrategies` re-exports it.
 */
import type { FinancialStrategy } from '@diversifi/shared/src/types/strategy';

export interface Strategy {
    id: FinancialStrategy;
    name: string;
    nativeName?: string;
    icon: string;
    tagline: string;
    description: string;
    values: string[];
    example: string;
    regions: string[];
}

export const STRATEGIES: Strategy[] = [
    {
        id: 'africapitalism',
        name: 'Africapitalism',
        nativeName: 'Ubuntu Economics',
        icon: '🌍',
        tagline: 'Build the motherland',
        description: 'Protect savings from local-currency debasement so wealth stays in African hands. Gold-anchored, with your home currency exposure measured — never a bet against your own economy.',
        values: ['Community wealth', 'Pan-African unity', 'Local development'],
        example: 'Dollar core, gold anchor, compounding treasury yield',
        regions: ['Africa'],
    },
    {
        id: 'buen_vivir',
        name: 'Buen Vivir',
        nativeName: 'Good Living',
        icon: '🌎',
        tagline: 'Live in harmony',
        description: 'Balance material wealth with community well-being. Stability first, shared upside compounding for the collective.',
        values: ['Collective prosperity', 'Regional integration', 'Harmony with nature'],
        example: 'Dollar stability, gold anchor, shared treasury yield',
        regions: ['Latin America'],
    },
    {
        id: 'pan_caribbean',
        name: 'Pan-Caribbean',
        nativeName: 'One Caribbean',
        icon: '🏝️',
        tagline: 'Weather every storm',
        description: 'Protect purchasing power against imported inflation, FX scarcity, and hurricane disruption. USD-pegged savings core with a gold hedge, tuned to CARICOM economies.',
        values: ['Regional resilience', 'Diaspora corridors', 'Disaster-proof savings'],
        example: 'USDC/cUSD core, USDY yield, PAXG food-shock hedge',
        regions: ['Caribbean'],
    },
    {
        id: 'confucian',
        name: 'Family Wealth',
        nativeName: 'Confucian Economics',
        icon: '🏮',
        tagline: 'Honor generations',
        description: 'Build multi-generational family wealth through thrift, education, and long-term thinking. Support family obligations.',
        values: ['Filial piety', 'Long-term planning', 'Family first'],
        example: 'High savings, education funds, family pooling',
        regions: ['East Asia'],
    },
    {
        id: 'gotong_royong',
        name: 'Mutual Aid',
        nativeName: 'Community Cooperation',
        icon: '🤝',
        tagline: 'Support community',
        description: 'Mutual cooperation and shared prosperity. Optimize remittances and support family across borders.',
        values: ['Community support', 'Remittances', 'Shared responsibility'],
        example: 'Yield-forward dollar savings, family pooling',
        regions: ['Southeast Asia'],
    },
    {
        id: 'islamic',
        name: 'Islamic Finance',
        nativeName: 'Sharia-Compliant',
        icon: '☪️',
        tagline: 'Wealth as trust',
        // Riba-free by structure, not by certification: no interest anywhere
        // in the plan. Compliance is a claim only a scholar board can make —
        // until one reviews it, the copy says what the structure does, no more.
        description: 'Riba-free by structure. No interest anywhere — a dollar floor leads, gold is an optional asset-backed layer.',
        values: ['No riba', 'Asset-backed', 'Floor-first'],
        example: 'Dollar floor, optional gold (PAXG), no interest',
        regions: ['Middle East', 'North Africa', 'Global'],
    },
    {
        id: 'global',
        name: 'Global Diversification',
        icon: '🌐',
        tagline: 'Spread worldwide',
        description: 'Diversify across the hard assets that actually trade at scale. Hedge currency risk without stranding savings in illiquid markets.',
        values: ['Risk hedging', 'Global exposure', 'Currency diversification'],
        example: 'Dollars, euros, gold, and treasury yield',
        regions: ['Global'],
    },
    {
        id: 'custom',
        name: 'Custom plan',
        icon: '🎯',
        tagline: 'Your own path',
        description: 'Define your own financial philosophy. Mix and match approaches that align with your unique goals.',
        values: ['Personal autonomy', 'Flexible approach', 'Self-directed'],
        example: 'Choose your own allocation strategy',
        regions: ['Global'],
    },
];
