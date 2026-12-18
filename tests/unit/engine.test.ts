import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine } from "../../server/src/engine.ts";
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
