// The ledger. One SQLite file on the volume. Every payout row is keyed by
// shift id + hour (+ tick), and the row is written before any money moves.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export type ShiftStatus = "running" | "paused" | "stopped" | "completed" | "float_low" | "error";
export type PayoutKind = "hour" | "tick" | "refill" | "external";
export type PayoutStatus = "new" | "invoiced" | "sent" | "paid" | "failed";

export interface ShiftRow {
  id: string;
  namespace: string;
  mode: string;
  employer: string;
  worker: string;
  hour_ms: number;
  tick_ms: number;
  hours: number;
  hour_pay: number;
  rate_cents: number;
  cents_per_ckb: number;
  status: ShiftStatus;
  started_at: number;
  paused_at: number | null;
  paused_total: number;
  ended_at: number | null;
  worked_at_end: number | null;
  employer_online: number;
  employer_off_at: number | null;
  employer_on_at: number | null;
  closed: number;
  note: string | null;
  channel_id: string | null;
  client: string | null;
  /** SHA-256 of the per-shift control token. The token itself is never stored. */
  token_hash: string | null;
}

export interface PayoutRow {
  key: string;
  shift_id: string;
  namespace: string;
  kind: PayoutKind;
  hour: number;
  tick: number;
  partial_ms: number;
  amount: number;
  status: PayoutStatus;
  attempts: number;
  invoice: string | null;
  payment_hash: string | null;
  fee: number | null;
  due_at: number;
  created_at: number;
  sent_at: number | null;
  paid_at: number | null;
  settle_ms: number | null;
  fiber_ms: number | null;
  worker_status: string | null;
  channel_id: string | null;
  error: string | null;
  recovered: number;
  /** Worker side channel balance (shannons) just before the payment and just after it settled. */
  bal_before: number | null;
  bal_after: number | null;
  worker_name?: string | null;
}

export interface EventRow {
  id: number;
  shift_id: string;
  at: number;
  type: string;
  detail: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  mode TEXT NOT NULL,
  employer TEXT NOT NULL,
  worker TEXT NOT NULL,
  hour_ms INTEGER NOT NULL,
  tick_ms INTEGER NOT NULL,
  hours INTEGER NOT NULL,
  hour_pay INTEGER NOT NULL,
  rate_cents INTEGER NOT NULL,
  cents_per_ckb INTEGER NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  paused_at INTEGER,
  paused_total INTEGER NOT NULL DEFAULT 0,
  ended_at INTEGER,
  worked_at_end INTEGER,
  employer_online INTEGER NOT NULL DEFAULT 1,
  employer_off_at INTEGER,
  employer_on_at INTEGER,
  closed INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  channel_id TEXT,
  client TEXT,
  token_hash TEXT
);
CREATE INDEX IF NOT EXISTS shifts_open ON shifts(closed, status);
CREATE TABLE IF NOT EXISTS payouts (
  key TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL,
  namespace TEXT NOT NULL,
  kind TEXT NOT NULL,
  hour INTEGER NOT NULL,
  tick INTEGER NOT NULL DEFAULT 0,
  partial_ms INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  invoice TEXT,
  payment_hash TEXT,
  fee INTEGER,
  due_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  paid_at INTEGER,
  settle_ms INTEGER,
  fiber_ms INTEGER,
  worker_status TEXT,
  channel_id TEXT,
  error TEXT,
  recovered INTEGER NOT NULL DEFAULT 0,
  bal_before INTEGER,
  bal_after INTEGER,
  client TEXT
);
CREATE INDEX IF NOT EXISTS payouts_shift ON payouts(shift_id);
CREATE INDEX IF NOT EXISTS payouts_ns_paid ON payouts(namespace, status, paid_at);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS events_shift ON events(shift_id);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`;

type Params = Record<string, string | number | null>;

export class Ledger {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 3000;");
    this.db.exec(SCHEMA);
    const cols = (this.db.prepare("PRAGMA table_info(shifts)").all() as { name: string }[]).map((c) => c.name);
    const pcols = (this.db.prepare("PRAGMA table_info(payouts)").all() as { name: string }[]).map((c) => c.name);
    for (const c of ["bal_before", "bal_after"]) if (!pcols.includes(c)) this.db.exec(`ALTER TABLE payouts ADD COLUMN ${c} INTEGER`);
    if (!pcols.includes("client")) this.db.exec("ALTER TABLE payouts ADD COLUMN client TEXT");
    if (!cols.includes("token_hash")) this.db.exec("ALTER TABLE shifts ADD COLUMN token_hash TEXT");
    if (!cols.includes("employer_on_at")) this.db.exec("ALTER TABLE shifts ADD COLUMN employer_on_at INTEGER");
  }

  close() {
    this.db.close();
  }

  // shifts

  insertShift(s: ShiftRow) {
    this.db
      .prepare(
        `INSERT INTO shifts (id, namespace, mode, employer, worker, hour_ms, tick_ms, hours, hour_pay, rate_cents,
          cents_per_ckb, status, started_at, paused_at, paused_total, ended_at, worked_at_end, employer_online,
          employer_off_at, employer_on_at, closed, note, channel_id, client, token_hash)
         VALUES ($id, $namespace, $mode, $employer, $worker, $hour_ms, $tick_ms, $hours, $hour_pay, $rate_cents,
          $cents_per_ckb, $status, $started_at, $paused_at, $paused_total, $ended_at, $worked_at_end, $employer_online,
          $employer_off_at, $employer_on_at, $closed, $note, $channel_id, $client, $token_hash)`,
      )
      .run(s as unknown as Params);
  }

  getShift(id: string): ShiftRow | undefined {
    return this.db.prepare("SELECT * FROM shifts WHERE id = ?").get(id) as ShiftRow | undefined;
  }

  updateShift(id: string, patch: Partial<ShiftRow>) {
    const keys = Object.keys(patch);
    if (keys.length === 0) return;
    const sets = keys.map((k) => `${k} = $${k}`).join(", ");
    this.db.prepare(`UPDATE shifts SET ${sets} WHERE id = $id`).run({ ...(patch as Params), id });
  }

  openShifts(): ShiftRow[] {
    return this.db.prepare("SELECT * FROM shifts WHERE closed = 0 ORDER BY started_at").all() as unknown as ShiftRow[];
  }

  /** Shifts holding a slot: running, or paused since `pausedAfter` or later (older pauses are about to be stopped). */
  countRunning(namespace: string, pausedAfter = 0): number {
    const r = this.db
      .prepare(
        "SELECT COUNT(*) AS n FROM shifts WHERE namespace = ? AND (status = 'running' OR (status = 'paused' AND paused_at > ?))",
      )
      .get(namespace, pausedAfter) as { n: number };
    return r.n;
  }

  countShiftsSince(namespace: string, since: number): number {
    const r = this.db
      .prepare("SELECT COUNT(*) AS n FROM shifts WHERE namespace = ? AND started_at >= ?")
      .get(namespace, since) as { n: number };
    return r.n;
  }

  // payouts

  /** Inserts a payout row only if its key is new. Returns true if this call created it. */
  claimPayout(p: Omit<PayoutRow, "status" | "attempts" | "invoice" | "payment_hash" | "fee" | "sent_at" | "paid_at" | "settle_ms" | "fiber_ms" | "worker_status" | "error" | "bal_before" | "bal_after" | "worker_name"> & { bal_before?: number | null }): boolean {
    const r = this.db
      .prepare(
        `INSERT OR IGNORE INTO payouts (key, shift_id, namespace, kind, hour, tick, partial_ms, amount, status, due_at,
          created_at, channel_id, recovered, bal_before)
         VALUES ($key, $shift_id, $namespace, $kind, $hour, $tick, $partial_ms, $amount, 'new', $due_at, $created_at,
          $channel_id, $recovered, $bal_before)`,
      )
      .run({ bal_before: null, ...p } as unknown as Params);
    return Number(r.changes) === 1;
  }

  getPayout(key: string): PayoutRow | undefined {
    return this.db.prepare("SELECT * FROM payouts WHERE key = ?").get(key) as PayoutRow | undefined;
  }

  updatePayout(key: string, patch: Partial<PayoutRow>) {
    const keys = Object.keys(patch);
    if (keys.length === 0) return;
    const sets = keys.map((k) => `${k} = $${k}`).join(", ");
    this.db.prepare(`UPDATE payouts SET ${sets} WHERE key = $key`).run({ ...(patch as Params), key });
  }

  payoutsForShift(shiftId: string): PayoutRow[] {
    return this.db
      .prepare("SELECT * FROM payouts WHERE shift_id = ? ORDER BY hour, kind = 'hour', tick")
      .all(shiftId) as unknown as PayoutRow[];
  }

  unfinishedPayouts(): PayoutRow[] {
    return this.db
      .prepare("SELECT * FROM payouts WHERE status IN ('new','invoiced','sent') ORDER BY created_at")
      .all() as unknown as PayoutRow[];
  }

  paidTicksForHour(shiftId: string, hour: number): number {
    const r = this.db
      .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE shift_id = ? AND hour = ? AND kind = 'tick' AND status = 'paid'")
      .get(shiftId, hour) as { s: number };
    return r.s;
  }

  paidForShift(shiftId: string): number {
    const r = this.db
      .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE shift_id = ? AND kind IN ('hour','tick') AND status = 'paid'")
      .get(shiftId) as { s: number };
    return r.s;
  }

  proof(namespace: string, limit: number, offset = 0, kind: string | null = null): PayoutRow[] {
    return this.db
      .prepare(
        `SELECT p.*, s.worker AS worker_name FROM payouts p LEFT JOIN shifts s ON s.id = p.shift_id
         WHERE p.namespace = ? AND p.status = 'paid' AND (? IS NULL OR p.kind = ?)
         ORDER BY p.paid_at DESC LIMIT ? OFFSET ?`,
      )
      .all(namespace, kind, kind, limit, offset) as unknown as PayoutRow[];
  }

  setPayoutClient(key: string, client: string) {
    this.db.prepare("UPDATE payouts SET client = ? WHERE key = ?").run(client, key);
  }

  /** External payouts attempted by one client since a time. Failed attempts count too, so retries cannot dodge the limit. */
  countExternalSince(client: string, since: number): number {
    const r = this.db
      .prepare("SELECT COUNT(*) AS n FROM payouts WHERE kind = 'external' AND client = ? AND created_at >= ?")
      .get(client, since) as { n: number };
    return r.n;
  }

  /** Shannons of outside payouts that are claimed but not settled yet. */
  pendingExternalShannons(): number {
    const r = this.db
      .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE kind = 'external' AND status IN ('new','invoiced','sent')")
      .get() as { s: number };
    return r.s;
  }

  /** CKB (shannons) sent to outside invoices since a time, counting anything that may still settle. */
  externalShannonsSince(since: number): number {
    const r = this.db
      .prepare("SELECT COALESCE(SUM(amount),0) AS s FROM payouts WHERE kind = 'external' AND created_at >= ? AND status != 'failed'")
      .get(since) as { s: number };
    return r.s;
  }

  /** One row per paid hour: the closing payment plus the live pay in that hour. */
  paychecks(namespace: string, limit: number) {
    return this.db
      .prepare(
        `SELECT h.shift_id, h.hour, h.partial_ms, h.payment_hash, h.paid_at, h.due_at, h.settle_ms, h.recovered,
           h.channel_id, h.worker_status,
           (SELECT COALESCE(SUM(t.amount),0) FROM payouts t WHERE t.shift_id = h.shift_id AND t.hour = h.hour
              AND t.kind IN ('hour','tick') AND t.status = 'paid') AS total,
           (SELECT COALESCE(SUM(t.fee),0) FROM payouts t WHERE t.shift_id = h.shift_id AND t.hour = h.hour
              AND t.kind IN ('hour','tick') AND t.status = 'paid') AS fees,
           (SELECT COUNT(*) FROM payouts t WHERE t.shift_id = h.shift_id AND t.hour = h.hour
              AND t.kind IN ('hour','tick') AND t.status = 'paid') AS payments,
           (SELECT t.bal_before FROM payouts t WHERE t.shift_id = h.shift_id AND t.hour = h.hour
              AND t.kind IN ('hour','tick') AND t.status = 'paid' ORDER BY t.created_at LIMIT 1) AS bal_before,
           h.bal_after AS bal_after
         FROM payouts h WHERE h.namespace = ? AND h.kind = 'hour' AND h.status = 'paid'
         ORDER BY h.paid_at DESC LIMIT ?`,
      )
      .all(namespace, limit) as {
      shift_id: string;
      hour: number;
      partial_ms: number;
      payment_hash: string;
      paid_at: number;
      due_at: number;
      settle_ms: number | null;
      recovered: number;
      channel_id: string | null;
      worker_status: string | null;
      total: number;
      fees: number;
      payments: number;
      bal_before: number | null;
      bal_after: number | null;
    }[];
  }

  proofTotals(namespace: string) {
    const rows = this.db
      .prepare(
        `SELECT kind, COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount, COALESCE(SUM(fee),0) AS fee
         FROM payouts WHERE namespace = ? AND status = 'paid' GROUP BY kind`,
      )
      .all(namespace) as { kind: PayoutKind; n: number; amount: number; fee: number }[];
    const by = (k: PayoutKind) => rows.find((r) => r.kind === k) ?? { n: 0, amount: 0, fee: 0 };
    const settle = this.db
      .prepare(
        `SELECT paid_at - due_at AS d FROM payouts WHERE namespace = ? AND kind = 'hour' AND status = 'paid'
         AND recovered = 0 AND partial_ms = 0 ORDER BY d`,
      )
      .all(namespace) as { d: number }[];
    const sendSettle = this.db
      .prepare(
        `SELECT settle_ms AS d FROM payouts WHERE namespace = ? AND kind IN ('hour','tick') AND status = 'paid'
         AND settle_ms IS NOT NULL ORDER BY d`,
      )
      .all(namespace) as { d: number }[];
    const shifts = this.db.prepare("SELECT COUNT(*) AS n FROM shifts WHERE namespace = ?").get(namespace) as { n: number };
    const median = (a: { d: number }[]) => (a.length ? a[Math.floor(a.length / 2)].d : null);
    return {
      shifts: shifts.n,
      paychecks: by("hour").n,
      ticks: by("tick").n,
      refills: by("refill").n,
      externalPayouts: by("external").n,
      externalShannons: by("external").amount,
      paidShannons: by("hour").amount + by("tick").amount,
      feeShannons: by("hour").fee + by("tick").fee,
      medianHourEndToPaidMs: median(settle),
      medianSendToSettleMs: median(sendSettle),
    };
  }

  // events

  addEvent(shiftId: string, type: string, detail: string | null = null, at = Date.now()) {
    this.db.prepare("INSERT INTO events (shift_id, at, type, detail) VALUES (?, ?, ?, ?)").run(shiftId, at, type, detail);
  }

  eventsForShift(shiftId: string): EventRow[] {
    return this.db.prepare("SELECT * FROM events WHERE shift_id = ? ORDER BY id").all(shiftId) as unknown as EventRow[];
  }

  // kv

  getKv(k: string): string | undefined {
    const r = this.db.prepare("SELECT v FROM kv WHERE k = ?").get(k) as { v: string } | undefined;
    return r?.v;
  }

  setKv(k: string, v: string) {
    this.db.prepare("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, v);
  }
}
