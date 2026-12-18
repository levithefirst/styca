import { useEffect, useState } from "react";
import { api } from "../api";
import type { Paycheck } from "../api";
import { useTitle } from "../hooks";
import { Link } from "../router";
import { Check } from "../icons";
import { FeeTable } from "./Judges";
import { ckb, dateTime, ms, seconds, shortHash, usd } from "../format";

/** Wise style payout card: the latest completed hour from the real payment log, refreshed every few seconds. */
function LivePayoutCard() {
  const [p, setP] = useState<Paycheck | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .paychecks(10)
        .then((r) => alive && setP(r.paychecks.find((x) => !x.partialMs && !x.recovered) ?? r.paychecks[0] ?? null))
        .catch(() => alive && setP(null));
    load();
    const t = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (p === undefined) return <div className="card-raised h-[30rem] animate-pulse" aria-label="Loading the latest paycheck" />;

  return (
    <section className="card-raised overflow-hidden" aria-labelledby="payout-h">
      <div className="bg-paid px-6 py-5 text-on-paid sm:px-7">
        <h2 id="payout-h" className="flex items-center gap-2 text-xl tracking-tight">
          <Check size={20} /> {p ? `Hour ${p.hour} paid` : "Waiting for the first paycheck"}
        </h2>
        <p className="mt-0.5 text-[0.95rem] opacity-90">
          {p ? <>Maya's Cafe to Maya, {dateTime(p.paidAt)}</> : "The latest real receipt shows here once a demo hour is paid."}
        </p>
      </div>

      <div className="px-6 pb-6 pt-5 sm:px-7">
        <div className="rounded-2xl bg-wash px-4 py-3.5">
          <p className="label">Completed hour</p>
          <p className="amount mt-0.5 flex items-baseline justify-between gap-3 text-[2.5rem] leading-none">
            {p ? usd(p.totalCents) : "$18.00"}
            <span className="text-base font-semibold tracking-normal text-muted">USD, demo</span>
          </p>
        </div>

        <ul className="num my-1 ml-6 border-l-2 border-line py-2 pl-5 text-[0.975rem]" aria-label="How the hour was paid">
          <li className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-muted">Worker fee</span>
            <span className="font-bold text-paid">$0.00</span>
          </li>
          <li className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-muted">Early-pay apps, per transfer</span>
            <span className="font-semibold">$1.50 to $9.74</span>
          </li>
          <li className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-muted">Settled on Fiber testnet</span>
            <span className="font-semibold">{p?.settleMs != null ? ms(p.settleMs) : "about 65 ms"}</span>
          </li>
          <li className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-muted">End of hour to paid</span>
            <span className="font-semibold">{p ? seconds(p.hourEndToPaidMs) : "about 0.1 s"}</span>
          </li>
        </ul>

        <div className="rounded-2xl bg-wash px-4 py-3.5">
          <p className="label">Maya receives</p>
          <p className="amount mt-0.5 flex items-baseline justify-between gap-3 text-[2.5rem] leading-none">
            {p ? usd(p.totalCents) : "$18.00"}
            <span className="text-base font-semibold tracking-normal text-muted">{p ? `${p.totalCkb.toFixed(2)} CKB` : "every hour"}</span>
          </p>
          {p && p.workerBalanceBeforeCkb !== null && p.workerBalanceAfterCkb !== null && (
            <p className="num mt-2 text-sm text-muted">
              Channel balance {ckb(p.workerBalanceBeforeCkb)} before, <span className="font-semibold text-ink">{ckb(p.workerBalanceAfterCkb)}</span> after
            </p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-4">
          <p className="min-w-0">
            <span className="block text-xs text-muted">{p ? "Payment hash" : "Receipts"}</span>
            {p ? <span className="hash" title={p.paymentHash}>{shortHash(p.paymentHash, 8)}</span> : <span className="text-sm">None yet</span>}
          </p>
          <Link to="/proof" className="text-link inline-flex min-h-11 items-center text-paid">See every receipt</Link>
        </div>
      </div>
    </section>
  );
}

const RIVALS = [
  {
    name: "Early-pay apps (DailyPay, EarnIn, MoneyLion)",
    them: "Advance your own wages for a fee per transfer.",
    us: "No advance. The hour is paid when it ends, fee $0.00.",
  },
  {
    name: "On-chain salary drips (Sablier, Superfluid)",
    them: "A running balance the worker has to withdraw, with gas to pay.",
    us: "Each hour is a finished payment with a receipt. No gas per hour.",
  },
  {
    name: "Upwork hourly",
    them: "Funds held by the platform, paid on a weekly cycle.",
    us: "Nothing is held. Each finished hour is already paid.",
  },
  {
    name: "Request Finance",
    them: "Invoice first, get paid later, fees per payout.",
    us: "Paid at the end of each hour, no payout fee.",
  },
];

export function Landing() {
  useTitle(
    "Styca: get paid for every hour you work, the moment it ends",
    "Hourly workers get paid the moment each hour ends, with no fee. Watch a real paycheck land in seconds over Fiber Network on CKB testnet.",
  );
  return (
    <>
      <section className="mx-auto grid max-w-[1200px] items-center gap-14 px-5 pb-8 pt-12 sm:px-8 sm:pt-20 lg:min-h-[calc(100dvh-72px)] lg:grid-cols-[1.12fr_1fr] lg:gap-16 xl:gap-20 lg:pb-20 lg:pt-10">
        <div>
          <h1 className="text-[2.75rem] sm:text-[4.25rem] xl:text-[4.75rem]">
            <span className="sm:whitespace-nowrap">Paid the moment</span> <span className="sm:whitespace-nowrap">each hour ends.</span>{" "}
            <span className="block text-paid">No fees.</span>
          </h1>
          <p className="mt-7 max-w-[34rem] text-lg leading-relaxed text-muted sm:text-xl">
            Completed-hour payroll on Fiber Network: every finished hour settles in about 65 ms. Workers pay <span className="num font-semibold text-ink">$0.00</span>,
            not the <span className="num">$1.50 to $9.74</span> per transfer early-pay apps charge.
          </p>
          <div className="mt-9 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
            <Link to="/judges" className="btn btn-primary min-h-14 px-8 text-lg">Watch a live paycheck</Link>
            <Link to="/try" className="text-link inline-flex min-h-11 items-center text-lg">Work a shift as Maya</Link>
          </div>
        </div>
        <LivePayoutCard />
      </section>

      <section className="mx-auto mt-24 max-w-[1200px] px-5 sm:mt-32 sm:px-8" aria-labelledby="how-h">
        <h2 id="how-h" className="max-w-2xl text-4xl sm:text-5xl">How a shift gets paid</h2>
        <ol className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8">
          {[
            ["Clock in", "Maya starts her shift. Her pay rate is $18.00 an hour."],
            ["Watch it build", "During the hour, her pay lands in small steps, so she can see it rise."],
            ["Hour ends, hour paid", "The rest of the hour is paid the moment it ends, with a receipt. Fee: $0.00."],
          ].map(([t, d], i) => (
            <li key={t} className="border-t-2 border-ink pt-5">
              <span className="num text-sm font-bold text-muted">0{i + 1}</span>
              <h3 className="mt-3 text-2xl">{t}</h3>
              <p className="mt-2 text-lg text-muted">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="mx-auto mt-24 max-w-[1200px] px-5 sm:mt-32 sm:px-8"><FeeTable /></div>

      <section className="mx-auto mt-24 grid max-w-[1200px] gap-10 px-5 sm:mt-32 sm:px-8 md:grid-cols-[1fr_1.1fr] md:gap-16" aria-labelledby="down-h">
        <h2 id="down-h" className="text-4xl sm:text-5xl">If the employer's system goes down, the hours already worked are already paid.</h2>
        <div className="space-y-5 text-lg leading-relaxed text-muted md:pt-2">
          <p>Most payroll pays later, so an outage, a dispute or a closed business can leave a worker chasing money they already earned.</p>
          <p>
            With Styca each finished hour is a finished payment. Switch the employer server off mid-shift in the{" "}
            <Link to="/judges" className="text-ink">live demo</Link>: Maya's finished hours are still in her balance, and when it comes back, the hour it missed is paid once. Never twice.
          </p>
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-[1200px] px-5 sm:mt-32 sm:px-8" aria-labelledby="fiber-h">
        <h2 id="fiber-h" className="text-4xl sm:text-5xl">Why Fiber?</h2>
        <div className="mt-10 grid gap-10 md:grid-cols-[1.2fr_1fr] md:gap-16">
          <div className="space-y-5 text-lg leading-relaxed">
            <p>
              Paying someone every hour only works if each payment is instant and costs nothing. A bank transfer takes days. A blockchain
              transaction for every hour costs a fee each time and has to wait for a block.
            </p>
            <p className="text-muted">
              Fiber Network is a payment network on top of the CKB blockchain. The shop and the worker open one channel once, on chain. After
              that, each payment is settled between their two Fiber nodes in a fraction of a second, for almost nothing. The chain is only
              touched again when the channel is closed.
            </p>
          </div>
          <div className="num content-start rounded-3xl bg-wash p-7">
            <dl className="divide-y divide-line">
              <div className="pb-4"><dt className="label">On chain</dt><dd className="mt-1 text-lg font-bold">Once, to open the channel</dd></div>
              <div className="py-4"><dt className="label">Per hour</dt><dd className="mt-1 text-lg font-bold">One Fiber payment, off chain</dd></div>
              <div className="pt-4"><dt className="label">Fee per hour</dt><dd className="mt-1 text-lg font-bold">$0.00 between two directly connected nodes</dd></div>
            </dl>
            <p className="mt-5"><Link to="/docs" className="text-link">The technical breakdown</Link></p>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-[1200px] px-5 sm:mt-32 sm:px-8" aria-labelledby="rivals-h">
        <h2 id="rivals-h" className="text-4xl sm:text-5xl">How Styca compares</h2>
        <div className="mt-10 divide-y divide-line border-y border-line">
          {RIVALS.map((r) => (
            <div key={r.name} className="grid gap-2 py-6 md:grid-cols-[1.1fr_1fr_1fr] md:gap-8">
              <p className="text-lg font-bold">{r.name}</p>
              <p className="text-muted">{r.them}</p>
              <p className="flex gap-2"><Check size={18} className="mt-1 shrink-0 text-paid" /> {r.us}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-[1200px] px-5 sm:mt-32 sm:px-8" aria-labelledby="who-h">
        <div className="rounded-[2rem] bg-paid px-7 py-12 text-on-paid sm:px-14 sm:py-16">
          <h2 id="who-h" className="max-w-3xl text-4xl sm:text-5xl">Built for shops and staffing agencies with hourly staff.</h2>
          <p className="mt-4 max-w-2xl text-lg opacity-90">
            Pay your team by the hour, as the hour ends, with a receipt for every payment. See it work in under a minute.
          </p>
          <Link to="/judges" className="btn mt-8 min-h-14 bg-on-paid px-8 text-lg text-paid hover:opacity-90">Watch a live paycheck</Link>
        </div>
      </section>
    </>
  );
}
