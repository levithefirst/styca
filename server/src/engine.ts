// The payout engine. Counts each shift's worked time on the server clock and
// pays every finished hour (and the live pay inside the hour) over Fiber.
//
// Exactly once, in two layers:
// 1. A ledger row keyed by shift + hour (+ tick) is inserted before any money
//    moves. A key can only be inserted once.
// 2. The worker invoice is saved on that row before it is paid. After a crash
//    the engine asks the employer node about that payment hash and, if it was
//    never sent, pays the same invoice. Fiber never settles one invoice twice.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Config, Mode } from "./config.ts";
import type { Ledger, PayoutRow, ShiftRow } from "./db.ts";
import { FiberRpcError, peerIdFromPubkey } from "./fiber.ts";
import type { Channel, NewInvoiceResult, Payment, InvoiceInfo, NodeInfo, ParsedInvoice } from "./fiber.ts";
import { fromHex, hourPayShannons } from "./money.ts";

/** The subset of the Fiber client the engine uses (lets tests count calls). */
export interface FiberLike {
  nodeInfo(): Promise<NodeInfo>;
  listChannels(pubkey?: string): Promise<Channel[]>;
  listPeers(): Promise<{ pubkey: string; address: string }[]>;
  connectPeer(address: string): Promise<null>;
  newInvoice(amountShannons: number, description: string): Promise<NewInvoiceResult>;
  sendPayment(invoice: string): Promise<Payment>;
  getPayment(paymentHash: string): Promise<Payment>;
  getInvoice(paymentHash: string): Promise<InvoiceInfo>;
  parseInvoice(invoice: string): Promise<ParsedInvoice>;
}

export interface ChannelState {
  ok: boolean;
  channelId: string | null;
  fundingTx: string | null;
  state: string | null;
  employerBalance: number;
  workerBalance: number;
  employerInFlight: number;
  checkedAt: number;
  error: string | null;
}

export class StartError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const TERMINAL = new Set(["paid", "failed"]);
const ENDED = new Set(["stopped", "completed", "float_low", "error"]);

function newShiftId(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(8);
  let s = "";
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return "s_" + s;
}

export function workedMs(s: ShiftRow, now: number): number {
  if (s.worked_at_end !== null) return s.worked_at_end;
  const pausedNow = s.paused_at !== null ? now - s.paused_at : 0;
  return Math.max(0, now - s.started_at - s.paused_total - pausedNow);
}

export class Engine {
  readonly cfg: Config;
  readonly ledger: Ledger;
  readonly employer: FiberLike;
  readonly worker: FiberLike;
  readonly now: () => number;

  employerInfo: NodeInfo | null = null;
  workerInfo: NodeInfo | null = null;
  channel: ChannelState = {
    ok: false,
    channelId: null,
    fundingTx: null,
    state: null,
    employerBalance: 0,
    workerBalance: 0,
    employerInFlight: 0,
    checkedAt: 0,
    error: "not checked yet",
  };
  nodesUp = { employer: false, worker: false };

  private timer: NodeJS.Timeout | null = null;
  private busyShifts = new Set<string>();
  private retryAt = new Map<string, number>();
  private running = 0;
  private lastStartByClient = new Map<string, number>();
  private refreshing: Promise<void> | null = null;
  private recovered = false;
  private recovering = false;
  private refilling = false;
  private paying = new Set<string>();
  private startLock: Promise<void> = Promise.resolve();

  constructor(cfg: Config, ledger: Ledger, employer: FiberLike, worker: FiberLike, now: () => number = Date.now) {
    this.cfg = cfg;
    this.ledger = ledger;
    this.employer = employer;
    this.worker = worker;
    this.now = now;
  }

  // lifecycle

  /** Checks the nodes, then settles anything a previous run left open. */
  async init(): Promise<void> {
    await this.refreshNodes();
    if (this.nodesUp.employer && this.nodesUp.worker && !this.recovering && !this.recovered) {
      this.recovering = true;
      try {
        await this.recover();
      } finally {
        this.recovering = false;
      }
    }
  }

  get isRecovered() {
    return this.recovered;
  }

  start(intervalMs = 50) {
    if (this.timer) return;
    this.timer = setInterval(() => this.loop(), intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Waits for every payment this process started to finish. */
  async drain(timeoutMs = 20_000) {
    const until = Date.now() + timeoutMs;
    while (this.busyShifts.size > 0 && Date.now() < until) await sleep(20);
  }

  // nodes and channel

  async refreshNodes(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        try {
          this.employerInfo = await this.employer.nodeInfo();
          this.nodesUp.employer = true;
        } catch {
          this.nodesUp.employer = false;
        }
        try {
          this.workerInfo = await this.worker.nodeInfo();
          this.nodesUp.worker = true;
        } catch {
          this.nodesUp.worker = false;
        }
        if (!this.nodesUp.employer || !this.nodesUp.worker || !this.employerInfo || !this.workerInfo) {
          this.channel = { ...this.channel, ok: false, error: "a Fiber node is not answering", checkedAt: this.now() };
          return;
        }
        await this.ensurePeer();
        const channels = await this.employer.listChannels(this.workerInfo.pubkey);
        const ready = channels
          .filter((c) => c.state.state_name === "ChannelReady")
          .sort((a, b) => fromHex(b.local_balance) - fromHex(a.local_balance));
        const pinned = this.ledger.getKv("channel_id");
        const ch = ready.find((c) => c.channel_id === pinned) ?? ready[0];
        if (!ch) {
          this.channel = {
            ...this.channel,
            ok: false,
            channelId: null,
            state: channels[0]?.state.state_name ?? null,
            error: "no open channel between the employer and worker nodes",
            checkedAt: this.now(),
          };
          return;
        }
        this.channel = {
          ok: true,
          channelId: ch.channel_id,
          fundingTx: ch.channel_outpoint ? ch.channel_outpoint.slice(0, 66) : null,
          state: ch.state.state_name,
          employerBalance: fromHex(ch.local_balance),
          workerBalance: fromHex(ch.remote_balance),
          employerInFlight: fromHex(ch.offered_tlc_balance),
          checkedAt: this.now(),
          error: null,
        };
      } catch (e) {
        this.channel = { ...this.channel, ok: false, error: (e as Error).message, checkedAt: this.now() };
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** A channel read that starts after this call, not one already in flight. */
  async freshChannel() {
    if (this.refreshing) await this.refreshing;
    await this.refreshNodes();
  }

  private async ensurePeer() {
    if (!this.workerInfo) return;
    const peers = await this.employer.listPeers();
    if (peers.some((p) => p.pubkey === this.workerInfo!.pubkey)) return;
    const port = this.ledger.getKv("worker_p2p_port") ?? process.env.FIBER_WORKER_P2P_PORT ?? "8238";
    const addr = `/ip4/127.0.0.1/tcp/${port}/p2p/${peerIdFromPubkey(this.workerInfo.pubkey)}`;
    await this.employer.connectPeer(addr).catch(() => undefined);
    await sleep(500);
  }

  /** Employer money available for pay right now, after the safety margin. */
  availableFloat(): number {
    return this.channel.employerBalance - this.channel.employerInFlight - this.cfg.floatReserveShannons;
  }

  // shifts

  /**
   * Starts a shift from the HTTP layer. Starts run one at a time, and the channel
   * balance is read with a short timeout (or taken from a very recent read), so a
   * burst of starts gets a clean 201 or 429 and can never overcommit the float.
   */
  async startShiftGuarded(mode: Mode, client: string): Promise<StartedShift> {
    return this.withLock(async () => {
      // the cooldown is checked and stamped before any await, so a second start from the
      // same visitor in the same tick always sees the stamp
      const rollback = this.claimCooldown(client);
      try {
        if (!(this.channel.ok && this.now() - this.channel.checkedAt < 2000)) {
          await Promise.race([this.refreshNodes(), sleep(1500)]);
        }
        return this.startShift(mode, client, true);
      } catch (e) {
        rollback();
        throw e;
      }
    });
  }

  /** Runs `fn` after every earlier locked step has finished (shift starts and outside payouts). */
  private withLock<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.startLock.then(fn, fn);
    this.startLock = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }

  /**
   * Checks the per visitor cooldown and, in the same synchronous step, stamps it.
   * Returns a function that undoes the stamp if the start fails afterwards.
   */
  private claimCooldown(client: string): () => void {
    const now = this.now();
    const last = this.lastStartByClient.get(client);
    if (last !== undefined && now - last < this.cfg.startCooldownMs) {
      const wait = Math.ceil((this.cfg.startCooldownMs - (now - last)) / 1000);
      throw new StartError(429, `You just started a shift. Try again in ${wait} seconds.`);
    }
    this.lastStartByClient.set(client, now);
    if (this.lastStartByClient.size > 5000) this.lastStartByClient.clear();
    return () => {
      if (this.lastStartByClient.get(client) !== now) return;
      if (last === undefined) this.lastStartByClient.delete(client);
      else this.lastStartByClient.set(client, last);
    };
  }

  /** True if `token` is the control token this shift was started with. */
  checkToken(id: string, token: string): boolean {
    const s = this.ledger.getShift(id);
    if (!s || !s.token_hash || !token) return false;
    const given = Buffer.from(sha256(token), "hex");
    const stored = Buffer.from(s.token_hash, "hex");
    return given.length === stored.length && timingSafeEqual(given, stored);
  }

  /** Money still owed on shifts that are open, counted at the worst case. */
  reservedFloat(now = this.now()): number {
    let total = 0;
    for (const s of this.ledger.openShifts()) {
      if (s.status === "float_low" || s.status === "error") continue; // already stopped paying
      const stalePaused = s.status === "paused" && s.paused_at !== null && now - s.paused_at > this.cfg.pausedAutoStopMs;
      let owed: number;
      if (ENDED.has(s.status) || stalePaused) {
        const worked = Math.min(workedMs(s, now), s.hours * s.hour_ms);
        owed = Math.round((s.hour_pay * worked) / s.hour_ms);
      } else {
        owed = s.hours * s.hour_pay;
      }
      total += Math.max(0, owed - this.ledger.paidForShift(s.id));
    }
    // outside payouts that are claimed but not settled yet also hold float
    return total + this.ledger.pendingExternalShannons();
  }

  /** `cooldownClaimed`: the caller already checked and stamped the visitor's cooldown (and rolls it back on failure). */
  startShift(mode: Mode, client: string, cooldownClaimed = false): StartedShift {
    const rollback = cooldownClaimed ? () => undefined : this.claimCooldown(client);
    try {
      return this.createShift(mode, client);
    } catch (e) {
      rollback();
      throw e;
    }
  }

  private createShift(mode: Mode, client: string): StartedShift {
    const now = this.now();
    const m = this.cfg.modes[mode];
    if (!m) throw new StartError(400, "unknown mode");
    if (!this.channel.ok) {
      throw new StartError(503, "The payment channel is not ready right now, so no shift can start. Nothing was charged.");
    }
    if (this.ledger.countRunning(this.cfg.namespace, now - this.cfg.pausedAutoStopMs) >= this.cfg.maxRunningShifts) {
      throw new StartError(429, "Other visitors are running live shifts right now. Try again in about 30 seconds.");
    }
    if (this.ledger.countShiftsSince(this.cfg.namespace, now - 86_400_000) >= this.cfg.maxShiftsPerDay) {
      throw new StartError(429, "Today's demo shift limit is reached. Every past receipt is still on the proof page.");
    }
    const controlToken = randomBytes(32).toString("hex");
    const hourPay = hourPayShannons(this.cfg.hourlyRateCents, this.cfg.centsPerCkb);
    if (this.availableFloat() - this.reservedFloat(now) < hourPay * m.hours) {
      void this.refillAll();
      throw new StartError(
        503,
        "The employer's payroll float is too low for a full shift right now. The operator refills it from the worker side. Try again in a minute.",
      );
    }
    const shift: ShiftRow = {
      id: newShiftId(),
      namespace: this.cfg.namespace,
      mode,
      employer: "Maya's Cafe",
      worker: "Maya",
      hour_ms: m.hourMs,
      tick_ms: m.tickMs,
      hours: m.hours,
      hour_pay: hourPay,
      rate_cents: this.cfg.hourlyRateCents,
      cents_per_ckb: this.cfg.centsPerCkb,
      status: "running",
      started_at: now,
      paused_at: null,
      paused_total: 0,
      ended_at: null,
      worked_at_end: null,
      employer_online: 1,
      employer_off_at: null,
      employer_on_at: null,
      closed: 0,
      note: null,
      channel_id: this.channel.channelId,
      client,
      token_hash: sha256(controlToken),
    };
    this.ledger.insertShift(shift);
    this.ledger.addEvent(shift.id, "start", `Shift started at Maya's Cafe. Demo hour = ${m.hourMs / 1000} seconds.`, now);
    return { ...shift, controlToken };
  }

  pause(id: string) {
    const s = this.mustShift(id);
    if (s.status !== "running") return s;
    const now = this.now();
    this.ledger.updateShift(id, { status: "paused", paused_at: now });
    this.ledger.addEvent(id, "pause", "Shift paused. The clock stops, nothing is owed for paused time.", now);
    return this.mustShift(id);
  }

  resume(id: string) {
    const s = this.mustShift(id);
    if (s.status !== "paused" || s.paused_at === null) return s;
    const now = this.now();
    this.ledger.updateShift(id, { status: "running", paused_at: null, paused_total: s.paused_total + (now - s.paused_at) });
    this.ledger.addEvent(id, "resume", "Shift resumed.", now);
    return this.mustShift(id);
  }

  stopShift(id: string, reason: "employer" | "paused too long" = "employer") {
    const s = this.mustShift(id);
    if (ENDED.has(s.status)) return s;
    const now = this.now();
    const worked = Math.min(workedMs(s, now), s.hours * s.hour_ms);
    this.ledger.updateShift(id, { status: "stopped", ended_at: now, worked_at_end: worked, paused_at: null });
    this.ledger.addEvent(
      id,
      "stop",
      reason === "paused too long"
        ? `Paused for more than ${Math.round(this.cfg.pausedAutoStopMs / 1000)} seconds, so the shift was stopped. Every finished hour stays paid, and the time worked is paid now.`
        : s.employer_online
        ? "Shift stopped by the employer. Every finished hour stays paid, and the time worked in this hour is paid now."
        : "Shift stopped. The employer server is off, so the remaining pay is sent the moment it is back.",
      now,
    );
    return this.mustShift(id);
  }

  setEmployerOnline(id: string, online: boolean, auto = false) {
    const s = this.mustShift(id);
    const now = this.now();
    if (!online && ENDED.has(s.status)) {
      throw new StartError(409, "This shift has already ended, so the employer server cannot be switched off for it.");
    }
    if (online && !s.employer_online) {
      this.ledger.updateShift(id, { employer_online: 1, employer_on_at: now });
      this.ledger.addEvent(
        id,
        "employer_on",
        auto
          ? "The shift had ended, so the employer server was switched back on. Anything still owed is paid now, once."
          : "Employer server is back. Any finished hour it missed is paid now, once.",
        now,
      );
    } else if (!online && s.employer_online) {
      this.ledger.updateShift(id, { employer_online: 0, employer_off_at: now, employer_on_at: null });
      this.ledger.addEvent(
        id,
        "employer_off",
        "Employer server switched off. Maya keeps working. Every finished hour is already paid.",
        now,
      );
    }
    return this.mustShift(id);
  }

  mustShift(id: string): ShiftRow {
    const s = this.ledger.getShift(id);
    if (!s) throw new StartError(404, "shift not found");
    return s;
  }

  // the loop

  private loopCount = 0;

  loop() {
    this.loopCount++;
    if (this.loopCount % 60 === 0 || !this.channel.ok) {
      if (this.now() - this.channel.checkedAt > 2500) void this.refreshNodes();
    }
    if (!this.recovered) {
      if (!this.recovering && this.nodesUp.employer && this.nodesUp.worker) {
        this.recovering = true;
        this.recover()
          .catch((e) => console.error("recovery failed, retrying:", (e as Error).message))
          .finally(() => (this.recovering = false));
      }
      return;
    }
    if (this.cfg.refillAfterShift && this.loopCount % 1200 === 0 && !this.refilling) {
      this.refilling = true;
      void this.refillAll().finally(() => (this.refilling = false));
    }
    for (const s of this.ledger.openShifts()) {
      try {
        if (s.status === "paused" && s.paused_at !== null && this.now() - s.paused_at > this.cfg.pausedAutoStopMs) {
          this.stopShift(s.id, "paused too long");
          s.status = "stopped";
        }
        this.plan(this.ledger.getShift(s.id) ?? s);
      } catch (e) {
        console.error("plan failed", s.id, (e as Error).message);
      }
    }
  }

  /** Decides the next payment for one shift and starts it. One payment in flight per shift. */
  plan(s: ShiftRow) {
    if (this.busyShifts.has(s.id)) return;
    if ((this.retryAt.get(s.id) ?? 0) > Date.now()) return;
    if (this.running >= this.cfg.paymentConcurrency) return;
    const now = this.now();
    const worked = workedMs(s, now);
    const fullHours = Math.min(Math.floor(worked / s.hour_ms), s.hours);
    const ended = ENDED.has(s.status);
    // wall clock moment that matches `worked`, used to date when each hour ended
    const refAt = s.ended_at ?? s.paused_at ?? now;

    if (s.status === "running" && worked >= s.hours * s.hour_ms) {
      const endAt = now - (worked - s.hours * s.hour_ms);
      this.ledger.updateShift(s.id, { status: "completed", ended_at: endAt, worked_at_end: s.hours * s.hour_ms });
      this.ledger.addEvent(s.id, "completed", "Shift finished. Every hour is paid.", now);
      this.plan(this.ledger.getShift(s.id)!);
      return;
    }

    if (!s.employer_online) {
      // an ended shift never waits on a switched off employer server forever: pay and refill must happen
      if (ended && now - (s.ended_at ?? now) > this.cfg.endedOfflineGraceMs) this.setEmployerOnline(s.id, true, true);
      return;
    }

    const rows = this.ledger.payoutsForShift(s.id);

    // 1. finish anything left over (also covers recovery after a crash)
    const open = rows.find((r) => !TERMINAL.has(r.status) && r.kind !== "refill");
    if (open) {
      this.launch(s, open);
      return;
    }

    if (s.status === "float_low" || s.status === "error") {
      this.close(s);
      return;
    }

    // 2. pay every finished hour that has no paycheck yet
    for (let h = 1; h <= fullHours; h++) {
      if (rows.some((r) => r.kind === "hour" && r.hour === h)) continue;
      const amount = s.hour_pay - this.ledger.paidTicksForHour(s.id, h);
      const due = refAt - (worked - h * s.hour_ms);
      this.claimAndLaunch(s, { kind: "hour", hour: h, tick: 0, partial: 0, amount, due });
      return;
    }

    // 3. a stopped shift pays the time worked in its last, unfinished hour
    if (ended) {
      const h = fullHours + 1;
      const partial = worked - fullHours * s.hour_ms;
      if (h <= s.hours && partial > 0 && !rows.some((r) => r.kind === "hour" && r.hour === h)) {
        const earned = Math.round((s.hour_pay * partial) / s.hour_ms);
        const amount = earned - this.ledger.paidTicksForHour(s.id, h);
        if (amount > 0) {
          this.claimAndLaunch(s, { kind: "hour", hour: h, tick: 0, partial, amount, due: s.ended_at ?? now });
          return;
        }
      }
      this.close(s);
      return;
    }

    // 4. live pay inside the current hour
    if (s.status === "running" && s.tick_ms > 0) {
      const h = fullHours + 1;
      const ticksPerHour = Math.floor(s.hour_ms / s.tick_ms);
      const k = Math.floor((worked - fullHours * s.hour_ms) / s.tick_ms);
      if (h <= s.hours && k >= 1 && k < ticksPerHour && !rows.some((r) => r.kind === "tick" && r.hour === h && r.tick === k)) {
        const amount = Math.floor(s.hour_pay / ticksPerHour);
        this.claimAndLaunch(s, { kind: "tick", hour: h, tick: k, partial: 0, amount, due: now });
      }
    }
  }

  private claimAndLaunch(
    s: ShiftRow,
    p: { kind: "hour" | "tick"; hour: number; tick: number; partial: number; amount: number; due: number },
  ) {
    const key = p.kind === "hour" ? `${s.id}:h${p.hour}` : `${s.id}:h${p.hour}:t${p.tick}`;
    if (p.amount <= 0) return;
    if (p.amount > this.availableFloat()) {
      this.floatLow(s, p.amount);
      return;
    }
    const now = this.now();
    const created = this.ledger.claimPayout({
      key,
      shift_id: s.id,
      namespace: s.namespace,
      kind: p.kind,
      hour: p.hour,
      tick: p.tick,
      partial_ms: p.partial,
      amount: p.amount,
      due_at: Math.round(p.due),
      created_at: now,
      channel_id: this.channel.channelId,
      recovered: this.missedHour(s, p.due, now) ? 1 : 0,
      bal_before: this.channel.workerBalance,
    });
    const row = this.ledger.getPayout(key);
    if (created && row) this.launch(s, row);
  }

  /** True if this payment came due while the employer server was off, or long before a restart picked it up. */
  private missedHour(s: ShiftRow, due: number, now: number): boolean {
    if (s.employer_off_at !== null && due >= s.employer_off_at && due <= (s.employer_on_at ?? now)) return true;
    return now - due > 2000;
  }

  private floatLow(s: ShiftRow, needed: number) {
    const now = this.now();
    this.ledger.updateShift(s.id, {
      status: "float_low",
      ended_at: now,
      worked_at_end: Math.min(workedMs(s, now), s.hours * s.hour_ms),
      note: "Payroll float is low.",
    });
    this.ledger.addEvent(
      s.id,
      "float_low",
      `Payroll float is too low for the next payment (${(needed / 1e8).toFixed(2)} CKB). The shift stopped safely. Every payment before this point stays paid.`,
      now,
    );
    void this.refillAll();
  }

  private close(s: ShiftRow) {
    this.ledger.updateShift(s.id, { closed: 1 });
    if (this.cfg.refillAfterShift) void this.refill(s.id);
  }

  private launch(s: ShiftRow, row: PayoutRow) {
    this.busyShifts.add(s.id);
    this.running++;
    void this.pay(row)
      .catch((e) => {
        console.error("payment error", row.key, (e as Error).message);
        this.retryAt.set(s.id, Date.now() + 1000);
      })
      .finally(() => {
        this.busyShifts.delete(s.id);
        this.running--;
      });
  }

  // paying one row

  private description(row: PayoutRow): string {
    if (row.kind === "refill") return `Styca demo refill for shift ${row.shift_id}`;
    if (row.kind === "tick") return `Styca shift ${row.shift_id} hour ${row.hour} live pay ${row.tick}`;
    return `Styca shift ${row.shift_id} hour ${row.hour}${row.partial_ms ? " (partial)" : ""}`;
  }

  /**
   * Moves one payout row to paid. Safe to call again on the same row at any
   * point: it never creates a second invoice for a row that has one, and it
   * never sends an invoice the employer node already paid.
   */
  async pay(row: PayoutRow): Promise<void> {
    if (this.paying.has(row.key)) return;
    this.paying.add(row.key);
    try {
      await this.payInner(this.ledger.getPayout(row.key) ?? row);
    } finally {
      this.paying.delete(row.key);
    }
  }

  private async payInner(row: PayoutRow): Promise<void> {
    if (TERMINAL.has(row.status)) return;
    const payer = row.kind === "refill" ? this.worker : this.employer;
    const payee = row.kind === "refill" ? this.employer : this.worker;
    let r = row;

    if (r.status === "new") {
      const inv = await payee.newInvoice(r.amount, this.description(r));
      this.ledger.updatePayout(r.key, {
        status: "invoiced",
        invoice: inv.invoice_address,
        payment_hash: inv.invoice.data.payment_hash,
      });
      r = this.ledger.getPayout(r.key)!;
    }

    let sentAt = r.sent_at ?? this.now();
    if (r.status === "invoiced" || r.status === "sent") {
      const known = await this.lookupPayment(payer, r.payment_hash!);
      if (!known) {
        // read the worker balance fresh right before the money moves, so the receipt's "before" is real
        if (r.kind === "hour" || r.kind === "tick") {
          if (r.kind === "tick" || r.recovered === 1 || this.now() - this.channel.checkedAt > 1000) {
            await this.freshChannel();
            this.ledger.updatePayout(r.key, { bal_before: this.channel.workerBalance });
          }
        }
        sentAt = this.now();
        this.ledger.updatePayout(r.key, { status: "sent", sent_at: sentAt, attempts: r.attempts + 1 });
        const t0 = performance.now();
        try {
          await payer.sendPayment(r.invoice!);
        } catch (e) {
          if (e instanceof FiberRpcError && e.code !== undefined) {
            // the node refused it; if it already knows this payment, carry on and watch it
            const again = await this.lookupPayment(payer, r.payment_hash!);
            if (!again) {
              this.fail(r, (e as Error).message);
              return;
            }
          } else {
            // node not reachable: leave the row as sent, recovery picks it up
            throw e;
          }
        }
        await this.watch(r.key, payer, payee, r.payment_hash!, t0);
        return;
      }
      if (r.status === "invoiced") this.ledger.updatePayout(r.key, { status: "sent", sent_at: sentAt });
      await this.watch(r.key, payer, payee, r.payment_hash!, null);
    }
  }

  private async lookupPayment(payer: FiberLike, hash: string): Promise<Payment | null> {
    try {
      return await payer.getPayment(hash);
    } catch (e) {
      if (e instanceof FiberRpcError && e.code !== undefined) return null; // node says it does not know it
      throw e;
    }
  }

  private async watch(key: string, payer: FiberLike, payee: FiberLike, hash: string, t0: number | null) {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      const p = await payer.getPayment(hash);
      if (p.status === "Success") {
        const settle = t0 === null ? null : Math.round(performance.now() - t0);
        const now = this.now();
        this.ledger.updatePayout(key, {
          status: "paid",
          paid_at: now,
          fee: fromHex(p.fee),
          settle_ms: settle,
          fiber_ms: Math.max(0, fromHex(p.last_updated_at) - fromHex(p.created_at)),
          error: null,
        });
        const kind = this.ledger.getPayout(key)?.kind;
        // worker side check, outside the timing (an outside invoice has no worker side of ours)
        if (kind !== "external") void this.confirmOnPayee(key, payee, hash);
        await this.recordBalances(key, t0 === null);
        return;
      }
      if (p.status === "Failed") {
        this.fail(this.ledger.getPayout(key)!, p.failed_error ?? "payment failed");
        return;
      }
      await sleep(10);
    }
    throw new Error("payment still in flight after 60 s; will check again");
  }

  /**
   * Records the worker side channel balance before and after a settled hour or live pay payment.
   * The channel state can lag a moment behind a Success, so the balance is read again (up to 5
   * times, 100 ms apart) until it has advanced by the settled amount. A positive payment never
   * stores the same balance before and after: if the node still shows the old balance, the
   * confirmed amount is applied to it.
   * `settledEarlier` is true when the payment was already settled before this process looked at
   * it (recovery after a crash), so the balance before is worked out from the fresh read.
   */
  private async recordBalances(key: string, settledEarlier: boolean) {
    const row = this.ledger.getPayout(key);
    if (!row || (row.kind !== "hour" && row.kind !== "tick")) {
      await this.freshChannel();
      return;
    }
    let before = row.bal_before;
    let after = 0;
    for (let i = 0; i < 5; i++) {
      await this.freshChannel();
      after = this.channel.workerBalance;
      if (settledEarlier || (before !== null && after - before >= row.amount)) break;
      if (i < 4) await sleep(100);
    }
    if (settledEarlier || before === null) before = Math.max(0, after - row.amount);
    if (after <= before) after = before + row.amount;
    this.ledger.updatePayout(key, { bal_before: before, bal_after: after });
  }

  private async confirmOnPayee(key: string, payee: FiberLike, hash: string) {
    for (let i = 0; i < 20; i++) {
      try {
        const inv = await payee.getInvoice(hash);
        this.ledger.updatePayout(key, { worker_status: inv.status });
        if (inv.status === "Paid") return;
      } catch {
        // keep trying for a moment
      }
      await sleep(100);
    }
  }

  private fail(r: PayoutRow, message: string) {
    // a failed payment is final in Fiber, so a fresh invoice cannot double pay
    if (r.kind === "hour" && r.attempts < 3) {
      this.ledger.updatePayout(r.key, {
        status: "new",
        invoice: null,
        payment_hash: null,
        sent_at: null,
        error: `retrying after: ${message}`,
      });
      return;
    }
    this.ledger.updatePayout(r.key, { status: "failed", error: message });
    if (r.kind === "hour") {
      const s = this.ledger.getShift(r.shift_id);
      if (s && !ENDED.has(s.status)) {
        const now = this.now();
        this.ledger.updateShift(s.id, {
          status: "error",
          ended_at: now,
          worked_at_end: Math.min(workedMs(s, now), s.hours * s.hour_ms),
          note: message,
        });
        this.ledger.addEvent(s.id, "error", `A payment could not be made: ${message}. The shift stopped. Nothing was faked.`, now);
      }
    }
  }

  // paying an invoice from outside (the "pay your own Fiber testnet invoice" panel)

  /**
   * Pays one Fiber testnet invoice supplied by a visitor, from the employer node, for real.
   * Small caps per invoice, per visitor and per day. Any failure is returned as an honest error.
   */
  async payExternal(invoiceText: string, client: string): Promise<PayoutRow> {
    const invoice = invoiceText.trim();
    if (invoice.length > 4000 || !/^fibt[0-9a-z]{20,}$/i.test(invoice)) {
      throw new StartError(400, "That does not look like a Fiber testnet invoice. It should start with fibt.");
    }
    if (!this.channel.ok || !this.recovered) {
      throw new StartError(503, "The payment channel is not ready right now. Nothing was sent.");
    }
    const now = this.now();
    const lim = this.cfg.external;
    if (this.ledger.countExternalSince(client, now - 3_600_000) >= lim.maxPerHour) {
      throw new StartError(429, `Limit reached: ${lim.maxPerHour} outside invoices per hour. Try again later.`);
    }
    let parsed: ParsedInvoice;
    try {
      parsed = await this.employer.parseInvoice(invoice);
    } catch (e) {
      throw new StartError(400, `The Fiber node could not read that invoice (${(e as Error).message}). Nothing was sent.`);
    }
    if (parsed.invoice.currency !== "Fibt") throw new StartError(400, "Only Fiber testnet (Fibt) invoices are accepted.");
    const amount = parsed.invoice.amount ? fromHex(parsed.invoice.amount) : 0;
    if (amount <= 0) throw new StartError(400, "The invoice has no amount. Create one with an amount of 5 CKB or less.");
    if (amount > lim.maxPerInvoiceShannons) {
      throw new StartError(400, `That invoice is for ${(amount / 1e8).toFixed(2)} CKB. The limit is ${lim.maxPerInvoiceShannons / 1e8} CKB per invoice.`);
    }
    const hash = parsed.invoice.data.payment_hash;
    const key = `ext:${hash}`;
    // The caps, the float reservation and the claim happen in one locked step, so an outside
    // payout cannot race with a shift start or with another outside payout.
    const claimed = await this.withLock(async () => {
      const at = this.now();
      if (this.ledger.countExternalSince(client, at - 3_600_000) >= lim.maxPerHour) {
        throw new StartError(429, `Limit reached: ${lim.maxPerHour} outside invoices per hour. Try again later.`);
      }
      if (this.ledger.externalShannonsSince(at - 86_400_000) + amount > lim.maxPerDayShannons) {
        throw new StartError(429, `The daily limit of ${lim.maxPerDayShannons / 1e8} CKB for outside invoices is used up. Try again tomorrow.`);
      }
      if (amount > this.availableFloat() - this.reservedFloat(at)) {
        throw new StartError(503, "The payroll float is too low to pay this right now. Nothing was sent.");
      }
      const created = this.ledger.claimPayout({
        key,
        shift_id: "s_external",
        namespace: this.cfg.namespace,
        kind: "external",
        hour: 0,
        tick: 0,
        partial_ms: 0,
        amount,
        due_at: at,
        created_at: at,
        channel_id: this.channel.channelId,
        recovered: 0,
      });
      if (!created) {
        const old = this.ledger.getPayout(key)!;
        if (old.status === "paid") return old;
        throw new StartError(409, "That invoice was already submitted. Fiber pays an invoice only once.");
      }
      this.ledger.setPayoutClient(key, client);
      this.ledger.updatePayout(key, { status: "invoiced", invoice, payment_hash: hash });
      return null;
    });
    if (claimed) return claimed;
    try {
      await this.pay(this.ledger.getPayout(key)!);
    } catch (e) {
      throw new StartError(
        502,
        `Could not confirm the payment: ${(e as Error).message}. It is recorded as unfinished and is checked again after a restart. Nothing was faked.`,
      );
    }
    const done = this.ledger.getPayout(key)!;
    if (done.status === "failed") {
      throw new StartError(422, `The payment did not go through: ${done.error ?? "unknown reason"}. No money moved.`);
    }
    return done;
  }

  // recovery

  /** Finishes any payment a previous process left open. Runs once before the loop pays anything new. */
  async recover() {
    const open = this.ledger.unfinishedPayouts();
    for (const r of open) {
      try {
        if (r.kind !== "refill") this.ledger.updatePayout(r.key, { recovered: 1 });
        this.ledger.addEvent(r.shift_id, "recovered", `Checked payment ${r.key} left open by a restart.`);
        this.busyShifts.add(r.shift_id);
        await this.pay(this.ledger.getPayout(r.key)!);
      } catch (e) {
        console.error("recovery could not finish", r.key, (e as Error).message);
      } finally {
        this.busyShifts.delete(r.shift_id);
      }
    }
    for (const s of this.ledger.openShifts()) {
      if (s.status === "running" || s.status === "paused") {
        this.ledger.addEvent(s.id, "restart", "Server restarted. Finished hours are checked against the ledger and paid once.");
      }
    }
    this.recovered = true;
  }

  // refills (testnet only): the worker node sends demo pay back so the demo can run again

  async refill(shiftId: string) {
    const amount = this.ledger.paidForShift(shiftId);
    if (amount <= 0) return;
    const s = this.ledger.getShift(shiftId);
    if (!s) return;
    const key = `${shiftId}:refill`;
    const created = this.ledger.claimPayout({
      key,
      shift_id: shiftId,
      namespace: s.namespace,
      kind: "refill",
      hour: 0,
      tick: 0,
      partial_ms: 0,
      amount,
      due_at: this.now(),
      created_at: this.now(),
      channel_id: this.channel.channelId,
      recovered: 0,
    });
    const row = this.ledger.getPayout(key);
    if (!row || (!created && TERMINAL.has(row.status))) return;
    await this.freshChannel();
    if (row.status === "new" && amount > this.channel.workerBalance) {
      this.ledger.updatePayout(key, { status: "failed", error: "worker node balance too low for refill" });
      return;
    }
    try {
      await this.pay(row);
    } catch (e) {
      console.error("refill error", (e as Error).message);
    }
  }

  async refillAll() {
    const rows = this.ledger.db
      .prepare(
        `SELECT s.id FROM shifts s WHERE s.closed = 1 AND NOT EXISTS
         (SELECT 1 FROM payouts p WHERE p.key = s.id || ':refill' AND p.status = 'paid') ORDER BY s.started_at DESC LIMIT 20`,
      )
      .all() as { id: string }[];
    for (const r of rows) {
      const existing = this.ledger.getPayout(`${r.id}:refill`);
      if (existing && existing.status === "failed") this.ledger.db.prepare("DELETE FROM payouts WHERE key = ?").run(existing.key);
      await this.refill(r.id);
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export type StartedShift = ShiftRow & { controlToken: string };

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}
