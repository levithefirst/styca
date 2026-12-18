import { useState } from "react";
import type { Payout, Shift } from "../api";
import { EXPLORER_TX } from "../api";
import { Alert, Check, Clock, Copy, External, PauseIcon, Power, StopIcon, XLogo } from "../icons";
import { ckb, ms, seconds, shortHash, usd } from "../format";

export function StatusBadge({ shift }: { shift: Shift }) {
  const base = "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold";
  if (!shift.employerOnline && !shift.closed)
    return <span className={`${base} bg-stopped-wash text-stopped`}><Power size={16} /> Employer server off</span>;
  switch (shift.status) {
    case "running":
      return <span className={`${base} bg-paid-wash text-paid`}><Clock size={16} /> Working</span>;
    case "paused":
      return <span className={`${base} bg-pending-wash text-pending`}><PauseIcon size={16} /> Paused</span>;
    case "completed":
      return <span className={`${base} bg-paid-wash text-paid`}><Check size={16} /> Shift done, all paid</span>;
    case "stopped":
      return <span className={`${base} bg-stopped-wash text-stopped`}><StopIcon size={16} /> Stopped</span>;
    case "float_low":
      return <span className={`${base} bg-stopped-wash text-stopped`}><Alert size={16} /> Stopped: float low</span>;
    default:
      return <span className={`${base} bg-stopped-wash text-stopped`}><Alert size={16} /> Stopped: payment error</span>;
  }
}

/** Worked time, advanced locally between polls so the clock moves smoothly. */
export function liveWorked(shift: Shift, fetchedAt: number): number {
  const moving = shift.status === "running";
  const extra = moving ? performance.now() - fetchedAt : 0;
  return Math.min(shift.workedMs + extra, shift.hours * shift.hourMs);
}

export interface HourGroup {
  hour: number;
  payments: Payout[];
  closing: Payout | null;
  paidCents: number;
  paidShannons: number;
  feeShannons: number;
  done: boolean;
  partialMs: number;
  inFlight: boolean;
  balanceBeforeCkb: number | null;
  balanceAfterCkb: number | null;
}

export function groupHours(shift: Shift): HourGroup[] {
  const out: HourGroup[] = [];
  for (let h = 1; h <= shift.hours; h++) {
    const rows = shift.payouts.filter((p) => p.hour === h && p.kind !== "refill");
    if (!rows.length) continue;
    const paid = rows.filter((p) => p.status === "paid");
    const closing = rows.find((p) => p.kind === "hour") ?? null;
    out.push({
      hour: h,
      payments: rows,
      closing,
      paidCents: paid.reduce((a, p) => a + p.amountCents, 0),
      paidShannons: paid.reduce((a, p) => a + p.amountShannons, 0),
      feeShannons: paid.reduce((a, p) => a + (p.feeShannons ?? 0), 0),
      done: closing?.status === "paid",
      partialMs: closing?.partialMs ?? 0,
      inFlight: rows.some((p) => p.status !== "paid" && p.status !== "failed"),
      // the first payment of the hour was sent from this balance, the closing one left it at this level
      balanceBeforeCkb: [...paid].sort((a, b) => (a.paidAt ?? 0) - (b.paidAt ?? 0))[0]?.workerBalanceBeforeCkb ?? null,
      balanceAfterCkb: closing?.workerBalanceAfterCkb ?? null,
    });
  }
  return out;
}

export function CopyHash({ hash, label = "Copy payment hash" }: { hash: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted hover:text-ink"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(hash).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check size={18} /> : <Copy size={18} />}
      <span className="sr-only" aria-live="polite">{done ? "Copied" : ""}</span>
    </button>
  );
}

export function shareUrl(shift: Shift, g: HourGroup): string {
  const origin = window.location.origin;
  const speed = g.closing?.hourEndToPaidMs != null ? `${seconds(g.closing.hourEndToPaidMs)} after the hour ended` : "the moment the hour ended";
  const text =
    `Maya just got paid ${usd(g.paidCents)} for hour ${g.hour}, ${speed}. Fee: $0.00.\n` +
    `A real Fiber Network payment on CKB testnet. Receipt ${shortHash(g.closing?.paymentHash, 6)}\n`;
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(origin + "/proof")}`;
}

/** One line: what an early-pay app charges for the same money, next to Styca's $0.00. */
export function FeeCompare({ cents }: { cents: number }) {
  return (
    <p className="num mt-3 rounded-md bg-wash px-3 py-2 text-sm" aria-label="Fee comparison">
      <span className="text-muted">Early-pay app: </span>
      <span className="font-semibold text-stopped">$1.50 to $9.74 fee</span>
      <span className="text-muted"> | Styca: </span>
      <span className="font-semibold text-paid">$0.00 fee</span>
      <span className="text-muted"> (worker keeps the full {usd(cents)})</span>
    </p>
  );
}

export function HourReceipt({ shift, g, compact = false }: { shift: Shift; g: HourGroup; compact?: boolean }) {
  const c = g.closing;
  const ticks = g.payments.filter((p) => p.kind === "tick" && p.status === "paid").length;
  if (!g.done) return null;
  return (
    <article className="receipt land p-4" aria-label={`Hour ${g.hour} receipt`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-paid">
            <Check size={18} /> Paid
          </p>
          <h4 className="mt-0.5 font-display text-xl">
            Hour {g.hour}
            {g.partialMs ? <span className="font-sans text-base font-normal text-muted"> (worked {seconds(g.partialMs)} of it)</span> : null}
          </h4>
        </div>
        <div className="text-right">
          <p className="num font-display text-2xl font-semibold">{usd(g.paidCents)}</p>
          <p className="num text-sm text-muted">{ckb(g.paidShannons / 1e8)}</p>
        </div>
      </div>
      <dl className="num mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Fee</dt>
        <dd className="text-right font-semibold">{g.feeShannons === 0 ? "$0.00" : `${g.feeShannons} shannons`}</dd>
        {c?.hourEndToPaidMs != null && !c.recovered && (
          <>
            <dt className="text-muted">End of hour to paid</dt>
            <dd className="text-right font-semibold">{seconds(c.hourEndToPaidMs)}</dd>
          </>
        )}
        {c?.recovered && (
          <>
            <dt className="text-muted">Paid after restart</dt>
            <dd className="text-right font-semibold">once</dd>
          </>
        )}
        {c?.settleMs != null && (
          <>
            <dt className="text-muted">Fiber settle time</dt>
            <dd className="text-right">{ms(c.settleMs)}</dd>
          </>
        )}
        {!compact && (
          <>
            <dt className="text-muted">Payments this hour</dt>
            <dd className="text-right">{ticks > 0 ? `${ticks} live + 1 closing` : "1"}</dd>
            <dt className="text-muted">Worker node says</dt>
            <dd className="text-right">{c?.workerInvoice ?? "checking"}</dd>
          </>
        )}
      </dl>
      <FeeCompare cents={g.paidCents} />
      {g.balanceBeforeCkb !== null && g.balanceAfterCkb !== null && (
        <p className="num mt-2 text-sm">
          <span className="text-muted">Maya's channel balance: </span>
          <span className="font-semibold">{ckb(g.balanceBeforeCkb)}</span>
          <span className="text-muted"> before, </span>
          <span className="font-semibold">{ckb(g.balanceAfterCkb)}</span>
          <span className="text-muted"> after</span>
        </p>
      )}
      {c?.paymentHash && (
        <div className="mt-3 flex items-center gap-1 border-t border-dashed border-line pt-2">
          <p className="min-w-0 flex-1">
            <span className="block text-xs text-muted">Receipt number (payment hash)</span>
            <span className="hash" title={c.paymentHash}>{shortHash(c.paymentHash, 10)}</span>
          </p>
          <CopyHash hash={c.paymentHash} />
        </div>
      )}
      {!compact && g.payments.length > 1 && (
        <details className="mt-1 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-muted">All {g.payments.length} payment hashes for this hour</summary>
          <ol className="mt-1 space-y-1">
            {g.payments.map((p) => (
              <li key={p.key} className="num flex justify-between gap-3">
                <span className="text-muted">{p.kind === "tick" ? `Live pay ${p.tick}` : "Closing"} · {usd(p.amountCents)}</span>
                <span className="hash">{shortHash(p.paymentHash, 6)}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
      <a href={shareUrl(shift, g)} target="_blank" rel="noopener" className="btn btn-ghost btn-sm mt-3 w-full">
        <XLogo /> Share this receipt on X
      </a>
    </article>
  );
}

export function ChannelFacts({
  channelId,
  fundingTx,
  employerCkb,
  workerCkb,
}: {
  channelId: string | null;
  fundingTx: string | null;
  employerCkb: number | null;
  workerCkb: number | null;
}) {
  return (
    <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="text-muted">Payment channel</dt>
      <dd className="hash">{channelId ? shortHash(channelId, 10) : "not ready"}</dd>
      <dt className="text-muted">Opened on chain by</dt>
      <dd>
        {fundingTx ? (
          <a href={EXPLORER_TX + fundingTx} target="_blank" rel="noopener" className="hash inline-flex min-h-11 items-center gap-1 sm:min-h-0">
            {shortHash(fundingTx, 10)} <External size={14} />
            <span className="sr-only">(opens the CKB testnet explorer)</span>
          </a>
        ) : (
          "n/a"
        )}
      </dd>
      <dt className="text-muted">Employer node balance</dt>
      <dd className="num">{employerCkb === null ? "n/a" : ckb(employerCkb)}</dd>
      <dt className="text-muted">Worker node balance</dt>
      <dd className="num">{workerCkb === null ? "n/a" : ckb(workerCkb)}</dd>
    </dl>
  );
}
