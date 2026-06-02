'use client';

import { useState, useMemo, useCallback, type FormEvent } from 'react';
import { Calculator, RotateCcw, ArrowRight, Lock, Mail, AlertTriangle } from 'lucide-react';
import {
  mortgageAffordability,
  type AffordabilityInputs,
  type AffordabilityResult,
  type Country,
} from '@/lib/calculators/affordability';
import { captureLead } from '@/app/actions/capture-lead';
import AdSense from '@/components/AdSense';

// ── UI input shape (percent/dollar units; converted to the lib's fractions below) ──
interface UIInputs {
  annualIncome: number;
  monthlyDebt: number;
  downPayment: number; // dollars OR percent, per downPaymentIsPct
  downPaymentIsPct: boolean;
  interestRate: number; // percent, e.g. 6.5 — USER INPUT, never defaulted from a feed
  termYears: number;
  propertyTaxRatePct: number; // percent of home value, e.g. 1.1
  insuranceRatePct: number; // percent of home value, e.g. 0.35
  hoaCondoMonthly: number; // US HOA / CA condo fees
  stretch: boolean; // US: relax back-end DTI to ~45%
  loanType: 'conventional' | 'fha' | 'va'; // US only
}

const initialInputs: UIInputs = {
  annualIncome: 0,
  monthlyDebt: 0,
  downPayment: 0,
  downPaymentIsPct: false,
  interestRate: 6.5,
  termYears: 25,
  propertyTaxRatePct: 1.0,
  insuranceRatePct: 0.35,
  hoaCondoMonthly: 0,
  stretch: false,
  loanType: 'conventional',
};

// Country-appropriate broker funnel (light CTA — Phase 3 wires per-vertical funnels).
const BROKER_CTA: Record<Country, { url: string | null; label: string; note: string }> = {
  CA: { url: 'https://findmymortgagebroker.ca', label: 'Find a Mortgage Broker Near You', note: '' },
  US: { url: null, label: 'Find a Mortgage Broker Near You', note: 'U.S. broker directory coming soon.' },
};

function fmtCurrency(n: number, country: Country): string {
  return new Intl.NumberFormat(country === 'CA' ? 'en-CA' : 'en-US', {
    style: 'currency',
    currency: country === 'CA' ? 'CAD' : 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(n);
}

function toAffordabilityInputs(ui: UIInputs, country: Country): AffordabilityInputs {
  return {
    grossMonthlyIncome: ui.annualIncome / 12,
    monthlyDebts: ui.monthlyDebt,
    downPayment: ui.downPaymentIsPct ? ui.downPayment / 100 : ui.downPayment,
    downPaymentIsPct: ui.downPaymentIsPct,
    annualRate: ui.interestRate / 100,
    termYears: ui.termYears,
    propertyTaxRate: ui.propertyTaxRatePct / 100,
    annualInsuranceRate: ui.insuranceRatePct / 100,
    hoaOrCondoMonthly: ui.hoaCondoMonthly,
    ...(country === 'US' && ui.stretch ? { backEndDTI: 0.45 } : {}),
    ...(country === 'US' ? { loanType: ui.loanType } : {}),
  };
}

export default function MortgageCalculator() {
  const [country, setCountry] = useState<Country>('CA');
  const [inputs, setInputs] = useState<UIInputs>(initialInputs);
  const [calculated, setCalculated] = useState(false);
  const [emailUnlocked, setEmailUnlocked] = useState(false);
  const [email, setEmail] = useState('');
  const [emailSubmitting, setEmailSubmitting] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [showSpinner, setShowSpinner] = useState(false);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const isValid = useMemo(
    () =>
      inputs.annualIncome > 0 &&
      inputs.downPayment > 0 &&
      inputs.interestRate > 0 &&
      inputs.interestRate <= 20,
    [inputs.annualIncome, inputs.downPayment, inputs.interestRate],
  );

  // Derived live — recomputes on any input OR country change once calculated.
  const result: AffordabilityResult | null = useMemo(() => {
    if (!calculated || !isValid) return null;
    return mortgageAffordability(toAffordabilityInputs(inputs, country), country);
  }, [calculated, isValid, inputs, country]);

  const updateNum = useCallback((field: keyof UIInputs, value: string) => {
    const num = parseFloat(value.replace(/[^0-9.]/g, '')) || 0;
    setInputs((prev) => ({ ...prev, [field]: num }));
    setValidationErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const validate = useCallback((): boolean => {
    const errors: Record<string, string> = {};
    if (!(inputs.annualIncome > 0)) errors.annualIncome = 'Enter your annual household income';
    if (!(inputs.downPayment > 0)) errors.downPayment = 'Enter your down payment';
    if (!(inputs.interestRate > 0) || inputs.interestRate > 20)
      errors.interestRate = 'Enter a valid interest rate (e.g. 6.5)';
    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  }, [inputs]);

  const handleCalculate = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      if (!validate()) return;
      setShowSpinner(true);
      setTimeout(() => {
        setCalculated(true);
        setShowSpinner(false);
      }, 600);
    },
    [validate],
  );

  const handleReset = useCallback(() => {
    setInputs(initialInputs);
    setCalculated(false);
    setEmailUnlocked(false);
    setEmail('');
    setEmailError('');
    setValidationErrors({});
  }, []);

  const handleEmailSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setEmailError('Please enter a valid email address');
        return;
      }
      setEmailSubmitting(true);
      setEmailError('');
      const res = await captureLead({
        email,
        calculatorSlug: 'mortgage-affordability',
        inputSnapshot: { ...inputs, country } as unknown as Record<string, unknown>,
        resultSnapshot: (result || {}) as unknown as Record<string, unknown>,
      });
      setEmailSubmitting(false);
      if (res.success) setEmailUnlocked(true);
      else setEmailError(res.error || 'Something went wrong');
    },
    [email, inputs, country, result],
  );

  const inputClass =
    'w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-colors text-gray-900';
  const labelClass = 'block text-sm font-medium text-gray-700 mb-1';

  // Country-correct labels.
  const isCA = country === 'CA';
  const miLabel = isCA ? 'CMHC Insurance' : 'Mortgage Insurance (PMI/MIP)';
  const rateLabel = isCA ? 'Stress-Test Qualifying Rate' : 'Qualifying Rate (note rate)';
  const bindLabel = (b: AffordabilityResult['bindingConstraint']) =>
    isCA
      ? b === 'front-end'
        ? 'GDS (gross debt service)'
        : 'TDS (total debt service)'
      : b === 'front-end'
        ? 'Front-end (housing) ratio'
        : 'Back-end (total debt) ratio';

  return (
    <div>
      {/* Country toggle */}
      <div className="mb-6 flex items-center justify-center gap-2" role="group" aria-label="Country">
        {(['CA', 'US'] as Country[]).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCountry(c)}
            aria-pressed={country === c}
            className={`px-5 py-2 rounded-full text-sm font-semibold border transition-colors ${
              country === c
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
            }`}
          >
            {c === 'CA' ? '🇨🇦 Canada' : '🇺🇸 United States'}
          </button>
        ))}
      </div>
      <p className="text-center text-xs text-gray-500 mb-6">
        {isCA
          ? 'Canadian rules: CMHC insurance, GDS/TDS ratios, stress test, semi-annual compounding.'
          : 'U.S. rules: conventional/FHA, PMI, 28/36 DTI (no federal stress test), conforming limits.'}
      </p>

      {/* Calculator Form */}
      <form onSubmit={handleCalculate} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Annual Income */}
          <div>
            <label htmlFor="annualIncome" className={labelClass}>
              Annual Household Income *
            </label>
            <div className="relative">
              <span className="absolute left-3 top-3 text-gray-500">$</span>
              <input
                id="annualIncome"
                type="text"
                inputMode="numeric"
                placeholder="120,000"
                value={inputs.annualIncome || ''}
                onChange={(e) => updateNum('annualIncome', e.target.value)}
                className={`${inputClass} pl-8 ${validationErrors.annualIncome ? 'border-red-400' : ''}`}
              />
            </div>
            {validationErrors.annualIncome && (
              <p className="text-red-500 text-xs mt-1">{validationErrors.annualIncome}</p>
            )}
          </div>

          {/* Monthly Debt */}
          <div>
            <label htmlFor="monthlyDebt" className={labelClass}>
              Monthly Debt Payments
            </label>
            <div className="relative">
              <span className="absolute left-3 top-3 text-gray-500">$</span>
              <input
                id="monthlyDebt"
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={inputs.monthlyDebt || ''}
                onChange={(e) => updateNum('monthlyDebt', e.target.value)}
                className={`${inputClass} pl-8`}
              />
            </div>
            <p className="text-xs text-gray-500 mt-1">Credit cards, car loans, student loans, etc.</p>
          </div>

          {/* Down Payment ($ or %) */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="downPayment" className="text-sm font-medium text-gray-700">
                Down Payment *
              </label>
              <div className="flex rounded-md overflow-hidden border border-gray-300 text-xs">
                {([false, true] as boolean[]).map((pct) => (
                  <button
                    key={String(pct)}
                    type="button"
                    onClick={() => setInputs((p) => ({ ...p, downPaymentIsPct: pct }))}
                    aria-pressed={inputs.downPaymentIsPct === pct}
                    className={`px-3 py-1 ${
                      inputs.downPaymentIsPct === pct ? 'bg-blue-600 text-white' : 'bg-white text-gray-600'
                    }`}
                  >
                    {pct ? '%' : '$'}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-3 text-gray-500">
                {inputs.downPaymentIsPct ? '%' : '$'}
              </span>
              <input
                id="downPayment"
                type="text"
                inputMode="numeric"
                placeholder={inputs.downPaymentIsPct ? '10' : '50,000'}
                value={inputs.downPayment || ''}
                onChange={(e) => updateNum('downPayment', e.target.value)}
                className={`${inputClass} pl-8 ${validationErrors.downPayment ? 'border-red-400' : ''}`}
              />
            </div>
            {validationErrors.downPayment && (
              <p className="text-red-500 text-xs mt-1">{validationErrors.downPayment}</p>
            )}
          </div>

          {/* Interest Rate */}
          <div>
            <label htmlFor="interestRate" className={labelClass}>
              Mortgage Interest Rate *
            </label>
            <div className="relative">
              <input
                id="interestRate"
                type="text"
                inputMode="decimal"
                placeholder="6.5"
                value={inputs.interestRate || ''}
                onChange={(e) => updateNum('interestRate', e.target.value)}
                className={`${inputClass} pr-8 ${validationErrors.interestRate ? 'border-red-400' : ''}`}
              />
              <span className="absolute right-3 top-3 text-gray-500">%</span>
            </div>
            <p className="text-xs text-gray-500 mt-1">Your quoted contract/note rate</p>
            {validationErrors.interestRate && (
              <p className="text-red-500 text-xs mt-1">{validationErrors.interestRate}</p>
            )}
          </div>

          {/* Property Tax Rate */}
          <div>
            <label htmlFor="propertyTaxRatePct" className={labelClass}>
              Property Tax Rate
            </label>
            <div className="relative">
              <input
                id="propertyTaxRatePct"
                type="text"
                inputMode="decimal"
                placeholder="1.0"
                value={inputs.propertyTaxRatePct || ''}
                onChange={(e) => updateNum('propertyTaxRatePct', e.target.value)}
                className={`${inputClass} pr-8`}
              />
              <span className="absolute right-3 top-3 text-gray-500">%</span>
            </div>
            <p className="text-xs text-gray-500 mt-1">Annual, as % of home value (varies by city/state)</p>
          </div>

          {/* Insurance Rate */}
          <div>
            <label htmlFor="insuranceRatePct" className={labelClass}>
              Home Insurance Rate
            </label>
            <div className="relative">
              <input
                id="insuranceRatePct"
                type="text"
                inputMode="decimal"
                placeholder="0.35"
                value={inputs.insuranceRatePct || ''}
                onChange={(e) => updateNum('insuranceRatePct', e.target.value)}
                className={`${inputClass} pr-8`}
              />
              <span className="absolute right-3 top-3 text-gray-500">%</span>
            </div>
            <p className="text-xs text-gray-500 mt-1">Annual, as % of home value</p>
          </div>

          {/* HOA / Condo */}
          <div>
            <label htmlFor="hoaCondoMonthly" className={labelClass}>
              {isCA ? 'Monthly Condo Fees' : 'Monthly HOA Fees'}
            </label>
            <div className="relative">
              <span className="absolute left-3 top-3 text-gray-500">$</span>
              <input
                id="hoaCondoMonthly"
                type="text"
                inputMode="numeric"
                placeholder="0"
                value={inputs.hoaCondoMonthly || ''}
                onChange={(e) => updateNum('hoaCondoMonthly', e.target.value)}
                className={`${inputClass} pl-8`}
              />
            </div>
            {isCA && <p className="text-xs text-gray-500 mt-1">50% counted in GDS/TDS ratios</p>}
          </div>

          {/* Amortization / Term */}
          <div>
            <label htmlFor="termYears" className={labelClass}>
              {isCA ? 'Amortization Period' : 'Loan Term'}
            </label>
            <select
              id="termYears"
              value={inputs.termYears}
              onChange={(e) => setInputs((p) => ({ ...p, termYears: parseInt(e.target.value) || 25 }))}
              className={inputClass}
            >
              <option value="15">15 years</option>
              <option value="25">25 years</option>
              <option value="30">30 years</option>
            </select>
          </div>

          {/* US-only: loan type */}
          {!isCA && (
            <div>
              <label htmlFor="loanType" className={labelClass}>
                Loan Type
              </label>
              <select
                id="loanType"
                value={inputs.loanType}
                onChange={(e) =>
                  setInputs((p) => ({ ...p, loanType: e.target.value as UIInputs['loanType'] }))
                }
                className={inputClass}
              >
                <option value="conventional">Conventional</option>
                <option value="fha">FHA</option>
                <option value="va">VA</option>
              </select>
            </div>
          )}
        </div>

        {/* US-only: stretch DTI toggle */}
        {!isCA && (
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={inputs.stretch}
              onChange={(e) => setInputs((p) => ({ ...p, stretch: e.target.checked }))}
              className="rounded border-gray-300"
            />
            Use stretch DTI (~45% back-end) — automated underwriting often approves here
          </label>
        )}

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            type="submit"
            disabled={showSpinner}
            className="flex items-center justify-center gap-2 px-8 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
          >
            <Calculator className="w-5 h-5" />
            {showSpinner ? 'Calculating...' : 'Calculate Affordability'}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center justify-center gap-2 px-6 py-3 border border-gray-300 text-gray-700 font-medium rounded-lg hover:bg-gray-50 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>
      </form>

      {showSpinner && (
        <div className="mt-8 flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">
            {isCA ? 'Crunching CMHC stress-test math...' : 'Running the numbers...'}
          </p>
        </div>
      )}

      {calculated && !showSpinner && (
        <div className="no-print">
          <AdSense />
        </div>
      )}

      {calculated && !showSpinner && (
        <div className="mt-8">
          {result === null ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
              <h3 className="text-lg font-semibold text-red-800 mb-2">Unable to Calculate</h3>
              <p className="text-sm text-red-600">
                Based on your inputs, monthly housing costs exceed the allowable{' '}
                {isCA ? 'GDS/TDS ratios' : 'DTI ratios'}. Try increasing income, reducing debt, or
                adjusting other inputs.
              </p>
            </div>
          ) : (
            <>
              {!emailUnlocked && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-6 mb-6">
                  <div className="flex items-center gap-3 mb-3">
                    <Lock className="w-5 h-5 text-blue-600" />
                    <h3 className="text-lg font-semibold text-gray-900">Your results are ready!</h3>
                  </div>
                  <p className="text-sm text-gray-600 mb-4">
                    Enter your email to see your full affordability breakdown.
                  </p>
                  <form onSubmit={handleEmailSubmit} className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                      <Mail className="absolute left-3 top-3 w-4 h-4 text-gray-400" />
                      <input
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setEmailError('');
                        }}
                        className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={emailSubmitting}
                      className="px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
                    >
                      {emailSubmitting ? 'Saving...' : 'Show My Results'}
                    </button>
                  </form>
                  {emailError && <p className="text-red-500 text-xs mt-2">{emailError}</p>}
                </div>
              )}

              <div className={emailUnlocked ? 'result-clear' : 'result-blur'}>
                {/* Hero */}
                <div className="bg-gradient-to-br from-blue-600 to-blue-800 rounded-xl p-8 text-white text-center mb-6">
                  <p className="text-sm opacity-80 mb-1">Maximum Affordable Home Price</p>
                  <p className="text-4xl md:text-5xl font-bold" data-testid="max-home-price">
                    {fmtCurrency(result.maxHomePrice, country)}
                  </p>
                  <p className="text-xs opacity-70 mt-2">
                    {result.loanClass} · binds on {bindLabel(result.bindingConstraint)}
                  </p>
                </div>

                {/* Key metrics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  <div className="bg-white border rounded-xl p-4 text-center">
                    <p className="text-xs text-gray-500 mb-1">Maximum Loan</p>
                    <p className="text-lg font-bold text-gray-900">
                      {fmtCurrency(result.maxLoanAmount, country)}
                    </p>
                  </div>
                  <div className="bg-white border rounded-xl p-4 text-center">
                    <p className="text-xs text-gray-500 mb-1">Monthly Payment</p>
                    <p className="text-lg font-bold text-gray-900" data-testid="monthly-payment">
                      {fmtCurrency(result.monthlyPayment, country)}
                    </p>
                  </div>
                  <div className="bg-white border rounded-xl p-4 text-center">
                    <p className="text-xs text-gray-500 mb-1">{rateLabel}</p>
                    <p className="text-lg font-bold text-gray-900">
                      {(result.qualifyingRateUsed * 100).toFixed(2)}%
                    </p>
                  </div>
                  <div className="bg-white border rounded-xl p-4 text-center">
                    <p className="text-xs text-gray-500 mb-1">Loan Class</p>
                    <p className="text-sm font-bold text-gray-900 capitalize">{result.loanClass}</p>
                  </div>
                </div>

                {/* Breakdown */}
                <div className="bg-white border rounded-xl p-6 mb-6">
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">Monthly Cost Breakdown</h3>
                  <div className="space-y-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Principal + Interest</span>
                      <span className="font-medium text-gray-900">
                        {fmtCurrency(result.breakdown.principalInterest, country)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Property Tax</span>
                      <span className="font-medium text-gray-900">
                        {fmtCurrency(result.breakdown.tax, country)}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600">Home Insurance</span>
                      <span className="font-medium text-gray-900">
                        {fmtCurrency(result.breakdown.insurance, country)}
                      </span>
                    </div>
                    {result.breakdown.mortgageInsurance > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-600">{miLabel} (monthly)</span>
                        <span className="font-medium text-gray-900">
                          {fmtCurrency(result.breakdown.mortgageInsurance, country)}
                        </span>
                      </div>
                    )}
                    {result.breakdown.hoa > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-600">{isCA ? 'Condo Fees' : 'HOA'}</span>
                        <span className="font-medium text-gray-900">
                          {fmtCurrency(result.breakdown.hoa, country)}
                        </span>
                      </div>
                    )}
                    <div className="border-t pt-3 flex justify-between text-sm font-semibold">
                      <span>Total Monthly (PITI)</span>
                      <span>{fmtCurrency(result.monthlyPayment, country)}</span>
                    </div>
                  </div>
                </div>

                {/* Warnings / what-to-know */}
                {result.warnings.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 mb-6">
                    <div className="flex items-center gap-2 mb-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <h3 className="text-sm font-semibold text-amber-900">Things to know</h3>
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-sm text-amber-800">
                      {result.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Broker CTA — "near you" funnel */}
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-xl p-6 text-center no-print">
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">
                    Ready to compare rates?
                  </h3>
                  <p className="text-sm text-gray-600 mb-4">
                    Get personalized quotes from verified mortgage brokers near you.
                  </p>
                  {BROKER_CTA[country].url ? (
                    <a
                      href={BROKER_CTA[country].url as string}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700 transition-colors"
                    >
                      {BROKER_CTA[country].label}
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  ) : (
                    <p className="text-sm text-gray-500 italic">{BROKER_CTA[country].note}</p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
