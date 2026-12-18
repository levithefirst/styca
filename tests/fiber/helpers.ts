import { FiberClient } from "../../server/src/fiber.ts";

export const A = new FiberClient(process.env.FIBER_EMPLOYER_RPC ?? "http://127.0.0.1:8227", "employer");
export const B = new FiberClient(process.env.FIBER_WORKER_RPC ?? "http://127.0.0.1:8237", "worker");

/** Worker node's spendable side of the channel with the employer, in shannons. */
export async function workerBalance(): Promise<number> {
  const a = await A.nodeInfo();
  const ch = (await B.listChannels(a.pubkey)).find((c) => c.state.state_name === "ChannelReady");
  if (!ch) throw new Error("no ready channel; run npm run fiber:setup");
  return Number(BigInt(ch.local_balance));
}

export async function waitPayment(client: FiberClient, hash: string) {
  for (let i = 0; i < 1500; i++) {
    const p = await client.getPayment(hash);
    if (p.status === "Success" || p.status === "Failed") return p;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("payment did not finish");
}

/** Sends demo pay back from the worker node to the employer node (testnet only). */
export async function giveBack(shannons: number) {
  if (shannons <= 0) return;
  const inv = await A.newInvoice(shannons, "Styca test refill");
  const p = await B.sendPayment(inv.invoice_address);
  await waitPayment(B, p.payment_hash);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The worker invoice moves Received then Paid a few ms after Success. */
export async function invoiceStatus(hash: string): Promise<string> {
  let st = "";
  for (let i = 0; i < 30; i++) {
    st = (await B.getInvoice(hash)).status;
    if (st === "Paid") return st;
    await sleep(100);
  }
  return st;
}
