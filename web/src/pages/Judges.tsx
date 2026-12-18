import { useEffect, useState } from "react";
import { api, hasToken } from "../api";
import type { Shift } from "../api";
import { useFrame, useShift, useStatus, useTitle } from "../hooks";
import { Alert, Bolt, Check, PauseIcon, PlayIcon, Power, StopIcon } from "../icons";
import { ckb, ms, seconds, shortHash, time, usd } from "../format";
import { ChannelFacts, CopyHash, HourReceipt, StatusBadge, groupHours, liveWorked } from "../components/ShiftParts";
import { ProofLine } from "../components/ProofLine";
import { PayInvoice } from "../components/PayInvoice";
import { Link } from "../router";

const STORE_KEY = "styca-judges-shift";

function readStoredShift(): string | null {
  const q = new URLSearchParams(window.location.search).get("shift");
  if (q && /^s_[a-z0-9]{8}$/.test(q)) return q;
  try {
    return sessionStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}

export function Judges() {
  useTitle(
    "Live paycheck demo: real Fiber payments, no sign-up | Styca",
    "Start a demo shift and watch Maya get paid for real over Fiber Network on CKB testnet, the moment each 8 second demo hour ends.",
  );
  const { status } = useStatus(3000);
  const [shiftId, setShiftId] = useState<string | null>(readStoredShift);
  const { shift, setShift, error: pollError, fetchedAt } = useShift(shiftId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFrame(!!shift && shift.status === "running");

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await api.start("judges");
      try {
        sessionStorage.setItem(STORE_KEY, s.id);
      } catch {
        // fine without storage
      }
      setShiftId(s.id);
      setShift(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const act = async (a: "pause" | "resume" | "stop" | "employer-off" | "employer-on") => {
    if (!shift) return;
    setBusy(true);
    setError(null);
    try {
      setShift(await api.action(shift.id, a));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rate = status?.rates;
  const hourSec = (rate?.judges.hourMs ?? 8000) / 1000;

  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">
      <div className="max-w-3xl">
        <p className="text-sm font-semibold text-paid">Live demo · real payments on CKB testnet · no sign-up</p>
        <h1 className="mt-2 text-4xl sm:text-5xl">Watch a live paycheck</h1>
        <p className="mt-3 text-lg text-muted">
          Maya works a short shift at Maya's Cafe. The moment each hour ends, the cafe's Fiber node pays Maya's Fiber node.
          You run the employer side.
        </p>
        <ul className="mt-4 flex flex-wrap gap-2 text-sm" aria-label="Demo settings">
          <li className="num rounded-full border border-line px-3 py-1 font-semibold">Demo hour = {hourSec} seconds</li>
          <li className="num rounded-full border border-line px-3 py-1">Pay {usd(rate?.hourlyRateCents ?? 1800)} an hour (demo)</li>
          <li className="num rounded-full border border-line px-3 py-1">
            Demo rate: 1 CKB = {usd(rate?.centsPerCkb ?? 10)}, demo only
          </li>
        </ul>
      </div>

      {error && (
        <div role="alert" className="mt-6 flex items-start gap-2 rounded-lg border border-stopped bg-stopped-wash p-4 text-stopped">
          <Alert className="mt-0.5 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      {!shift && (
        <StartPanel busy={busy} onStart={start} ready={status?.channel.ready ?? null} hourSec={hourSec} hours={rate?.judges.hours ?? 3} loading={!!shiftId && !pollError} />
      )}

      {shift && (
        <>
          <ShiftView shift={shift} fetchedAt={fetchedAt.current} busy={busy} act={act} statusFloat={status?.channel.payrollFloatCkb ?? null}
            channel={status?.channel ?? null} />
          {pollError && (
            <p role="status" className="mt-3 text-sm text-pending">Connection hiccup, retrying: {pollError}</p>
          )}
          {shift.closed && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-primary" onClick={start} disabled={busy}>
                <PlayIcon size={18} /> Start another shift
              </button>
              <Link to="/proof" className="btn btn-ghost">See every receipt</Link>
            </div>
          )}
        </>
      )}

      <PayInvoice employerPubkey={status?.nodes.employer.pubkey ?? null} />

      <section className="mt-14" aria-labelledby="proof-h">
        <h2 id="proof-h" className="text-2xl">Every payment so far</h2>
        <div className="mt-3"><ProofLine /></div>
      </section>
      <FeeTable />
    </div>
  );
}

function StartPanel({ busy, onStart, ready, hourSec, hours, loading }: { busy: boolean; onStart: () => void; ready: boolean | null; hourSec: number; hours: number; loading: boolean }) {
  if (loading) return <div className="panel mt-8 h-64 animate-pulse" aria-busy="true" aria-label="Loading your shift" />;
  return (
    <div className="panel mt-8 grid gap-8 p-6 md:grid-cols-[1.1fr_1fr] md:p-8">
      <div>
        <button type="button" className="btn btn-primary w-full text-lg sm:w-auto" style={{ minHeight: 56 }} onClick={onStart} disabled={busy || ready === false}>
          <PlayIcon size={20} /> {busy ? "Starting the shift..." : "Watch a live paycheck"}
        </button>
        {ready === false && (
          <p role="status" className="mt-3 flex items-center gap-2 text-stopped">
            <Alert size={18} /> The payment channel is not ready right now. No shift can start, and nothing is faked.
          </p>
        )}
        <p className="mt-4 text-muted">
          One tap starts a {hours} hour shift where each hour lasts {hourSec} seconds. It takes about {hours * hourSec} seconds.
        </p>
      </div>
      <ol className="space-y-3 text-[0.975rem]">
        <li className="flex gap-3"><Check className="mt-1 shrink-0 text-paid" /> <span>Maya's balance goes up every second. Each step is a real payment with its own receipt number.</span></li>
        <li className="flex gap-3"><Check className="mt-1 shrink-0 text-paid" /> <span>When the hour ends, the rest of the hour is paid and a receipt appears. Fee: $0.00.</span></li>
        <li className="flex gap-3"><Check className="mt-1 shrink-0 text-paid" /> <span>Switch off the employer server mid-shift. Finished hours stay paid. Restart it and the missed hour is paid once, never twice.</span></li>
      </ol>
    </div>
  );
}

function ShiftView({
  shift,
  fetchedAt,
  busy,
  act,
  statusFloat,
  channel,
}: {
  shift: Shift;
  fetchedAt: number;
  busy: boolean;
  act: (a: "pause" | "resume" | "stop" | "employer-off" | "employer-on") => void;
  statusFloat: number | null;
  channel: { channelId: string | null; fundingTx: string | null; employerBalanceCkb: number; workerBalanceCkb: number } | null;
}) {
  const worked = liveWorked(shift, fetchedAt);
  const total = shift.hours * shift.hourMs;
  const fullHours = Math.min(Math.floor(worked / shift.hourMs), shift.hours);
  const hourNow = Math.min(fullHours + 1, shift.hours);
  const inHour = worked >= total ? shift.hourMs : worked - fullHours * shift.hourMs;
  const groups = groupHours(shift);
  const doneGroups = groups.filter((g) => g.done).reverse();
  const current = groups.find((g) => g.hour === hourNow && !g.done);
  const ended = shift.closed || ["stopped", "completed", "float_low", "error"].includes(shift.status);
  const paidRows = shift.payouts.filter((p) => p.status === "paid" && p.kind !== "refill");
  const last = paidRows.sort((a, b) => (b.paidAt ?? 0) - (a.paidAt ?? 0))[0];
  const running = shift.status === "running";
  const mine = hasToken(shift.id);

  return (
    <div className="mt-8 grid gap-5 lg:grid-cols-2">
      <div className="contents lg:flex lg:flex-col lg:gap-5">
      {/* Employer */}
      <section className="panel order-1 p-5 sm:p-6" aria-labelledby="emp-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="emp-h" className="text-2xl">
            <span className="block font-sans text-sm font-semibold uppercase tracking-wide text-muted">Employer</span>
            Maya's Cafe
          </h2>
          <StatusBadge shift={shift} />
        </div>

        <div className="mt-5">
          <div className="num flex items-baseline justify-between">
            <p className="text-lg font-semibold">{ended ? "Shift over" : `Hour ${hourNow} of ${shift.hours}`}</p>
            <p className="text-muted" aria-hidden="true">{ended ? `${seconds(worked)} worked` : `${(inHour / 1000).toFixed(1)} of ${shift.hourMs / 1000} s`}</p>
          </div>
          <div className="mt-2 flex gap-1" role="progressbar" aria-label="Shift progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((worked / total) * 100)}>
            {Array.from({ length: shift.hours }, (_, i) => {
              const fill = Math.max(0, Math.min(1, (worked - i * shift.hourMs) / shift.hourMs));
              return (
                <div key={i} className="h-3 flex-1 overflow-hidden rounded-sm bg-wash">
                  <div className={`h-full ${shift.status === "paused" ? "bg-pending" : "bg-paid"}`} style={{ width: `${fill * 100}%` }} />
                </div>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-muted">Demo hour = {shift.hourMs / 1000} seconds. The hour is counted by our server clock.</p>
        </div>

        {!shift.closed && (
          <div className="mt-5 grid grid-cols-2 gap-2">
            {shift.status === "paused" ? (
              <button type="button" className="btn btn-ghost" onClick={() => act("resume")} disabled={busy || !mine}><PlayIcon size={18} /> Resume</button>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={() => act("pause")} disabled={busy || !running || !mine}><PauseIcon size={18} /> Pause</button>
            )}
            <button type="button" className="btn btn-danger" onClick={() => act("stop")} disabled={busy || ended || !mine}><StopIcon size={18} /> Stop shift</button>
            {shift.employerOnline ? (
              <button type="button" className="btn btn-danger col-span-2" onClick={() => act("employer-off")} disabled={busy || ended || !mine}>
                <Power size={18} /> Switch off employer server
              </button>
            ) : (
              <button type="button" className="btn btn-primary col-span-2" onClick={() => act("employer-on")} disabled={busy || !mine}>
                <Power size={18} /> Restart employer server
              </button>
            )}
          </div>
        )}

        {!mine && !shift.closed && (
          <p role="status" className="mt-4 rounded-lg bg-wash p-3 text-sm">
            You are watching a shift that another visitor started. Only the visitor who started a shift can pause, stop or switch off its server.
          </p>
        )}
        {!shift.employerOnline && !shift.closed && (
          <div role="status" className="mt-4 rounded-lg bg-stopped-wash p-4 text-[0.975rem]">
            <p className="flex items-center gap-2 font-semibold text-stopped"><Power size={18} /> Employer server is off</p>
            <p className="mt-1">Finished hours stay paid. They are already in Maya's balance. Maya keeps working; when you restart the server, any hour that ended while it was off is paid once.</p>
          </div>
        )}
        {shift.status === "float_low" && (
          <div role="status" className="mt-4 rounded-lg bg-stopped-wash p-4">
            <p className="flex items-center gap-2 font-semibold text-stopped"><Alert size={18} /> Payroll float is low</p>
            <p className="mt-1">The employer's channel balance could not cover the next payment, so the shift stopped safely. Every payment before this point stays paid.</p>
          </div>
        )}
        {shift.status === "error" && shift.note && (
          <div role="status" className="mt-4 rounded-lg bg-stopped-wash p-4">
            <p className="font-semibold text-stopped">A payment could not be made</p>
            <p className="mt-1 text-sm">{shift.note}. The shift stopped. Nothing was faked.</p>
          </div>
        )}

      </section>

      <section className="panel order-3 p-5 sm:p-6" aria-label="Payroll float and channel">        
          <p className="font-semibold">Payroll float</p>
          <p className="num mt-1 text-2xl font-display">{statusFloat === null ? "..." : ckb(statusFloat, 0)}</p>
          <p className="text-sm text-muted">Money the cafe has ready in its Fiber channel to pay hours. Nothing is held back from Maya.</p>
          <div className="mt-4">
            <ChannelFacts channelId={channel?.channelId ?? shift.channelId} fundingTx={channel?.fundingTx ?? null}
              employerCkb={channel?.employerBalanceCkb ?? null} workerCkb={channel?.workerBalanceCkb ?? null} />
          </div>
              </section>

      </div>

      {/* Worker */}
      <section className="panel order-2 p-5 sm:p-6 lg:self-start" aria-labelledby="wrk-h">
        <h2 id="wrk-h" className="text-2xl">
          <span className="block font-sans text-sm font-semibold uppercase tracking-wide text-muted">Worker</span>
          Maya
        </h2>
        <div className="mt-4">
          <p className="text-sm text-muted">Paid to Maya this shift</p>
          <p key={shift.earnedShannons} className="num bump font-display text-5xl font-semibold" aria-live="polite">{usd(shift.earnedCents)}</p>
          <p className="num text-muted">{ckb(shift.earnedShannons / 1e8)} · fees {shift.feeShannons === 0 ? "$0.00" : `${shift.feeShannons} shannons`}</p>
        </div>

        {!ended && shift.tickMs > 0 && (
          <div className="mt-4 rounded-lg bg-paid-wash p-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-paid"><Bolt size={16} /> Live pay building up this hour</p>
            <p className="num mt-1">
              <span className="font-semibold">{usd(current?.paidCents ?? 0)}</span> of {usd(shift.hourPayCents)} for hour {hourNow}
            </p>
            <p className="text-xs text-muted">Every {shift.tickMs / 1000} second step is its own real payment with its own hash.</p>
          </div>
        )}

        {last && (
          <div className="mt-3 flex items-center gap-1 text-sm">
            <p className="min-w-0 flex-1">
              <span className="text-muted">Last payment {time(last.paidAt)} · {ms(last.settleMs ?? last.fiberMs)} · </span>
              <span className="hash">{shortHash(last.paymentHash, 6)}</span>
            </p>
            {last.paymentHash && <CopyHash hash={last.paymentHash} />}
          </div>
        )}

        <h3 className="mt-6 text-lg">Receipts</h3>
        <div className="mt-2 space-y-3">
          {doneGroups.length === 0 && (
            <p className="rounded-lg border border-dashed border-line p-4 text-muted">
              {ended ? "No full hour was worked in this shift." : "The first receipt lands the moment hour 1 ends."}
            </p>
          )}
          {doneGroups.map((g) => <HourReceipt key={g.hour} shift={shift} g={g} />)}
        </div>
      </section>

      <section className="panel order-4 p-5 sm:p-6 lg:col-span-2" aria-labelledby="log-h">
        <h2 id="log-h" className="text-xl">What happened</h2>
        <ol className="mt-3 space-y-2 text-[0.95rem]">
          {timeline(shift, groups).map((e, i) => (
            <li key={i} className="grid grid-cols-[5.5rem_1fr] gap-2">
              <span className="num text-muted">{time(e.at)}</span>
              <span className="flex gap-1.5">{e.paid && <Check size={16} className="mt-1 shrink-0 text-paid" />}{e.text}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">Shift {shift.id}</p>
      </section>
    </div>
  );
}

function timeline(shift: Shift, groups: ReturnType<typeof groupHours>) {
  const items: { at: number; text: string; paid: boolean }[] = shift.events
    .filter((e) => e.type !== "recovered")
    .map((e) => ({ at: e.at, text: e.detail ?? e.type, paid: false }));
  for (const g of groups) {
    if (!g.done || !g.closing?.paidAt) continue;
    items.push({
      at: g.closing.paidAt,
      text: `Hour ${g.hour} paid in full: ${usd(g.paidCents)}${g.closing.recovered ? " (paid once, after the restart)" : ""}.`,
      paid: true,
    });
  }
  return items.sort((a, b) => a.at - b.at);
}

export function FeeTable() {
  return (
    <section className="mt-14" aria-labelledby="fee-h">
      <h2 id="fee-h" className="text-2xl">One hour of pay, side by side</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-line p-5">
          <p className="font-semibold">Early-pay app</p>
          <p className="num mt-2 text-3xl font-display">$18.00 <span className="text-stopped">minus $1.50 to $9.74</span></p>
          <p className="mt-2 text-muted">A fee to get your own wages before payday. South Carolina found fees on 79% of early-pay transfers (state report, 31 Mar 2026).</p>
        </div>
        <div className="rounded-lg border-2 border-paid p-5">
          <p className="flex items-center gap-1.5 font-semibold text-paid"><Check size={18} /> Styca</p>
          <p className="num mt-2 text-3xl font-display">$18.00, fee $0.00</p>
          <p className="mt-2 text-muted">Paid when the hour ends. No advance, so nothing to charge for.</p>
        </div>
      </div>
    </section>
  );
}
