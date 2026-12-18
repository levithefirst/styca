// Test double for the engine's unit tests only. It follows the one Fiber rule
// exactly-once depends on: an invoice can be settled at most once. The app
// itself never uses this; every demo payment goes to real fnn nodes.
import { FiberRpcError } from "../../server/src/fiber.ts";
import type { FiberLike } from "../../server/src/engine.ts";

export class FakeNetwork {
  invoices = new Map<string, { amount: number; paid: boolean; payee: string }>();
  payments = new Map<string, { status: "Success" | "Failed"; payer: string }>();
  settled: { hash: string; amount: number; payer: string }[] = [];
  balances: Record<string, number> = { employer: 3000e8, worker: 0 };
  /** Called after a payment settles but before send_payment returns. Throw to simulate a crash. */
  afterSettle: ((hash: string) => void) | null = null;
  /** Throw before send_payment does anything. */
  beforeSend: ((invoice: string) => void) | null = null;
  n = 0;
  /** After each settled payment, list_channels keeps showing the old balances for this many reads. */
  lagReads = 0;
  stale: { balances: Record<string, number>; left: number } | null = null;
}

export function fakeNode(net: FakeNetwork, name: "employer" | "worker"): FiberLike {
  const other = name === "employer" ? "worker" : "employer";
  const pubkey = name === "employer" ? "02aa" : "03bb";
  return {
    async nodeInfo() {
      return { version: "test", commit_hash: "test", pubkey, default_funding_lock_script: { code_hash: "0x", hash_type: "type", args: "0x" }, channel_count: "0x1", peers_count: "0x1" };
    },
    async listChannels() {
      const b = net.stale && net.stale.left > 0 ? net.stale.balances : net.balances;
      if (net.stale && net.stale.left > 0) net.stale.left--;
      return [{
        channel_id: "0xchan", channel_outpoint: "0x" + "ab".repeat(32) + "00000000", pubkey: "03bb",
        state: { state_name: "ChannelReady" },
        local_balance: "0x" + BigInt(b[name]).toString(16),
        remote_balance: "0x" + BigInt(b[other]).toString(16),
        offered_tlc_balance: "0x0", received_tlc_balance: "0x0", is_acceptor: false, enabled: true, created_at: "0x0",
      }];
    },
    async listPeers() {
      return [{ pubkey: name === "employer" ? "03bb" : "02aa", address: "x" }];
    },
    async connectPeer() {
      return null;
    },
    async newInvoice(amount: number) {
      const hash = "0x" + (++net.n).toString(16).padStart(64, "0");
      const addr = "fibt" + hash;
      net.invoices.set(addr, { amount, paid: false, payee: name });
      return { invoice_address: addr, invoice: { data: { payment_hash: hash } } };
    },
    async sendPayment(invoice: string) {
      net.beforeSend?.(invoice);
      const inv = net.invoices.get(invoice);
      if (!inv) throw new FiberRpcError("invoice not found", -32000);
      const hash = invoice.slice(4);
      if (net.payments.has(hash)) throw new FiberRpcError("Payment session already exists", -32000);
      if (net.balances[name] < inv.amount) {
        net.payments.set(hash, { status: "Failed", payer: name });
        return { payment_hash: hash, status: "Failed", created_at: "0x0", last_updated_at: "0x0", fee: "0x0", failed_error: "no balance" };
      }
      inv.paid = true;
      if (net.lagReads > 0) net.stale = { balances: { ...net.balances }, left: net.lagReads };
      net.balances[name] -= inv.amount;
      net.balances[inv.payee] += inv.amount;
      net.payments.set(hash, { status: "Success", payer: name });
      net.settled.push({ hash, amount: inv.amount, payer: name });
      net.afterSettle?.(hash);
      return { payment_hash: hash, status: "Success", created_at: "0x1", last_updated_at: "0x3", fee: "0x0" };
    },
    async getPayment(hash: string) {
      const p = net.payments.get(hash);
      if (!p || p.payer !== name) throw new FiberRpcError("Payment session not found", -32000);
      return { payment_hash: hash, status: p.status, created_at: "0x1", last_updated_at: "0x3", fee: "0x0" };
    },
    async parseInvoice(invoice: string) {
      const inv = net.invoices.get(invoice);
      if (!inv) throw new FiberRpcError("invalid invoice", -32602);
      return { invoice: { currency: "Fibt", amount: "0x" + BigInt(inv.amount).toString(16), data: { payment_hash: invoice.slice(4), timestamp: "0x1" } } };
    },
    async getInvoice(hash: string) {
      const inv = net.invoices.get("fibt" + hash);
      if (!inv) throw new FiberRpcError("not found", -32000);
      return { invoice_address: "fibt" + hash, status: inv.paid ? "Paid" : "Open" };
    },
  };
}
