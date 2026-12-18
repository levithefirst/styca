import { useEffect, useState } from "react";
import { api } from "../api";
import type { Paycheck } from "../api";
import { useTitle } from "../hooks";
import { Link } from "../router";
import { Check, PlayIcon, Power } from "../icons";
import { ProofLine } from "../components/ProofLine";
import { FeeTable } from "./Judges";
import { dateTime, ms, seconds, shortHash, usd } from "../format";

function LatestReceipt() {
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
  if (p === undefined) return <div className="receipt h-72 animate-pulse" aria-label="Loading the latest receipt" />;
  if (p === null)
    return (
      <div className="receipt p-6">
        <p className="text-muted">The latest real receipt shows here once the first demo hour is paid.</p>
      </div>
    );
  return (
    <figure className="receipt p-6">
      <figcaption className="text-sm text-muted">Latest real receipt, from the payment log</figcaption>
      <p className="mt-3 flex items-center gap-1.5 font-semibold text-paid"><Check size={18} /> Paid</p>
      <p className="font-display text-xl">Maya's Cafe paid Maya for hour {p.hour}</p>
      <p className="num mt-4 font-display text-5xl font-semibold">{usd(p.totalCents)}</p>
      <p className="num text-sm text-muted">{p.totalCkb.toFixed(2)} CKB in {p.payments} real payment{p.payments === 1 ? "" : "s"} · demo dollars</p>
      <dl className="num mt-5 grid grid-cols-2 gap-y-1 text-sm">
        <dt className="text-muted">Fee</dt>
        <dd className="text-right font-semibold">{p.feeShannons === 0 ? "$0.00" : `${p.feeShannons} shannons`}</dd>
        <dt className="text-muted">End of hour to paid</dt>
        <dd className="text-right font-semibold">{seconds(p.hourEndToPaidMs)}</dd>
        <dt className="text-muted">Fiber settle time</dt>
        <dd className="text-right">{ms(p.settleMs)}</dd>
        <dt className="text-muted">When</dt>
        <dd className="text-right">{dateTime(p.paidAt)}</dd>
      </dl>
      <p className="mt-4 border-t border-dashed border-line pt-3 text-xs text-muted">Receipt number</p>
      <p className="hash">{shortHash(p.paymentHash, 14)}</p>
    </figure>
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
      <section className="mx-auto grid max-w-6xl gap-10 px-4 pt-10 sm:px-6 sm:pt-16 lg:grid-cols-[1.25fr_1fr] lg:items-center">
        <div>
          <p className="inline-flex rounded-full border border-line bg-surface px-3 py-1 text-sm font-semibold">
            For hourly workers and the shops that pay them
          </p>
          <h1 className="mt-5 text-[2.6rem] leading-[1.05] sm:text-6xl">
            Get paid for every hour you work, <span className="text-paid">the moment it ends.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted sm:text-xl">
            No waiting two weeks. No fee to get your own pay early. Watch a real paycheck land in seconds.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link to="/judges" className="btn btn-primary text-lg" >
              <PlayIcon size={20} /> Watch a live paycheck
            </Link>
            <Link to="/proof" className="btn btn-ghost text-lg">See every receipt</Link>
          </div>
          <div className="mt-8 max-w-xl border-l-4 border-paid pl-4">
            <ProofLine big />
          </div>
        </div>
        <LatestReceipt />
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6" aria-labelledby="how-h">
        <h2 id="how-h" className="text-3xl sm:text-4xl">How a shift gets paid</h2>
        <ol className="mt-6 divide-y divide-line border-y border-line">
          {[
            ["Clock in", "Maya starts her shift. Her pay rate is $18.00 an hour."],
            ["Watch it build", "During the hour, her pay lands in small steps, so she can see it rise."],
            ["Hour ends, hour paid", "The rest of the hour is paid the moment it ends, with a receipt. Fee: $0.00."],
          ].map(([t, d], i) => (
            <li key={t} className="grid gap-1 py-5 sm:grid-cols-[3rem_14rem_1fr] sm:gap-4">
              <span className="num font-display text-2xl text-muted">{i + 1}</span>
              <span className="text-lg font-semibold">{t}</span>
              <span className="text-muted">{d}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="mx-auto max-w-6xl px-4 sm:px-6"><FeeTable /></div>

      <section className="mx-auto mt-20 grid max-w-6xl gap-8 px-4 sm:px-6 md:grid-cols-[1fr_1.2fr]" aria-labelledby="down-h">
        <div>
          <Power size={28} className="text-stopped" />
          <h2 id="down-h" className="mt-3 text-3xl">If the employer's system goes down, the hours already worked are already paid.</h2>
        </div>
        <div className="space-y-4 text-lg text-muted">
          <p>Most payroll pays later, so an outage, a dispute or a closed business can leave a worker chasing money they already earned.</p>
          <p>
            With Styca each finished hour is a finished payment. Switch the employer server off mid-shift in the{" "}
            <Link to="/judges">live demo</Link>: Maya's finished hours are still in her balance, and when it comes back, the hour it missed is paid once. Never twice.
          </p>
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6" aria-labelledby="fiber-h">
        <h2 id="fiber-h" className="text-3xl sm:text-4xl">Why Fiber?</h2>
        <div className="mt-6 grid gap-6 md:grid-cols-[1.2fr_1fr]">
          <div className="space-y-4 text-lg">
            <p>
              Paying someone every hour only works if each payment is instant and costs nothing. A bank transfer takes days. A blockchain
              transaction for every hour costs a fee each time and has to wait for a block.
            </p>
            <p>
              Fiber Network is a payment network on top of the CKB blockchain. The shop and the worker open one channel once, on chain. After
              that, each payment is settled between their two Fiber nodes in a fraction of a second, for almost nothing. The chain is only
              touched again when the channel is closed.
            </p>
          </div>
          <div className="num grid content-start gap-4 rounded-lg bg-wash p-5">
            <dl className="grid gap-4">
              <div><dt className="text-sm text-muted">On chain</dt><dd className="font-semibold">Once, to open the channel</dd></div>
              <div><dt className="text-sm text-muted">Per hour</dt><dd className="font-semibold">One Fiber payment, off chain</dd></div>
              <div><dt className="text-sm text-muted">Fee per hour</dt><dd className="font-semibold">$0.00 between two directly connected nodes</dd></div>
            </dl>
            <p><Link to="/docs">The technical breakdown</Link></p>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6" aria-labelledby="rivals-h">
        <h2 id="rivals-h" className="text-3xl sm:text-4xl">How Styca compares</h2>
        <div className="mt-6 overflow-hidden rounded-lg border border-line">
          {RIVALS.map((r, i) => (
            <div key={r.name} className={`grid gap-2 p-5 md:grid-cols-[1.1fr_1fr_1fr] md:gap-6 ${i ? "border-t border-line" : ""}`}>
              <p className="font-semibold">{r.name}</p>
              <p className="text-muted">{r.them}</p>
              <p className="flex gap-2"><Check size={18} className="mt-1 shrink-0 text-paid" /> {r.us}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6" aria-labelledby="who-h">
        <div className="rounded-xl bg-paid px-6 py-10 text-on-paid sm:px-10">
          <h2 id="who-h" className="text-3xl sm:text-4xl">Built for shops and staffing agencies with hourly staff.</h2>
          <p className="mt-3 max-w-2xl text-lg opacity-90">
            Pay your team by the hour, as the hour ends, with a receipt for every payment. See it work in under a minute.
          </p>
          <Link to="/judges" className="btn mt-6 bg-on-paid text-paid hover:opacity-90">
            <PlayIcon size={18} /> Watch a live paycheck
          </Link>
        </div>
      </section>
    </>
  );
}
