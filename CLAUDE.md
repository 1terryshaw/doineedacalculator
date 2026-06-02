# doineedacalculator — CLAUDE.md

Standalone financial-calculator site (Next.js 14 App Router, Tailwind). Pilot host for
the empire's **country-aware** calculator stack.

## Mortgage Affordability — dual-country (CA + US)

The math is the asset; the UI is the skin.

- **Math backbone:** `lib/calculators/affordability.ts` —
  `mortgageAffordability(inputs: AffordabilityInputs, country: 'CA' | 'US'): AffordabilityResult`.
  One function, two branches:
  - **CA:** stress test (`max(5.25%, rate+2%)`), GDS/TDS (39/44%), **semi-annual
    compounding** `(1+r/2)^(1/6)-1` (NOT r/12), CMHC premium baked into principal,
    tiered down-payment minimums, insurable ≤ $1.5M.
  - **US:** note rate (no stress test), 28/36 DTI (+ stretch ~45%), monthly compounding,
    PMI (conventional) / FHA MIP, conforming→jumbo ceilings, FHA limits.
  - Solve: closed-form for %-down, binary search for fixed-$ down.
- **UI:** `components/MortgageCalculator.tsx` — `'use client'`. CA/US toggle recomputes
  live via `useMemo`. Country-correct labels (CMHC vs PMI, stress vs note rate, GDS/TDS
  vs front/back). Result CTA = "Find a Mortgage Broker Near You" (CA → findmymortgagebroker.ca;
  US funnel pending Phase 3).
- **Old CA-only `lib/calculators/mortgage-affordability.ts`** is superseded by the
  backbone (still present, no longer imported — slated for removal/canonicalization in Phase 2).

## RULES
- **Interest rate is ALWAYS a user input.** Never an API call, never a baked default that
  can go stale.
- **No external keys** for the math — it's pure arithmetic.
- Constants that reset annually are flagged **[REVIEW ANNUALLY]** in `affordability.ts`
  (FHFA conforming limits, CMHC tiers, Bank-of-Canada MQR).
- Validation before edits: math unit-check vs the spec worked example (US: $10k/mo,
  $500 debts, 10% down, 6.5%/30yr, tax 1.1%, ins 0.35%, PMI 0.5% → ~$385k, PITI ~$2,800,
  front-end binds) + Playwright against `next build && next start` (NOT jsdom).

## Country-neutralization (TDL #473)
Marketing copy is country-neutral; CMHC/stress-test references are functional, not
marketing. The weekly auto-audit guardrail (`tdl-repo/auto-audit/country_neutralization_check.py`)
flags any re-introduction of hero trust badges / country-scope marketing.

## Dev
```bash
npm run dev      # local
npm run build    # production build
npm run start    # serve build (pick a free port: -p <port>)
```

See `PROGRESS.md` for the country-aware-calculator roadmap (Phases 1–3).
