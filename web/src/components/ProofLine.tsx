import { useStatus } from "../hooks";
import { usd } from "../format";
import { Link } from "../router";

/** The live Proof Line, read from the real payment log on every load. */
export function ProofLine({ big = false }: { big?: boolean }) {
  const { status, error } = useStatus(5000);
  if (error && !status) return <p className="text-muted">The payment log is not reachable right now.</p>;
  if (!status) return <p className={`${big ? "h-14" : "h-7"} w-full max-w-xl animate-pulse rounded bg-wash`} aria-label="Loading live count" />;
  const p = status.proof;
  const secs = p.medianHourEndToPaidMs != null ? (p.medianHourEndToPaidMs / 1000).toFixed(1) : null;
  if (p.paychecks === 0) {
    return (
      <p className={big ? "text-lg" : ""}>
        No paychecks in the log yet. <Link to="/judges">Start the first one</Link>.
      </p>
    );
  }
  return (
    <p className={`num ${big ? "text-lg sm:text-xl" : ""}`} aria-live="polite">
      <strong className="font-semibold">{p.paychecks.toLocaleString("en-US")} hourly paychecks paid</strong>,{" "}
      <strong className="font-semibold text-paid">{usd(p.feeCents)} in fees</strong>
      {secs ? <>, about <strong className="font-semibold">{secs} seconds</strong> from the end of the hour to money in hand</> : null}.{" "}
      <span className="text-muted">
        Plus {p.ticks.toLocaleString("en-US")} live pay payments. <Link to="/proof">Check every receipt</Link>.
      </span>
    </p>
  );
}
