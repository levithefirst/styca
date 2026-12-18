import { useState } from "react";
import { api } from "../api";
import { useFrame, useShift, useStatus, useTitle } from "../hooks";
import { Alert, Bolt, PlayIcon, StopIcon } from "../icons";
import { ckb, usd } from "../format";
import { HourReceipt, StatusBadge, groupHours, liveWorked } from "../components/ShiftParts";
import { Link } from "../router";

const STORE_KEY = "styca-try-shift";

export function Try() {
  useTitle("You are Maya: work a shift, get paid each hour | Styca", "Play Maya, a barista. Start a shift and watch each 30 second demo hour get paid the moment it ends, for real on CKB testnet.");
  const { status } = useStatus(5000);
  const [shiftId, setShiftId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(STORE_KEY);
    } catch {
      return null;
    }
  });
  const { shift, setShift, fetchedAt } = useShift(shiftId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFrame(!!shift && shift.status === "running");
  const hourSec = (status?.rates.try.hourMs ?? 30000) / 1000;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await api.start("try");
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
  const stop = async () => {
    if (!shift) return;
    setBusy(true);
    try {
      setShift(await api.action(shift.id, "stop"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const worked = shift ? liveWorked(shift, fetchedAt.current) : 0;
  const ended = !!shift && (shift.closed || shift.status !== "running" && shift.status !== "paused");
  const fullHours = shift ? Math.min(Math.floor(worked / shift.hourMs), shift.hours) : 0;
  const inHour = shift ? (ended ? 0 : worked - fullHours * shift.hourMs) : 0;
  const groups = shift ? groupHours(shift) : [];
  const done = groups.filter((g) => g.done).reverse();
  const current = shift ? groups.find((g) => g.hour === fullHours + 1 && !g.done) : undefined;

  return (
    <div className="mx-auto max-w-2xl px-4 pt-8 sm:px-6 sm:pt-12">
      <p className="text-sm font-semibold text-paid">Worker view · real payments on CKB testnet</p>
      <h1 className="mt-2 text-4xl sm:text-5xl">You are Maya.</h1>
      <p className="mt-3 text-lg text-muted">
        You make coffee at Maya's Cafe for $18.00 an hour (demo pay). Start your shift and watch every hour get paid the moment it ends.
        Here one hour lasts {hourSec} seconds.
      </p>

      {error && (
        <div role="alert" className="mt-6 flex items-start gap-2 rounded-lg border border-stopped bg-stopped-wash p-4 text-stopped">
          <Alert className="mt-0.5 shrink-0" /> <p>{error}</p>
        </div>
      )}

      <section className="panel mt-6 p-5 sm:p-6" aria-label="Your shift">
        {!shift ? (
          <>
            <p className="text-muted">Shift not started.</p>
            <button type="button" className="btn btn-primary mt-4 w-full text-lg" style={{ minHeight: 56 }} onClick={start} disabled={busy}>
              <PlayIcon size={20} /> {busy ? "Clocking in..." : "Start my shift"}
            </button>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="num text-lg font-semibold">
                {ended ? "Shift over" : `Hour ${fullHours + 1} of ${shift.hours} · ${(inHour / 1000).toFixed(0)} of ${hourSec} s`}
              </p>
              <StatusBadge shift={shift} />
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-sm bg-wash" aria-hidden="true">
              <div className="h-full bg-paid" style={{ width: `${(inHour / shift.hourMs) * 100}%` }} />
            </div>
            <p className="mt-6 text-sm text-muted">In your pocket</p>
            <p key={shift.earnedShannons} className="num bump font-display text-6xl font-semibold" aria-live="polite">{usd(shift.earnedCents)}</p>
            <p className="num text-muted">{ckb(shift.earnedShannons / 1e8)} · fees $0.00</p>
            {!ended && shift.tickMs > 0 && (
              <p className="num mt-3 flex items-center gap-1.5 text-sm text-paid">
                <Bolt size={16} /> Live pay building up this hour: {usd(current?.paidCents ?? 0)} of {usd(shift.hourPayCents)}
              </p>
            )}
            {!ended ? (
              <button type="button" className="btn btn-danger mt-5 w-full" onClick={stop} disabled={busy}>
                <StopIcon size={18} /> End my shift
              </button>
            ) : (
              <button type="button" className="btn btn-primary mt-5 w-full" onClick={start} disabled={busy}>
                <PlayIcon size={18} /> Start a new shift
              </button>
            )}
            <p className="mt-2 text-sm text-muted">Ending early? The time you worked in this hour is paid too.</p>
          </>
        )}
      </section>

      {shift && (
        <section className="mt-6" aria-labelledby="mine-h">
          <h2 id="mine-h" className="text-2xl">My paychecks</h2>
          <div className="mt-3 space-y-3">
            {done.length === 0 && <p className="rounded-lg border border-dashed border-line p-4 text-muted">Your first paycheck lands when hour 1 ends.</p>}
            {done.map((g) => <HourReceipt key={g.hour} shift={shift} g={g} compact />)}
          </div>
        </section>
      )}

      <p className="mt-8 text-muted">
        Want the employer side too, with the off switch? <Link to="/judges">Open the live demo</Link>.
      </p>
    </div>
  );
}
