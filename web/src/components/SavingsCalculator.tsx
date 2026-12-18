import { useId, useState } from "react";

/**
 * Employer savings calculator for the market notes on /docs. Client side only, no data leaves the page.
 * An illustration with the owner's own inputs, not a measured result.
 */

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const WEEKS_PER_YEAR = 52;

/** Flat plan price per year for a headcount, or null above 150 staff (custom, not set). */
export function planPerYear(workers: number): { name: string; perYear: number } | null {
  if (workers <= 25) return { name: "$49 a month plan (up to 25 staff)", perYear: 49 * 12 };
  if (workers <= 150) return { name: "$149 a month plan (up to 150 staff)", perYear: 149 * 12 };
  return null;
}

/** Annual instant-pay fees workers would have paid, at one cash-out per shift. */
export function annualWorkerFees(workers: number, shiftsPerWeek: number, feePerCashOut: number): number {
  return Math.round(workers * shiftsPerWeek * WEEKS_PER_YEAR * feePerCashOut * 100) / 100;
}

function num(v: string, max: number): number {
  const n = Number.parseFloat(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

export function SavingsCalculator() {
  const id = useId();
  const [workers, setWorkers] = useState("40");
  const [shifts, setShifts] = useState("4");
  const [fee, setFee] = useState("3.99");

  const w = Math.floor(num(workers, 100000));
  const s = num(shifts, 21);
  const f = num(fee, 100);
  const saved = annualWorkerFees(w, s, f);
  const plan = planPerYear(w);

  const field = "mt-1 block min-h-11 w-full rounded-md border border-line bg-surface px-3 text-ink";

  return (
    <div className="panel p-4 sm:p-5" role="group" aria-labelledby={`${id}-h`}>
      <h4 id={`${id}-h`} className="text-lg font-semibold">Employer savings calculator</h4>
      <p className="mt-1 text-muted">
        An illustration with your own numbers, worked out in your browser. It assumes each worker pays an instant-pay fee once per shift,
        and that Styca charges workers $0.00 per payout.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor={`${id}-w`} className="font-semibold">Hourly workers</label>
          <input id={`${id}-w`} className={field} type="number" inputMode="numeric" min={0} max={100000} step={1}
            value={workers} onChange={(e) => setWorkers(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-s`} className="font-semibold">Shifts per worker per week</label>
          <input id={`${id}-s`} className={field} type="number" inputMode="decimal" min={0} max={21} step={1}
            value={shifts} onChange={(e) => setShifts(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-f`} className="font-semibold">Instant-pay fee per cash-out ($)</label>
          <input id={`${id}-f`} className={field} type="number" inputMode="decimal" min={0} max={100} step={0.01}
            value={fee} onChange={(e) => setFee(e.target.value)} />
        </div>
      </div>
      <dl className="num mt-4 grid gap-3 sm:grid-cols-3" aria-live="polite" aria-atomic="true" data-testid="calc-result">
        <div className="rounded-md bg-wash p-3">
          <dt className="text-sm text-muted">Worker fees saved a year</dt>
          <dd className="text-xl font-semibold" data-testid="calc-saved">{money.format(saved)}</dd>
        </div>
        <div className="rounded-md bg-wash p-3">
          <dt className="text-sm text-muted">Fees on Styca</dt>
          <dd className="text-xl font-semibold">{money.format(0)} per payout</dd>
        </div>
        <div className="rounded-md bg-wash p-3">
          <dt className="text-sm text-muted">Flat subscription a year</dt>
          <dd className="text-xl font-semibold" data-testid="calc-plan">
            {plan ? money.format(plan.perYear) : "Custom, not set"}
          </dd>
          <dd className="text-sm text-muted">{plan ? plan.name : "Above 150 staff there is no price yet."}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-muted">
        Default inputs: 40 workers, 4 shifts a week, 52 weeks, $3.99 a cash-out. That is 40 x 4 x 52 x $3.99 = $33,196.80 in fees workers would
        otherwise pay. The subscription figure is the plan price, not a quote, and nobody pays Styca today.
      </p>
    </div>
  );
}
