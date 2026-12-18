// Real payments between the two local fnn testnet nodes. Nothing is mocked.
import { afterAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { A, B, giveBack, invoiceStatus, sleep, waitPayment, workerBalance } from "./helpers.ts";
import { Engine } from "../../server/src/engine.ts";
import { Ledger } from "../../server/src/db.ts";
import { loadConfig } from "../../server/src/config.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "styca-fiber-"));
let paidTotal = 0;
afterAll(async () => {
  await giveBack(paidTotal);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("Fiber testnet nodes", () => {
  it("pays a 0.0001 CKB invoice from employer to worker with no fee", async () => {
    const inv = await B.newInvoice(10_000, "Styca test, tiny invoice");
    const sent = await A.sendPayment(inv.invoice_address);
    const p = await waitPayment(A, sent.payment_hash);
    expect(p.status).toBe("Success");
    expect(BigInt(p.fee)).toBe(0n);
    for (let i = 0; i < 20; i++) {
      if ((await B.getInvoice(sent.payment_hash)).status === "Paid") break;
      await sleep(100);
    }
    expect((await B.getInvoice(sent.payment_hash)).status).toBe("Paid");
    paidTotal += 10_000;
  });

  it("refuses to settle the same invoice twice", async () => {
    const inv = await B.newInvoice(10_000, "Styca test, pay once");
    const sent = await A.sendPayment(inv.invoice_address);
    await waitPayment(A, sent.payment_hash);
    paidTotal += 10_000;
    await expect(A.sendPayment(inv.invoice_address)).rejects.toThrow();
  });

  it("runs a whole shift through the engine with real payments, and the worker node agrees with the ledger", async () => {
    process.env.STYCA_JUDGES_HOUR_MS = "2000";
    process.env.STYCA_JUDGES_TICK_MS = "500";
    process.env.STYCA_JUDGES_HOURS = "2";
    process.env.STYCA_REFILL_AFTER_SHIFT = "false";
    process.env.STYCA_NAMESPACE = "test";
    const cfg = loadConfig();
    const ledger = new Ledger(path.join(dir, "engine.db"));
    const engine = new Engine({ ...cfg, dbPath: path.join(dir, "engine.db") }, ledger, A, B);
    await engine.init();
    await sleep(800); // let earlier payments settle in the channel state
    const before = await workerBalance();
    engine.start(20);
    const s = engine.startShift("judges", "fiber-test");
    for (let i = 0; i < 200 && !ledger.getShift(s.id)!.closed; i++) await sleep(100);
    engine.stop();
    await engine.drain();
    const rows = ledger.payoutsForShift(s.id);
    expect(ledger.getShift(s.id)!.status).toBe("completed");
    expect(rows.filter((r) => r.kind === "hour").map((r) => r.hour)).toEqual([1, 2]);
    expect(rows.every((r) => r.status === "paid" && r.fee === 0)).toBe(true);
    expect(new Set(rows.map((r) => r.payment_hash)).size).toBe(rows.length);
    for (const r of rows) expect(await invoiceStatus(r.payment_hash!)).toBe("Paid");
    const paid = ledger.paidForShift(s.id);
    expect(paid).toBe(2 * s.hour_pay);
    await sleep(300);
    expect((await workerBalance()) - before).toBe(paid);
    paidTotal += paid;
    ledger.close();
  });

  it("pays an outside invoice for real, logs it once as external, and returns honest errors", async () => {
    process.env.STYCA_NAMESPACE = "test";
    const cfg = loadConfig();
    const file = path.join(dir, "external.db");
    const ledger = new Ledger(file);
    const engine = new Engine({ ...cfg, dbPath: file, refillAfterShift: false }, ledger, A, B);
    await engine.init();
    await sleep(500);
    const before = await workerBalance();
    const inv = await B.newInvoice(100_000_000, "Styca test, outside invoice");
    const row = await engine.payExternal(inv.invoice_address, "fiber-ext");
    expect(row.kind).toBe("external");
    expect(row.status).toBe("paid");
    expect(row.fee).toBe(0);
    expect(row.settle_ms).toBeGreaterThan(0);
    expect(await invoiceStatus(row.payment_hash!)).toBe("Paid");
    // the same invoice a second time is not paid again
    await expect(engine.payExternal(inv.invoice_address, "fiber-ext")).resolves.toMatchObject({ status: "paid" });
    await sleep(500);
    expect((await workerBalance()) - before).toBe(100_000_000);
    paidTotal += 100_000_000;
    expect(ledger.proof("test", 10, 0, "external")).toHaveLength(1);
    // garbage and over-cap invoices are refused before any money moves
    await expect(engine.payExternal("fibt" + "q".repeat(60), "fiber-ext2")).rejects.toMatchObject({ status: 400 });
    const big = await B.newInvoice(600_000_000, "Styca test, too big");
    await expect(engine.payExternal(big.invoice_address, "fiber-ext2")).rejects.toMatchObject({ status: 400 });
    // an invoice the employer node cannot pay (its own) fails honestly, with no fake success
    const own = await A.newInvoice(100_000_000, "Styca test, own invoice");
    await expect(engine.payExternal(own.invoice_address, "fiber-ext3")).rejects.toMatchObject({ status: expect.any(Number) });
    expect(ledger.proof("test", 10, 0, "external")).toHaveLength(1);
    ledger.close();
  });
});
