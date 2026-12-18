import { useId, useState } from "react";
import { api } from "../api";
import type { Payout } from "../api";
import { Alert, Check } from "../icons";
import { ckb, ms, shortHash } from "../format";
import { CopyHash } from "./ShiftParts";
import { Link } from "../router";

/**
 * Outside-invoice panel for developers running a Fiber testnet node: answers the "both nodes are yours" question.
 * The employer node pays an invoice a visitor made, for real, or says exactly why not.
 */
export function PayInvoice({ employerPubkey }: { employerPubkey: string | null }) {
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<Payout | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setPaid(null);
    try {
      setPaid(await api.externalPayout(text));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="panel mt-10 p-5 sm:p-6" id="pay-invoice">
      <summary className="flex min-h-11 cursor-pointer items-center text-xl font-semibold">
        For developers running a Fiber testnet node: pay an outside invoice
      </summary>
      <div className="mt-3 max-w-3xl space-y-3">
        <p>
          Both nodes in the demo are ours, so here is a way to check the payments are real. Make an invoice on your own Fiber testnet node
          (it starts with <span className="hash">fibt</span>, up to 5 CKB) and paste it. Styca's employer node pays it.
        </p>
        <p>
          <strong className="font-semibold">Routing note:</strong> this hosted demo runs one private testnet channel, to the worker node, so
          an outside invoice needs a channel route to this employer node, or you can open a second channel on your own deployment with{" "}
          <span className="hash">/api/operator/open-channel</span>.
        </p>
        <p className="text-sm text-muted">
          Limits: 3 attempts an hour for each visitor (failed claimed payouts count), 5 CKB each, 50 CKB a day for everyone. If there is no route you
          get that exact error, and nothing is faked.
        </p>
        {employerPubkey && (
          <p className="text-sm">
            <span className="text-muted">Employer node public key: </span>
            <span className="hash">{employerPubkey}</span>
          </p>
        )}
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor={id} className="block font-semibold">Fiber testnet invoice</label>
          <textarea
            id={id}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            placeholder="fibt..."
            className="hash w-full rounded-xl border border-line bg-surface p-3 text-ink"
          />
          <button type="submit" className="btn btn-primary" disabled={busy || text.trim().length < 20}>
            {busy ? "Paying, this can take up to 30 seconds..." : "Pay this invoice"}
          </button>
        </form>
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-stopped bg-stopped-wash p-4 text-stopped">
            <Alert className="mt-0.5 shrink-0" />
            <p>{error}</p>
          </div>
        )}
        {paid && (
          <article className="receipt p-4" aria-label="Outside invoice receipt">
            <p className="flex items-center gap-1.5 font-semibold text-paid"><Check size={18} /> Paid, for real</p>
            <dl className="num mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">Amount</dt>
              <dd className="text-right font-semibold">{ckb(paid.amountCkb)}</dd>
              <dt className="text-muted">Fee</dt>
              <dd className="text-right font-semibold">{paid.feeShannons ? `${paid.feeShannons} shannons` : "0 shannons"}</dd>
              <dt className="text-muted">Settle time</dt>
              <dd className="text-right font-semibold">{ms(paid.settleMs)}</dd>
            </dl>
            {paid.paymentHash && (
              <div className="mt-3 flex items-center gap-1 border-t border-dashed border-line pt-2">
                <p className="min-w-0 flex-1">
                  <span className="block text-xs text-muted">Payment hash</span>
                  <span className="hash" title={paid.paymentHash}>{shortHash(paid.paymentHash, 10)}</span>
                </p>
                <CopyHash hash={paid.paymentHash} />
              </div>
            )}
            <p className="mt-2 text-sm">Logged as an outside invoice on <Link to="/proof">the receipts page</Link>.</p>
          </article>
        )}
      </div>
    </details>
  );
}
