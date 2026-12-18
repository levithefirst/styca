import path from "node:path";

export type Mode = "judges" | "try";

export interface ModeConfig {
  /** Length of one demo hour in milliseconds. */
  hourMs: number;
  /** Interval of live pay inside the hour. 0 turns live pay off. */
  tickMs: number;
  /** How many demo hours one shift lasts. */
  hours: number;
}

function num(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

function str(name: string, fallback: string): string {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

export interface Config {
  port: number;
  dataDir: string;
  dbPath: string;
  namespace: string;
  employerRpc: string;
  workerRpc: string;
  operatorToken: string;
  publicUrl: string;
  webDir: string;
  /** Demo hourly rate in US cents. */
  hourlyRateCents: number;
  /** Demo conversion: US cents per 1 CKB. */
  centsPerCkb: number;
  modes: Record<Mode, ModeConfig>;
  maxRunningShifts: number;
  startCooldownMs: number;
  maxShiftsPerDay: number;
  /** Shannons kept back in the employer channel as a safety margin. */
  floatReserveShannons: number;
  /** Return demo pay from the worker node to the employer node after each shift. */
  refillAfterShift: boolean;
  paymentConcurrency: number;
  /** A shift paused longer than this is stopped and paid for the time worked. */
  pausedAutoStopMs: number;
  /** An ended shift whose employer server is still off gets it switched back on after this long. */
  endedOfflineGraceMs: number;
  /** Per IP limits for the "pay your own invoice" panel. */
  external: { maxPerHour: number; maxPerInvoiceShannons: number; maxPerDayShannons: number };
}

export function loadConfig(): Config {
  const dataDir = path.resolve(str("STYCA_DATA_DIR", ".data"));
  return {
    port: num("PORT", 8080),
    dataDir,
    dbPath: path.join(dataDir, str("STYCA_DB_FILE", "styca.db")),
    namespace: str("STYCA_NAMESPACE", "live"),
    employerRpc: str("FIBER_EMPLOYER_RPC", "http://127.0.0.1:8227"),
    workerRpc: str("FIBER_WORKER_RPC", "http://127.0.0.1:8237"),
    operatorToken: str("OPERATOR_TOKEN", ""),
    publicUrl: str("PUBLIC_URL", ""),
    webDir: path.resolve(str("STYCA_WEB_DIR", "dist/web")),
    hourlyRateCents: num("STYCA_HOURLY_RATE_CENTS", 1800),
    centsPerCkb: num("STYCA_CENTS_PER_CKB", 10),
    modes: {
      judges: {
        hourMs: num("STYCA_JUDGES_HOUR_MS", 8_000),
        tickMs: num("STYCA_JUDGES_TICK_MS", 1_000),
        hours: num("STYCA_JUDGES_HOURS", 3),
      },
      try: {
        hourMs: num("STYCA_TRY_HOUR_MS", 30_000),
        tickMs: num("STYCA_TRY_TICK_MS", 3_000),
        hours: num("STYCA_TRY_HOURS", 3),
      },
    },
    maxRunningShifts: num("STYCA_MAX_RUNNING_SHIFTS", 4),
    startCooldownMs: num("STYCA_START_COOLDOWN_MS", 15_000),
    maxShiftsPerDay: num("STYCA_MAX_SHIFTS_PER_DAY", 400),
    floatReserveShannons: num("STYCA_FLOAT_RESERVE_SHANNONS", 10 * 100_000_000),
    refillAfterShift: str("STYCA_REFILL_AFTER_SHIFT", "true") === "true",
    paymentConcurrency: num("STYCA_PAYMENT_CONCURRENCY", 2),
    pausedAutoStopMs: num("STYCA_PAUSED_AUTO_STOP_MS", 60_000),
    endedOfflineGraceMs: num("STYCA_ENDED_OFFLINE_GRACE_MS", 15_000),
    external: {
      maxPerHour: num("STYCA_EXTERNAL_MAX_PER_HOUR", 3),
      maxPerInvoiceShannons: num("STYCA_EXTERNAL_MAX_CKB", 5) * 100_000_000,
      maxPerDayShannons: num("STYCA_EXTERNAL_MAX_CKB_PER_DAY", 50) * 100_000_000,
    },
  };
}
