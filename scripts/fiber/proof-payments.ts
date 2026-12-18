// Makes one real invoice payment and one real keysend payment from the
// employer node (A) to the worker node (B) over the open channel, and prints
// the receipts as markdown. Run: node --experimental-strip-types scripts/fiber/proof-payments.ts
import { FiberClient } from "../../server/src/fiber.ts";

const A = new FiberClient(process.env.FIBER_EMPLOYER_RPC ?? "http://127.0.0.1:8227", "employer");
const B = new FiberClient(process.env.FIBER_WORKER_RPC ?? "http://127.0.0.1:8237", "worker");

async function waitFor(hash: string) {
  for (let i = 0; i < 600; i++) {
    const p = await A.getPayment(hash);
    if (p.status === "Success" || p.status === "Failed") return p;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("payment did not finish in time");
}

const a = await A.nodeInfo();
const b = await B.nodeInfo();
const ch = (await A.listChannels(b.pubkey)).find((c) => c.state.state_name === "ChannelReady");
if (!ch) throw new Error("no ready channel between A and B");

// 1. Invoice payment, 1 CKB
const inv = await B.newInvoice(100_000_000, "Styca setup proof, invoice payment");
let t0 = performance.now();
const sent = await A.sendPayment(inv.invoice_address);
const p1 = await waitFor(sent.payment_hash);
const ms1 = Math.round(performance.now() - t0);
const invStatus = await B.getInvoice(sent.payment_hash);

// 2. Keysend, 0.0001 CKB
t0 = performance.now();
const ks = await A.call<{ payment_hash: string }>("send_payment", {
  target_pubkey: b.pubkey,
  amount: "0x2710",
  keysend: true,
});
const p2 = await waitFor(ks.payment_hash);
const ms2 = Math.round(performance.now() - t0);

const fundingTx = ch.channel_outpoint ? ch.channel_outpoint.slice(0, 66) : "unknown";
console.log(`| Item | Value |
| --- | --- |
| Run at (UTC) | ${new Date().toISOString()} |
| fnn version | ${a.version} (${a.commit_hash}) |
| Employer node (A) pubkey | \`${a.pubkey}\` |
| Worker node (B) pubkey | \`${b.pubkey}\` |
| Channel id | \`${ch.channel_id}\` |
| Funding tx | [\`${fundingTx}\`](https://testnet.explorer.nervos.org/transaction/${fundingTx}) |
| Invoice payment, 1 CKB | \`${p1.payment_hash}\` status ${p1.status}, fee ${BigInt(p1.fee)} shannons, ${ms1} ms, worker invoice ${invStatus.status} |
| Keysend, 0.0001 CKB | \`${p2.payment_hash}\` status ${p2.status}, fee ${BigInt(p2.fee)} shannons, ${ms2} ms |`);
