// Mortgage affordability — shared dual-country math backbone.
// One function, two country branches (see CALCULATOR-MATH-SPEC). The math is the
// asset; the UI is the skin. Rate is ALWAYS a live input — never bake a default.
//
// US branch verified against the spec §3.6 worked example.
// CA branch uses semi-annual compounding (Canadian fixed mortgages) — NOT r/12.

export type Country = "US" | "CA";

export interface AffordabilityInputs {
  grossMonthlyIncome: number; // gross, before tax
  monthlyDebts: number; // car, student, cards (min payments)
  downPayment: number; // dollars OR fraction — see downPaymentIsPct
  downPaymentIsPct: boolean;
  annualRate: number; // contract/note rate, e.g. 0.065 — LIVE INPUT
  termYears: number; // US default 30, CA default 25
  propertyTaxRate: number; // annual, fraction of home value
  annualInsuranceRate: number; // annual, fraction of home value
  hoaOrCondoMonthly: number; // US HOA / CA condo fees (CA counts 50% in ratios)
  frontEndDTI?: number; // override (US front / CA GDS)
  backEndDTI?: number; // override (US back / CA TDS)
  loanType?: "conventional" | "fha" | "va"; // US only
}

export interface AffordabilityResult {
  maxHomePrice: number;
  maxLoanAmount: number;
  monthlyPayment: number; // PITI (+ PMI/MI, + HOA/condo)
  breakdown: {
    principalInterest: number;
    tax: number;
    insurance: number;
    mortgageInsurance: number; // US: monthly PMI/MIP. CA: 0 (premium baked into principal)
    hoa: number;
  };
  bindingConstraint: "front-end" | "back-end";
  loanClass: string;
  qualifyingRateUsed: number; // US = note rate; CA = stress rate (both annual fractions)
  warnings: string[];
}

// ── Constants (§6) ──────────────────────────────────────────────────────────
// US conforming/FHA limits — FHFA 2026. [REVIEW ANNUALLY — resets each Nov/Dec]
const US_CONFORMING_BASELINE = 832_750;
const US_HIGH_COST_CEILING = 1_249_125;
const US_FHA_FLOOR = Math.round(US_CONFORMING_BASELINE * 0.65); // ≈ 541,287 — derive
const US_FHA_CEILING = US_HIGH_COST_CEILING;
const US_DEFAULT_FRONT_DTI = 0.28;
const US_DEFAULT_BACK_DTI = 0.36;
const US_PMI_DEFAULT = 0.005; // 0.5%/yr conventional, LTV+credit dependent
const US_FHA_UPFRONT_MIP = 0.0175; // financed into loan
const US_FHA_ANNUAL_MIP = 0.0055;

const CA_MQR_FLOOR = 0.0525; // Bank of Canada minimum qualifying rate [REVIEW]
const CA_DEFAULT_GDS = 0.39; // insured [REVIEW]
const CA_DEFAULT_TDS = 0.44; // insured [REVIEW]
const CA_INSURABLE_PRICE_CAP = 1_500_000; // CMHC only ≤ $1.5M (changed 2024-12-15)

// ── Shared helpers (§2) ───────────────────────────────────────────────────────
/** Periodic rate. US compounds monthly; CA fixed mortgages compound SEMI-ANNUALLY. */
function periodicRate(annualRate: number, country: Country): number {
  if (country === "CA") return Math.pow(1 + annualRate / 2, 1 / 6) - 1;
  return annualRate / 12;
}

/** Amortization factor: i(1+i)^n / ((1+i)^n − 1). */
function amortFactor(i: number, n: number): number {
  if (i === 0) return 1 / n;
  const p = Math.pow(1 + i, n);
  return (i * p) / (p - 1);
}

/** CA CMHC premium (% of loan, financed into principal). 0 if ≥20% down. */
function cmhcPremiumRate(downFraction: number): number {
  if (downFraction >= 0.2) return 0;
  if (downFraction >= 0.15) return 0.028;
  if (downFraction >= 0.1) return 0.031;
  if (downFraction >= 0.05) return 0.04;
  return 0.04; // <5% not permitted; caller warns
}

/** CA tiered minimum down payment for a given price. */
function caMinDownPayment(price: number): number {
  if (price <= 500_000) return price * 0.05;
  if (price <= CA_INSURABLE_PRICE_CAP) return 500_000 * 0.05 + (price - 500_000) * 0.1;
  return 500_000 * 0.05 + 1_000_000 * 0.1 + (price - CA_INSURABLE_PRICE_CAP) * 0.2;
}

// ── Per-branch monthly carrying-cost model at a given price + down fraction ──
interface CarryModel {
  qualifyingPITI: number; // housing cost counted in the ratio envelope
  displayPITI: number; // full monthly cost shown to the user
  principalInterest: number;
  tax: number;
  insurance: number;
  mortgageInsurance: number;
  hoa: number;
  maxLoanAmount: number;
}

function carryUS(price: number, d: number, inp: AffordabilityInputs): CarryModel {
  const n = inp.termYears * 12;
  const noteFactor = amortFactor(periodicRate(inp.annualRate, "US"), n);
  const loanType = inp.loanType ?? "conventional";
  const ltv = 1 - d;

  let upfront = 0;
  let annualMI = 0;
  if (loanType === "fha") {
    upfront = US_FHA_UPFRONT_MIP;
    annualMI = US_FHA_ANNUAL_MIP;
  } else if (loanType === "va") {
    annualMI = 0; // VA funding fee can be financed; omitted here
  } else {
    annualMI = ltv > 0.8 ? US_PMI_DEFAULT : 0; // PMI only below 20% down
  }

  const loanBase = price * (1 - d);
  const financedLoan = loanBase * (1 + upfront);
  const pi = financedLoan * noteFactor;
  const tax = (price * inp.propertyTaxRate) / 12;
  const insurance = (price * inp.annualInsuranceRate) / 12;
  const mi = (financedLoan * annualMI) / 12;
  const hoa = inp.hoaOrCondoMonthly;
  const piti = pi + tax + insurance + mi + hoa;
  return {
    qualifyingPITI: piti, // US: full PITI is the ratio basis
    displayPITI: piti,
    principalInterest: pi,
    tax,
    insurance,
    mortgageInsurance: mi,
    hoa,
    maxLoanAmount: financedLoan,
  };
}

function carryCA(price: number, d: number, inp: AffordabilityInputs): CarryModel {
  const n = inp.termYears * 12;
  const stressAnnual = Math.max(CA_MQR_FLOOR, inp.annualRate + 0.02);
  const stressFactor = amortFactor(periodicRate(stressAnnual, "CA"), n);
  const contractFactor = amortFactor(periodicRate(inp.annualRate, "CA"), n);

  const premium = price <= CA_INSURABLE_PRICE_CAP ? cmhcPremiumRate(d) : 0;
  const loanBase = price * (1 - d);
  const insuredLoan = loanBase * (1 + premium);

  const tax = (price * inp.propertyTaxRate) / 12;
  const insurance = (price * inp.annualInsuranceRate) / 12;
  const halfCondo = inp.hoaOrCondoMonthly * 0.5; // CA counts 50% of condo fees

  // Qualifying ratio uses the STRESS rate; GDS basis = P&I + tax + 50% condo.
  const piQual = insuredLoan * stressFactor;
  const qualifyingPITI = piQual + tax + halfCondo;

  // Displayed payment uses the CONTRACT rate.
  const pi = insuredLoan * contractFactor;
  const displayPITI = pi + tax + insurance + inp.hoaOrCondoMonthly;
  return {
    qualifyingPITI,
    displayPITI,
    principalInterest: pi,
    tax,
    insurance,
    mortgageInsurance: 0, // CMHC is one-time, baked into principal (insuredLoan)
    hoa: inp.hoaOrCondoMonthly,
    maxLoanAmount: insuredLoan,
  };
}

// ── Main ─────────────────────────────────────────────────────────────────────
export function mortgageAffordability(
  inp: AffordabilityInputs,
  country: Country,
): AffordabilityResult {
  const warnings: string[] = [];
  const frontDTI = inp.frontEndDTI ?? (country === "CA" ? CA_DEFAULT_GDS : US_DEFAULT_FRONT_DTI);
  const backDTI = inp.backEndDTI ?? (country === "CA" ? CA_DEFAULT_TDS : US_DEFAULT_BACK_DTI);

  // DTI envelope (§2): the binding cap on qualifying housing cost.
  const frontCap = inp.grossMonthlyIncome * frontDTI;
  const backCap = inp.grossMonthlyIncome * backDTI - inp.monthlyDebts;
  const maxPITI = Math.min(frontCap, backCap);
  const bindingConstraint: "front-end" | "back-end" =
    frontCap <= backCap ? "front-end" : "back-end";

  const carry = country === "CA" ? carryCA : carryUS;

  let price: number;
  if (inp.downPaymentIsPct) {
    // Closed-form: carry cost is linear in price at a fixed down fraction.
    const d = inp.downPayment;
    const unit = carry(1, d, inp); // qualifyingPITI at price=1 minus the price-invariant hoa/condo piece
    // qualifyingPITI(price) = price * slope + fixedHoaPiece
    const fixedHoaPiece = country === "CA" ? inp.hoaOrCondoMonthly * 0.5 : inp.hoaOrCondoMonthly;
    const slope = unit.qualifyingPITI - fixedHoaPiece; // per-dollar-of-price cost
    price = (maxPITI - fixedHoaPiece) / slope;
  } else {
    // Fixed-$ down: loan = price − downPayment is not proportional → binary search.
    let lo = inp.downPayment;
    let hi = inp.downPayment + maxPITI * 12 * inp.termYears; // generous ceiling
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      const d = inp.downPayment / mid;
      if (carry(mid, d, inp).qualifyingPITI > maxPITI) hi = mid;
      else lo = mid;
    }
    price = lo;
  }

  if (!isFinite(price) || price <= 0) {
    return {
      maxHomePrice: 0,
      maxLoanAmount: 0,
      monthlyPayment: 0,
      breakdown: { principalInterest: 0, tax: 0, insurance: 0, mortgageInsurance: 0, hoa: 0 },
      bindingConstraint,
      loanClass: "none",
      qualifyingRateUsed: inp.annualRate,
      warnings: ["Income does not support a mortgage after debts and housing costs."],
    };
  }

  const dFinal = inp.downPaymentIsPct ? inp.downPayment : inp.downPayment / price;
  const m = carry(price, dFinal, inp);

  // ── Country-specific program limits + classification ──
  let loanClass: string;
  let qualifyingRateUsed: number;
  if (country === "US") {
    qualifyingRateUsed = inp.annualRate; // note rate — NO stress test
    const loanType = inp.loanType ?? "conventional";
    if (loanType === "fha") {
      loanClass = "fha";
      if (m.maxLoanAmount > US_FHA_CEILING)
        warnings.push("Exceeds FHA loan ceiling — not FHA-eligible at this price.");
      else if (m.maxLoanAmount < US_FHA_FLOOR)
        loanClass = "fha (below floor — local FHA limit may be higher)";
    } else if (m.maxLoanAmount > US_HIGH_COST_CEILING) {
      loanClass = "jumbo";
      warnings.push("Exceeds the high-cost conforming ceiling — jumbo terms differ.");
    } else if (m.maxLoanAmount > US_CONFORMING_BASELINE) {
      loanClass = "conforming (high-cost area only)";
      warnings.push(
        "Above the conforming baseline — only conforming in designated high-cost counties; otherwise jumbo.",
      );
    } else {
      loanClass = "conforming";
    }
    if (dFinal < 0.2 && loanType === "conventional")
      warnings.push("Below 20% down — PMI applies until 78–80% LTV.");
  } else {
    const stressAnnual = Math.max(CA_MQR_FLOOR, inp.annualRate + 0.02);
    qualifyingRateUsed = stressAnnual;
    const minDown = caMinDownPayment(price);
    const downDollars = inp.downPaymentIsPct ? inp.downPayment * price : inp.downPayment;
    if (downDollars < minDown - 1)
      warnings.push(
        `Down payment below the CA tiered minimum (~$${Math.round(minDown).toLocaleString()}).`,
      );
    if (dFinal < 0.2) {
      if (price > CA_INSURABLE_PRICE_CAP) {
        loanClass = "uninsurable (price > $1.5M needs ≥20% down)";
        warnings.push("Homes over $1.5M cannot be insured — 20% down is required.");
      } else {
        loanClass = "insured";
        const premiumDollars = price * (1 - dFinal) * cmhcPremiumRate(dFinal);
        warnings.push(
          `CMHC premium ~$${Math.round(premiumDollars).toLocaleString()} added to the mortgage.`,
        );
      }
    } else {
      loanClass = "conventional";
    }
  }

  return {
    maxHomePrice: Math.floor(price),
    maxLoanAmount: Math.round(m.maxLoanAmount),
    monthlyPayment: Math.round(m.displayPITI),
    breakdown: {
      principalInterest: Math.round(m.principalInterest),
      tax: Math.round(m.tax),
      insurance: Math.round(m.insurance),
      mortgageInsurance: Math.round(m.mortgageInsurance),
      hoa: Math.round(m.hoa),
    },
    bindingConstraint,
    loanClass,
    qualifyingRateUsed,
    warnings,
  };
}
