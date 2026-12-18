import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { Engine } from "../../server/src/engine.ts";
import { createServer, csvCell } from "../../server/src/http.ts";
import { Ledger } from "../../server/src/db.ts";
import type { Config } from "../../server/src/config.ts";
import { FakeNetwork, fakeNode } from "./fake-fiber.ts";

const HOUR_PAY = 180e8; // $18.00 at 1 CKB = $0.10

function testConfig(dbPath: string, over: Partial<Config> = {}): Config {
  return {
    port: 0,
    dataDir: path.dirname(dbPath),
    dbPath,
    namespace: "test",
    employerRpc: "",
    workerRpc: "",
    operatorToken: "",
    publicUrl: "",
    webDir: "",
    hourlyRateCents: 1800,
    centsPerCkb: 10,
    modes: {
      judges: { hourMs: 10_000, tickMs: 1_000, hours: 3 },
      try: { hourMs: 30_000, tickMs: 0, hours: 2 },
    },
    maxRunningShifts: 5,
    startCooldownMs: 0,
    maxShiftsPerDay: 1000,
    floatReserveShannons: 0,
    refillAfterShift: false,
    paymentConcurrency: 2,
    pausedAutoStopMs: 60_000,
    endedOfflineGraceMs: 15_000,
    external: { maxPerHour: 3, maxPerInvoiceShannons: 5e8, maxPerDayShannons: 50e8 },
    ...over,
  };
}

let dir: string;
let dbPath: string;
let t: number;
const clock = () => t;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "styca-test-"));
  dbPath = path.join(dir, "ledger.db");
  t = 1_800_000_000_000;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

async function boot(net: FakeNetwork, over: Partial<Config> = {}) {
  const ledger = new Ledger(dbPath);
  const engine = new Engine(testConfig(dbPath, over), ledger, fakeNode(net, "employer"), fakeNode(net, "worker"), clock);
  await engine.init();
  return { engine, ledger };
}

/** Moves the fake clock forward in steps, letting the engine pay as it goes. */
async function advance(engine: Engine, ms: number, step = 250) {
  for (let done = 0; done < ms; done += step) {
    t += Math.min(step, ms - done);
    for (let i = 0; i < 4; i++) {
      engine.loop();
      await engine.drain();
    }
  }
}

function hourRows(ledger: Ledger, shiftId: string) {
  return ledger.payoutsForShift(shiftId).filter((p) => p.kind === "hour");
}

describe("ledger keys", () => {
  it("lets a payout key be claimed only once", () => {
    const ledger = new Ledger(dbPath);
    const row = {
      key: "s_aaaaaaaa:h1", shift_id: "s_aaaaaaaa", namespace: "test", kind: "hour" as const, hour: 1, tick: 0,
      partial_ms: 0, amount: 1, due_at: 0, created_at: 0, channel_id: null, recovered: 0,
    };
    expect(ledger.claimPayout(row)).toBe(true);
    expect(ledger.claimPayout(row)).toBe(false);
    expect(ledger.claimPayout({ ...row, amount: 999 })).toBe(false);
    expect(ledger.getPayout(row.key)?.amount).toBe(1);
  });
});

describe("payout engine", () => {
  it("pays every finished hour exactly once, live pay plus closing adds up to the hourly rate", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const s = engine.startShift("judges", "c1");
    await advance(engine, 31_000);
    const shift = ledger.getShift(s.id)!;
    expect(shift.status).toBe("completed");
    expect(shift.closed).toBe(1);
    const hours = hourRows(ledger, s.id);
    expect(hours.map((h) => h.hour)).toEqual([1, 2, 3]);
    for (const h of [1, 2, 3]) {
      const rows = ledger.payoutsForShift(s.id).filter((p) => p.hour === h);
      expect(rows.every((r) => r.status === "paid")).toBe(true);
      expect(rows.reduce((a, r) => a + r.amount, 0)).toBe(HOUR_PAY);
    }
    // every ledger row maps to exactly one settled payment, and nothing else settled
    const hashes = ledger.payoutsForShift(s.id).map((r) => r.payment_hash);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(net.settled.length).toBe(hashes.length);
    expect(net.balances.worker).toBe(3 * HOUR_PAY);
    expect(ledger.paidForShift(s.id)).toBe(3 * HOUR_PAY);
  });

  it("pays nothing for paused time", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const s = engine.startShift("try", "c1");
    await advance(engine, 10_000, 500);
    engine.pause(s.id);
    await advance(engine, 60_000, 1000);
    expect(hourRows(ledger, s.id)).toHaveLength(0);
    engine.resume(s.id);
    await advance(engine, 20_500, 500);
    expect(hourRows(ledger, s.id).map((r) => r.hour)).toEqual([1]);
  });

  it("stop pays the time worked in the unfinished hour, and nothing after", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const s = engine.startShift("try", "c1");
    await advance(engine, 45_000, 500); // 1.5 hours of 30 s
    engine.stopShift(s.id);
    await advance(engine, 60_000, 1000);
    const hours = hourRows(ledger, s.id);
    expect(hours.map((h) => [h.hour, h.status])).toEqual([[1, "paid"], [2, "paid"]]);
    expect(hours[1].partial_ms).toBe(15_000);
    expect(ledger.paidForShift(s.id)).toBe(HOUR_PAY * 1.5);
    expect(ledger.getShift(s.id)!.closed).toBe(1);
  });

  it("switch off employer: finished hours stay paid, missed hour is paid once on restart", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const s = engine.startShift("judges", "c1");
    await advance(engine, 12_000);
    const before = ledger.paidForShift(s.id);
    expect(hourRows(ledger, s.id).map((r) => r.status)).toEqual(["paid"]);
    engine.setEmployerOnline(s.id, false);
    await advance(engine, 10_000);
    expect(ledger.paidForShift(s.id)).toBe(before); // nothing paid while off, nothing taken back
    expect(net.balances.worker).toBe(before);
    engine.setEmployerOnline(s.id, true);
    await advance(engine, 3_000);
    const h2 = hourRows(ledger, s.id).find((r) => r.hour === 2)!;
    expect(h2.status).toBe("paid");
    expect(h2.recovered).toBe(1);
    // flip it off and on again: still only one payment for hour 2
    engine.setEmployerOnline(s.id, false);
    engine.setEmployerOnline(s.id, true);
    await advance(engine, 10_000);
    expect(hourRows(ledger, s.id).filter((r) => r.hour === 2)).toHaveLength(1);
    expect(ledger.payoutsForShift(s.id).filter((r) => r.hour === 2).reduce((a, r) => a + r.amount, 0)).toBe(HOUR_PAY);
    expect(net.balances.worker).toBe(3 * HOUR_PAY);
  });

  it("crash after Fiber settled but before the ledger recorded it: restart records it, never pays again", async () => {
    const net = new FakeNetwork();
    const first = await boot(net, { modes: { judges: { hourMs: 10_000, tickMs: 0, hours: 3 }, try: { hourMs: 30_000, tickMs: 0, hours: 2 } } });
    const s = first.engine.startShift("judges", "c1");
    let crashed = false;
    net.afterSettle = () => {
      if (!crashed) {
        crashed = true;
        throw new Error("process killed"); // not an RPC error: looks like the process died mid call
      }
    };
    await advance(first.engine, 10_500);
    const h1 = first.ledger.getPayout(`${s.id}:h1`)!;
    expect(h1.status).toBe("sent"); // the ledger never heard back
    expect(net.settled).toHaveLength(1); // but Fiber did settle it
    first.engine.stop();
    first.ledger.close();

    // new process, same ledger file
    net.afterSettle = null;
    const second = await boot(net, { modes: { judges: { hourMs: 10_000, tickMs: 0, hours: 3 }, try: { hourMs: 30_000, tickMs: 0, hours: 2 } } });
    expect(second.ledger.getPayout(`${s.id}:h1`)!.status).toBe("paid");
    await advance(second.engine, 25_000);
    expect(net.settled).toHaveLength(3);
    expect(net.balances.worker).toBe(3 * HOUR_PAY);
    expect(hourRows(second.ledger, s.id).map((r) => r.status)).toEqual(["paid", "paid", "paid"]);
  });

  it("crash after the invoice was saved but before it was sent: restart pays that same invoice once", async () => {
    const net = new FakeNetwork();
    const modes = { judges: { hourMs: 10_000, tickMs: 0, hours: 2 }, try: { hourMs: 30_000, tickMs: 0, hours: 2 } };
    const first = await boot(net, { modes });
    const s = first.engine.startShift("judges", "c1");
    net.beforeSend = () => {
      throw new Error("process killed");
    };
    await advance(first.engine, 10_500);
    const saved = first.ledger.getPayout(`${s.id}:h1`)!;
    expect(saved.invoice).toBeTruthy();
    expect(net.settled).toHaveLength(0);
    first.engine.stop();
    first.ledger.close();

    net.beforeSend = null;
    const second = await boot(net, { modes });
    const after = second.ledger.getPayout(`${s.id}:h1`)!;
    expect(after.status).toBe("paid");
    expect(after.invoice).toBe(saved.invoice); // same invoice, not a new one
    expect(net.settled.filter((p) => p.hash === saved.payment_hash)).toHaveLength(1);
    await advance(second.engine, 15_000);
    expect(net.settled).toHaveLength(2);
    expect(net.balances.worker).toBe(2 * HOUR_PAY);
  });

  it("runs recovery many times without ever paying twice", async () => {
    const net = new FakeNetwork();
    const first = await boot(net);
    const s = first.engine.startShift("judges", "c1");
    await advance(first.engine, 15_000);
    first.engine.stop();
    first.ledger.close();
    for (let i = 0; i < 5; i++) {
      const again = await boot(net);
      await again.engine.recover();
      again.engine.stop();
      again.ledger.close();
    }
    const last = await boot(net);
    await advance(last.engine, 20_000);
    const keys = last.ledger.payoutsForShift(s.id).map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(net.balances.worker).toBe(3 * HOUR_PAY);
    expect(net.settled.length).toBe(keys.length);
  });

  it("stops safely when the payroll float is too low, keeping what was paid", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const s = engine.startShift("judges", "c1");
    net.balances.employer = HOUR_PAY * 1.5; // the float drops mid shift
    await engine.freshChannel();
    await advance(engine, 31_000);
    const shift = ledger.getShift(s.id)!;
    expect(shift.status).toBe("float_low");
    expect(shift.closed).toBe(1);
    const paid = ledger.paidForShift(s.id);
    expect(paid).toBeGreaterThanOrEqual(HOUR_PAY); // hour 1 stays paid
    expect(paid).toBeLessThanOrEqual(HOUR_PAY * 1.5);
    expect(net.balances.worker).toBe(paid); // ledger and node agree, nothing faked
    expect(hourRows(ledger, s.id).find((r) => r.hour === 1)?.status).toBe("paid");
    expect(ledger.eventsForShift(s.id).some((e) => e.type === "float_low")).toBe(true);
  });

  it("refuses to start a shift it cannot fully pay, without moving money", async () => {
    const net = new FakeNetwork();
    net.balances.employer = HOUR_PAY; // judges needs 3 hours
    const { engine } = await boot(net);
    expect(() => engine.startShift("judges", "c1")).toThrow(/payroll float/);
    expect(net.settled).toHaveLength(0);
  });

  it("rate limits shift starts per visitor and caps running shifts", async () => {
    const net = new FakeNetwork();
    const { engine } = await boot(net, { startCooldownMs: 15_000, maxRunningShifts: 2 });
    engine.startShift("judges", "a");
    expect(() => engine.startShift("judges", "a")).toThrow(/Try again in/);
    engine.startShift("judges", "b");
    expect(() => engine.startShift("judges", "c")).toThrow(/Other visitors/);
  });

  it("keeps test runs out of the live proof numbers", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    engine.startShift("judges", "c1");
    await advance(engine, 11_000);
    expect(ledger.proofTotals("test").paychecks).toBe(1);
    expect(ledger.proofTotals("live").paychecks).toBe(0);
    expect(ledger.proof("live", 100)).toHaveLength(0);
  });
});

describe("round 1 safety fixes", () => {
  it("rejects stranger mutations without the shift's control token (403) and never leaks the token", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const cfg = testConfig(dbPath);
    const server = createServer(engine, cfg);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const created = await fetch(`${base}/api/shifts`, { method: "POST", body: "{}" });
      expect(created.status).toBe(201);
      const shift = (await created.json()) as { id: string; controlToken: string };
      expect(shift.controlToken).toMatch(/^[0-9a-f]{64}$/);
      // only the hash is stored
      const row = ledger.getShift(shift.id)!;
      expect(row.token_hash).not.toBe(shift.controlToken);
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);

      for (const headers of [{}, { "x-shift-token": "0".repeat(64) }, { "x-shift-token": "wrong" }]) {
        const r = await fetch(`${base}/api/shifts/${shift.id}/stop`, { method: "POST", headers });
        expect(r.status).toBe(403);
      }
      expect(ledger.getShift(shift.id)!.status).toBe("running");

      // nothing public shows the token or its hash
      for (const url of [`/api/shifts/${shift.id}`, "/api/proof", "/api/paychecks", "/api/status"]) {
        const text = await (await fetch(base + url)).text();
        expect(text).not.toContain(shift.controlToken);
        expect(text).not.toContain(row.token_hash!);
        expect(text).not.toContain("controlToken");
      }

      const bodyToken = await fetch(`${base}/api/shifts/${shift.id}/pause`, {
        method: "POST",
        body: JSON.stringify({ controlToken: shift.controlToken }),
      });
      expect(bodyToken.status).toBe(200);
      const headerToken = await fetch(`${base}/api/shifts/${shift.id}/stop`, {
        method: "POST",
        headers: { "x-shift-token": shift.controlToken },
      });
      expect(headerToken.status).toBe(200);
      expect(ledger.getShift(shift.id)!.status).toBe("stopped");
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("stops a shift paused for more than 60 seconds, pays it pro rata and frees the slot", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net, { maxRunningShifts: 1 });
    const s = engine.startShift("judges", "a");
    await advance(engine, 4_000);
    engine.pause(s.id);
    // a fresh pause still holds the only slot
    expect(() => engine.startShift("judges", "b")).toThrow(/Other visitors/);
    await advance(engine, 61_000, 500);
    const after = ledger.getShift(s.id)!;
    expect(after.status).toBe("stopped");
    expect(ledger.eventsForShift(s.id).some((e) => e.type === "stop" && /Paused for more than 60 seconds/.test(e.detail ?? ""))).toBe(true);
    // paid for the 4 seconds worked (a 10 s demo hour), not the whole hour
    const paid = ledger.paidForShift(s.id);
    expect(paid).toBeGreaterThan(HOUR_PAY * 0.3);
    expect(paid).toBeLessThan(HOUR_PAY * 0.5);
    expect(net.balances.worker).toBeGreaterThanOrEqual(paid);
    // the slot is free again
    expect(() => engine.startShift("judges", "b")).not.toThrow();
  });

  it("excludes shifts paused longer than 60 s from the running count", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const s = engine.startShift("judges", "a");
    engine.pause(s.id);
    expect(ledger.countRunning("test", t - 60_000)).toBe(1);
    t += 61_000;
    expect(ledger.countRunning("test", t - 60_000)).toBe(0);
  });

  it("rejects employer-off on an ended shift with 409, and an ended shift never waits on an off server", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const a = engine.startShift("judges", "a");
    engine.stopShift(a.id);
    expect(() => engine.setEmployerOnline(a.id, false)).toThrowError(expect.objectContaining({ status: 409 }));

    // a shift that finishes while the employer server is off is still closed and refilled
    const b = engine.startShift("judges", "b");
    engine.setEmployerOnline(b.id, false);
    await advance(engine, 31_000);
    expect(ledger.getShift(b.id)!.status).toBe("completed");
    expect(ledger.getShift(b.id)!.closed).toBe(0); // still waiting for the grace period
    await advance(engine, 16_000);
    const done = ledger.getShift(b.id)!;
    expect(done.employer_online).toBe(1);
    expect(done.closed).toBe(1);
    expect(hourRows(ledger, b.id).map((r) => r.status)).toEqual(["paid", "paid", "paid"]);
  });

  it("cannot overcommit the float when starts arrive at the same moment", async () => {
    const net = new FakeNetwork();
    net.balances.employer = 1000e8; // one shift is 3 x 180 = 540 CKB, two would be 1080
    const { engine, ledger } = await boot(net, { maxRunningShifts: 5 });
    const results = await Promise.allSettled([
      engine.startShiftGuarded("judges", "a"),
      engine.startShiftGuarded("judges", "b"),
      engine.startShiftGuarded("judges", "c"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected")) {
      expect((r as PromiseRejectedResult).reason).toMatchObject({ status: 503 });
    }
    expect(ledger.countRunning("test")).toBe(1);
    // and the one that started can be paid in full
    await advance(engine, 31_000);
    expect(hourRows(ledger, results.find((r) => r.status === "fulfilled")!.status === "fulfilled" ? (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ id: string }>).value.id : "").map((r) => r.status)).toEqual(["paid", "paid", "paid"]);
  });
});

describe("pay your own invoice", () => {
  async function outsideInvoice(net: FakeNetwork, ckb: number) {
    const inv = await fakeNode(net, "worker").newInvoice(ckb * 1e8, "outside");
    return inv.invoice_address;
  }

  it("pays a real invoice once, logs it as an external payout and applies the caps", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const invoice = await outsideInvoice(net, 2);
    const row = await engine.payExternal(invoice, "visitor");
    expect(row.kind).toBe("external");
    expect(row.status).toBe("paid");
    expect(row.amount).toBe(2e8);
    expect(net.settled).toHaveLength(1);
    expect(ledger.proof("test", 10, 0, "external")).toHaveLength(1);
    // the same invoice again does not pay twice
    await engine.payExternal(invoice, "visitor");
    expect(net.settled).toHaveLength(1);

    await expect(engine.payExternal(await outsideInvoice(net, 6), "v2")).rejects.toMatchObject({ status: 400 });
    await expect(engine.payExternal("not an invoice", "v2")).rejects.toMatchObject({ status: 400 });
    await expect(engine.payExternal("fibt" + "a".repeat(40), "v2")).rejects.toMatchObject({ status: 400 });
    expect(net.settled).toHaveLength(1);
  });

  it("limits each visitor to 3 an hour and the whole demo to 50 CKB a day", async () => {
    const net = new FakeNetwork();
    const { engine } = await boot(net);
    for (let i = 0; i < 3; i++) await engine.payExternal(await outsideInvoice(net, 1), "same");
    await expect(engine.payExternal(await outsideInvoice(net, 1), "same")).rejects.toMatchObject({ status: 429 });
    for (let i = 0; i < 9; i++) await engine.payExternal(await outsideInvoice(net, 5), `v${i}`);
    await expect(engine.payExternal(await outsideInvoice(net, 5), "late")).rejects.toMatchObject({ status: 429 });
  });

  it("returns an honest error when the invoice cannot be routed, with no fake success", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net);
    const { FiberRpcError } = await import("../../server/src/fiber.ts");
    net.beforeSend = () => {
      throw new FiberRpcError("Failed to build route, no path found", -32000);
    };
    await expect(engine.payExternal(await outsideInvoice(net, 1), "visitor")).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("no path found"),
    });
    expect(net.settled).toHaveLength(0);
    expect(ledger.proof("test", 10, 0, "external")).toHaveLength(0);
  });
});

describe("round 2 fixes", () => {
  const CKB = (n: number) => n * 1e8;

  for (const lag of [0, 3, 50]) {
    it(`never records the same worker balance before and after a positive payment (channel read lags ${lag} reads)`, async () => {
      const net = new FakeNetwork();
      net.lagReads = lag;
      const { engine, ledger } = await boot(net);
      const s = engine.startShift("judges", "a");
      await advance(engine, 4_000);
      engine.setEmployerOnline(s.id, false);
      await advance(engine, 8_000); // hour 1 closes while the employer server is off
      engine.setEmployerOnline(s.id, true); // and is paid after the restart
      await advance(engine, 3_000);
      const rows = ledger.payoutsForShift(s.id).filter((r) => r.status === "paid");
      const tick1 = rows.find((r) => r.kind === "tick" && r.tick === 1)!;
      const recovered = rows.find((r) => r.kind === "hour" && r.hour === 1)!;
      expect(recovered.recovered).toBe(1);
      for (const r of [tick1, recovered]) {
        expect(r.bal_before).not.toBeNull();
        expect(r.bal_after).not.toBeNull();
        expect(r.bal_after).not.toBe(r.bal_before);
        expect(r.bal_after! - r.bal_before!).toBeGreaterThan(0);
      }
      // with a lag the node shows within the retries, the stored delta is the real one
      if (lag < 5) {
        expect(tick1.bal_after! - tick1.bal_before!).toBe(tick1.amount);
        expect(recovered.bal_after! - recovered.bal_before!).toBe(recovered.amount);
      }
      // the paycheck view carries the same numbers, and they differ
      const hourOne = ledger.paychecks("test", 10).find((p) => p.hour === 1)!;
      expect(hourOne.bal_before).not.toBe(hourOne.bal_after);
    });
  }

  it("lets exactly one of three simultaneous starts from the same visitor through", async () => {
    const net = new FakeNetwork();
    const { engine } = await boot(net, { startCooldownMs: 15_000, maxRunningShifts: 5 });
    const results = await Promise.allSettled([
      engine.startShiftGuarded("judges", "same"),
      engine.startShiftGuarded("judges", "same"),
      engine.startShiftGuarded("judges", "same"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rejected).toHaveLength(2);
    for (const r of rejected) expect(r.reason).toMatchObject({ status: 429, message: expect.stringMatching(/Try again in/) });
  });

  it("gives the cooldown back when a start fails afterwards", async () => {
    const net = new FakeNetwork();
    net.balances.employer = CKB(100); // far too little float for a shift
    const { engine } = await boot(net, { startCooldownMs: 15_000 });
    await expect(engine.startShiftGuarded("judges", "same")).rejects.toMatchObject({ status: 503 });
    net.balances.employer = CKB(3000);
    await engine.refreshNodes();
    await expect(engine.startShiftGuarded("judges", "same")).resolves.toBeDefined();
  });

  it("neutralizes spreadsheet formulas in CSV cells and still quotes normally", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("Maya")).toBe("Maya");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell(12.5)).toBe("12.5");
    expect(csvCell(null)).toBe("");
    expect(csvCell("0xabc")).toBe("0xabc");
  });

  it("counts failed outside invoice attempts toward the hourly limit", async () => {
    const net = new FakeNetwork();
    const { engine } = await boot(net);
    const { FiberRpcError } = await import("../../server/src/fiber.ts");
    net.beforeSend = () => {
      throw new FiberRpcError("no path found", -32000);
    };
    const make = async () => (await fakeNode(net, "worker").newInvoice(CKB(1), "x")).invoice_address;
    for (let i = 0; i < 3; i++) await expect(engine.payExternal(await make(), "same")).rejects.toMatchObject({ status: 422 });
    net.beforeSend = null;
    await expect(engine.payExternal(await make(), "same")).rejects.toMatchObject({ status: 429 });
    // another visitor is not affected
    await expect(engine.payExternal(await make(), "other")).resolves.toMatchObject({ status: "paid" });
  });

  it("serializes outside payouts with each other and with shift starts", async () => {
    const net = new FakeNetwork();
    const { engine, ledger } = await boot(net, { maxRunningShifts: 5 });
    // twelve visitors paying 5 CKB at once against a 50 CKB daily limit: exactly ten get through
    const invoices = await Promise.all(
      Array.from({ length: 12 }, async () => (await fakeNode(net, "worker").newInvoice(CKB(5), "x")).invoice_address),
    );
    const outs = await Promise.allSettled(invoices.map((inv, i) => engine.payExternal(inv, `v${i}`)));
    expect(outs.filter((r) => r.status === "fulfilled")).toHaveLength(10);
    for (const r of outs.filter((x) => x.status === "rejected")) {
      expect((r as PromiseRejectedResult).reason).toMatchObject({ status: 429 });
    }
    expect(ledger.proof("test", 100, 0, "external")).toHaveLength(10);

    // a shift start and an outside payout cannot both spend the same last bit of float
    const net2 = new FakeNetwork();
    net2.balances.employer = CKB(543); // a shift needs 540, an outside invoice 5
    const second = await boot(net2, { maxRunningShifts: 5 }).catch(() => null);
    expect(second).not.toBeNull();
    const inv = (await fakeNode(net2, "worker").newInvoice(CKB(5), "x")).invoice_address;
    const both = await Promise.allSettled([
      second!.engine.startShiftGuarded("judges", "a"),
      second!.engine.payExternal(inv, "b"),
    ]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});
