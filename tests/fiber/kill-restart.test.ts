// Kills the real Styca server process mid-shift (SIGKILL, no cleanup), twice,
// restarts it on the same ledger, and checks that every hour was paid exactly
// once: one ledger row per hour, unique payment hashes, every worker invoice
// Paid, and the worker node's balance went up by exactly the ledger total.
import { afterAll, expect, it } from "vitest";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { giveBack, invoiceStatus, sleep, workerBalance } from "./helpers.ts";
import { Ledger } from "../../server/src/db.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "styca-kill-"));
const PORT = 8099;
const base = `http://127.0.0.1:${PORT}`;
let child: ChildProcess | null = null;
let paid = 0;

function boot(): ChildProcess {
  const c = spawn(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/src/main.ts"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      STYCA_DATA_DIR: dir,
      STYCA_NAMESPACE: "test",
      STYCA_JUDGES_HOUR_MS: "3000",
      STYCA_JUDGES_TICK_MS: "500",
      STYCA_JUDGES_HOURS: "4",
      STYCA_REFILL_AFTER_SHIFT: "false",
    },
    stdio: "ignore",
  });
  return c;
}

async function up() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(base + "/healthz");
      if (r.ok) return;
    } catch {
      // not yet
    }
    await sleep(100);
  }
  throw new Error("server did not come up");
}

afterAll(async () => {
  child?.kill("SIGKILL");
  await giveBack(paid);
  fs.rmSync(dir, { recursive: true, force: true });
});

it("pays each hour exactly once across five hard kills", async () => {
  await sleep(800);
  const before = await workerBalance();
  child = boot();
  await up();
  const res = await fetch(base + "/api/shifts", { method: "POST", headers: { "content-type": "application/json" }, body: '{"mode":"judges"}' });
  expect(res.status).toBe(201);
  const shift = (await res.json()) as { id: string };

  // five hard kills at different points; with live pay every 500 ms, some land mid-payment
  for (const wait of [1_030, 1_770, 2_240, 1_510, 2_090]) {
    await sleep(wait);
    child.kill("SIGKILL");
    await sleep(400);
    child = boot();
    await up();
  }

  let s: { closed: boolean; status: string } = { closed: false, status: "" };
  for (let i = 0; i < 300 && !s.closed; i++) {
    await sleep(200);
    s = (await (await fetch(`${base}/api/shifts/${shift.id}`)).json()) as typeof s;
  }
  expect(s.status).toBe("completed");
  child.kill("SIGTERM");
  await sleep(500);

  const ledger = new Ledger(path.join(dir, "styca.db"));
  const rows = ledger.payoutsForShift(shift.id);
  const hours = rows.filter((r) => r.kind === "hour");
  expect(hours.map((h) => h.hour)).toEqual([1, 2, 3, 4]);
  expect(rows.every((r) => r.status === "paid")).toBe(true);
  expect(new Set(rows.map((r) => r.payment_hash)).size).toBe(rows.length);
  for (const r of rows) expect(await invoiceStatus(r.payment_hash!)).toBe("Paid");
  for (const h of [1, 2, 3, 4]) {
    expect(rows.filter((r) => r.hour === h).reduce((a, r) => a + r.amount, 0)).toBe(rows[0] ? 180e8 : 0);
  }
  paid = ledger.paidForShift(shift.id);
  expect(paid).toBe(4 * 180e8);
  expect((await workerBalance()) - before).toBe(paid);
  const restarts = ledger.eventsForShift(shift.id).filter((e) => e.type === "restart").length;
  expect(restarts).toBe(5);
  console.log(`kill test: ${rows.length} real payments, ${rows.filter((r) => r.recovered).length} settled during recovery, hours paid once each`);
  ledger.close();
});
