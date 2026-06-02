# Country-Aware Calculator — Build Progress

Goal: a country-aware (CA + US) calculator stack — proven native here, then made
stampable, then embedded into directory verticals with "near you" funnels.

## Phase 1 — country-aware calculator live on doineedacalculator ✅ DONE (2026-06-02)
- `lib/calculators/affordability.ts` — `mortgageAffordability(inputs, country)` math
  backbone (CA + US branches per the math spec). Validated.
- `components/MortgageCalculator.tsx` — rewritten to wire the backbone with a live CA/US
  toggle, $/% down-payment, rate-as-input, property-tax/insurance rates, HOA/condo,
  US loan-type + stretch-DTI, country-correct labels & warnings, "Find a mortgage broker
  near you" CTA.
- Fixed the legacy CA function's semi-annual compounding bug (committed `7addea7`).
- VALIDATION (both passed, no devtools):
  - Math unit-check: US §3.6 worked example exact ($385,041 / PITI $2,800 / front-end /
    conforming / note-rate 6.5% / PMI $144); CA (stress 8.5%, CMHC insured + ~$13,115
    premium, semi-annual periodic 0.005345 < naive r/12 0.005417).
  - Playwright vs `next build && next start`: CA $472,751/$3,491 (stress label, insured)
    ↔ US $377,033/$2,800 (note-rate label, conforming) — toggle recomputes live, labels
    switch. ALL PASS.

## Phase 2 — extract to canonical, stampable module (NEXT)
- Move the math + the calculator component to `~/empire/lib/calculators/` as a canonical,
  stampable unit. Remove the superseded `mortgage-affordability.ts` (CA-only) once nothing
  imports it. Add a stamper entry.
- Decide the US broker-funnel target (currently a "coming soon" placeholder for US).

## Phase 3 — stamp into directory verticals (LATER)
- Stamp the country-aware calculator into mortgage / real-estate / notary verticals,
  one at a time, each with a "Find a [pro] near you" funnel CTA into that directory.
- Per-vertical: default country from the embed's `defaultCountry`, keep the user-facing
  CA/US toggle.

## Notes / open
- `[REVIEW ANNUALLY]` constants in `affordability.ts` (FHFA limits, CMHC tiers, MQR).
- Future calculators (closing cost, renovation, etc.) each get their own CA/US branch;
  closing-cost diverges hardest (CA land-transfer tax vs US title insurance + recording).
