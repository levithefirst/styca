import { useEffect, useState } from "react";
import { api } from "../api";
import type { Payout, ProofTotals } from "../api";
import { useStatus, useTitle } from "../hooks";
import { Download, External } from "../icons";
import { ckb, dateTime, ms, seconds, shortHash, usd } from "../format";
import { CopyHash } from "../components/ShiftParts";
import { EXPLORER_TX } from "../api";
import { ProofLine } from "../components/ProofLine";

const PAGE = 100;
type Filter = "all" | "hour" | "tick" | "refill" | "external";
const LABEL: Record<Payout["kind"], string> = { hour: "Hourly paycheck", tick: "Live pay", refill: "Demo refill", external: "Outside invoice" };

function what(r: Payout, short = false) {
  if (r.kind === "refill" || r.kind === "external") return LABEL[r.kind];
  const step = r.kind === "tick" ? (short ? `.${r.tick}` : ` step ${r.tick}`) : "";
  return `${LABEL[r.kind]}${short ? ` · h${r.hour}` : `, hour ${r.hour}`}${step}`;
}

export function Proof() {
  useTitle("Every receipt: real Fiber payments, newest first | Styca", "Every payment Styca has made on Fiber Network testnet, with time, amount, fee, settle time and payment hash. Export as CSV or JSON.");
  const [rows, setRows] = useState<Payout[] | null>(null);
  const [totals, setTotals] = useState<ProofTotals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const { status } = useStatus(10_000);

  useEffect(() => {
    api
      .proof(PAGE)
      .then((r) => {
        setRows(r.payments);
        setTotals(r.totals);
        setMore(r.payments.length === PAGE);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const loadMore = async () => {
    if (!rows) return;
    const r = await api.proof(PAGE, rows.length);
    setRows([...rows, ...r.payments]);
    setMore(r.payments.length === PAGE);
  };

  const shown = rows?.filter((r) => filter === "all" || r.kind === filter) ?? [];

  return (
    <div className="mx-auto max-w-[1200px] px-5 pt-12 sm:px-8 sm:pt-20">
      <h1 className="text-5xl sm:text-6xl">Every receipt</h1>
      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted sm:text-xl">
        Every payment Styca has made, newest first. Each one is a real Fiber Network payment on CKB testnet between our own two nodes. Test
        runs are kept out of this list.
      </p>
      <div className="mt-6 max-w-3xl"><ProofLine /></div>

      <section className="panel mt-10 p-6 sm:p-7" aria-labelledby="chan-h">
        <h2 id="chan-h" className="text-xl">The payment channel behind these receipts</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted">Channel ID</dt>
          <dd className="hash">{status?.channel.channelId ?? "not ready"}</dd>
          <dt className="text-muted">Funding transaction</dt>
          <dd>
            {status?.channel.fundingTx ? (
              <a href={EXPLORER_TX + status.channel.fundingTx} target="_blank" rel="noopener" className="hash inline-flex min-h-11 items-center gap-1 sm:min-h-0">
                {status.channel.fundingTx} <External size={14} />
                <span className="sr-only">(opens the CKB testnet explorer)</span>
              </a>
            ) : (
              "n/a"
            )}
          </dd>
        </dl>
        <p className="num mt-5 rounded-xl bg-wash px-4 py-3 text-sm">
          <span className="text-muted">Early-pay app: </span>
          <span className="font-semibold text-stopped">$1.50 to $9.74 fee per transfer</span>
          <span className="text-muted"> | Styca: </span>
          <span className="font-semibold text-paid">{totals ? usd(totals.feeCents) : "$0.00"} in fees across every receipt below</span>
        </p>
      </section>

      {totals && (
        <dl className="num mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-5">
          {[
            ["Hourly paychecks", totals.paychecks.toLocaleString("en-US")],
            ["Live pay payments", totals.ticks.toLocaleString("en-US")],
            ["Paid to workers", `${usd(totals.paidCents)} · ${ckb(totals.paidCkb, 0)}`],
            ["Fees", usd(totals.feeCents)],
            ["Outside invoices paid", totals.externalPayouts.toLocaleString("en-US")],
          ].map(([k, v]) => (
            <div key={k} className="bg-surface p-5">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="amount mt-1 text-2xl">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter payments" className="flex flex-wrap gap-1">
          {(["all", "hour", "tick", "refill", "external"] as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`btn btn-sm ${filter === f ? "btn-primary" : "btn-ghost"}`}>
              {f === "all" ? "All" : f === "hour" ? "Paychecks" : f === "tick" ? "Live pay" : f === "refill" ? "Demo refills" : "Outside invoices"}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <a className="btn btn-ghost btn-sm" href="/api/proof.csv" download><Download size={18} /> CSV</a>
          <a className="btn btn-ghost btn-sm" href="/api/proof.json" download><Download size={18} /> JSON</a>
        </div>
      </div>

      {error && <p role="alert" className="mt-6 text-stopped">Could not load receipts: {error}</p>}
      {!rows && !error && <div className="mt-6 h-64 animate-pulse rounded-2xl bg-wash" aria-label="Loading receipts" />}
      {rows && shown.length === 0 && <p className="mt-6 rounded-2xl border border-dashed border-line p-6 text-muted">No payments of this kind yet.</p>}

      {shown.length > 0 && (
        <>
          {/* phones: list */}
          <ol className="mt-6 space-y-3 md:hidden">
            {shown.map((r) => (
              <li key={r.key} className="panel p-4">
                <div className="flex justify-between gap-3">
                  <div>
                    <p className="font-semibold">{what(r)}</p>
                    <p className="text-sm text-muted">{dateTime(r.paidAt)} · {r.shiftId}</p>
                  </div>
                  <div className="num text-right">
                    <p className="font-semibold">{ckb(r.amountCkb)}</p>
                    <p className="text-sm text-muted">{usd(r.amountCents)} demo</p>
                  </div>
                </div>
                <p className="num mt-2 text-sm">Fee {r.feeShannons === 0 ? "$0.00" : `${r.feeShannons} shannons`} · settled in {ms(r.settleMs ?? r.fiberMs)}</p>
                <div className="flex items-center">
                  <span className="hash min-w-0 flex-1 text-muted">{shortHash(r.paymentHash, 12)}</span>
                  {r.paymentHash && <CopyHash hash={r.paymentHash} />}
                </div>
              </li>
            ))}
          </ol>
          {/* desktop: table */}
          <div className="mt-6 hidden overflow-x-auto rounded-2xl border border-line md:block">
            <table className="num w-full text-left text-sm">
              <caption className="sr-only">All payments, newest first</caption>
              <thead className="bg-wash text-muted">
                <tr>
                  {["Time", "Shift", "What", "Amount", "Demo $", "Fee", "Settle", "End of hour to paid", "Payment hash", "Channel"].map((h) => (
                    <th key={h} scope="col" className="px-3 py-3 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.key} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-3 py-2">{dateTime(r.paidAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{r.shiftId}</td>
                    <td className="whitespace-nowrap px-3 py-2">{what(r, true)}{r.recovered ? " · after restart" : ""}</td>
                    <td className="whitespace-nowrap px-3 py-2">{ckb(r.amountCkb)}</td>
                    <td className="px-3 py-2">{usd(r.amountCents)}</td>
                    <td className="px-3 py-2 font-semibold text-paid">{r.feeShannons === 0 ? "$0.00" : `${r.feeShannons} sh`}</td>
                    <td className="whitespace-nowrap px-3 py-2">{ms(r.settleMs ?? r.fiberMs)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{r.kind === "hour" && !r.recovered && !r.partialMs ? seconds(r.hourEndToPaidMs) : ""}</td>
                    <td className="px-3 py-2"><span className="hash" title={r.paymentHash ?? ""}>{shortHash(r.paymentHash, 8)}</span></td>
                    <td className="px-3 py-2"><span className="hash" title={r.channelId ?? ""}>{shortHash(r.channelId, 5)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more && (
            <button type="button" className="btn btn-ghost mt-4" onClick={() => void loadMore()}>Load older payments</button>
          )}
        </>
      )}
      <p className="mt-6 text-sm text-muted">
        Outside invoices are Fiber testnet invoices a visitor pasted into the live demo. Our employer node paid them for real. The CSV has
        columns for shop accounting: timestamp, shift, worker, hour, kind, gross, fee, net, CKB amount, settle time, payment hash and channel.
      </p>
      <p className="mt-3 text-sm text-muted">
        Demo refills are the worker node sending demo pay back to the employer node after a shift, so the test channel can keep running. They
        are real payments too, and they are not counted as paychecks.
      </p>
    </div>
  );
}
