export interface Payout {
  key: string;
  shiftId: string;
  kind: "hour" | "tick" | "refill" | "external";
  hour: number;
  tick: number;
  partialMs: number;
  amountShannons: number;
  amountCkb: number;
  amountCents: number;
  status: "new" | "invoiced" | "sent" | "paid" | "failed";
  paymentHash: string | null;
  feeShannons: number | null;
  dueAt: number;
  paidAt: number | null;
  settleMs: number | null;
  fiberMs: number | null;
  hourEndToPaidMs: number | null;
  workerInvoice: string | null;
  channelId: string | null;
  recovered: boolean;
  workerBalanceBeforeCkb: number | null;
  workerBalanceAfterCkb: number | null;
  workerName: string | null;
  error: string | null;
}

export type ShiftStatus = "running" | "paused" | "stopped" | "completed" | "float_low" | "error";

export interface Shift {
  id: string;
  mode: "judges" | "try";
  employer: string;
  worker: string;
  status: ShiftStatus;
  closed: boolean;
  employerOnline: boolean;
  hourMs: number;
  tickMs: number;
  hours: number;
  hourPayShannons: number;
  hourPayCents: number;
  centsPerCkb: number;
  startedAt: number;
  endedAt: number | null;
  workedMs: number;
  serverNow: number;
  fullHours: number;
  currentHour: number;
  earnedShannons: number;
  earnedCents: number;
  feeShannons: number;
  note: string | null;
  channelId: string | null;
  payouts: Payout[];
  events: { at: number; type: string; detail: string | null }[];
}

export interface ProofTotals {
  shifts: number;
  paychecks: number;
  ticks: number;
  refills: number;
  externalPayouts: number;
  externalShannons: number;
  paidShannons: number;
  feeShannons: number;
  paidCkb: number;
  paidCents: number;
  feeCents: number;
  medianHourEndToPaidMs: number | null;
  medianSendToSettleMs: number | null;
}

export interface Status {
  network: string;
  namespace: string;
  nodes: {
    employer: { up: boolean; pubkey: string | null; version: string | null };
    worker: { up: boolean; pubkey: string | null; version: string | null };
  };
  channel: {
    ready: boolean;
    channelId: string | null;
    fundingTx: string | null;
    state: string | null;
    employerBalanceCkb: number;
    workerBalanceCkb: number;
    payrollFloatCkb: number;
    checkedAt: number;
    error: string | null;
  };
  rates: {
    hourlyRateCents: number;
    centsPerCkb: number;
    judges: { hourMs: number; tickMs: number; hours: number };
    try: { hourMs: number; tickMs: number; hours: number };
  };
  proof: ProofTotals;
  publicUrl: string;
}

export interface Paycheck {
  shiftId: string;
  hour: number;
  partialMs: number;
  totalShannons: number;
  totalCkb: number;
  totalCents: number;
  feeShannons: number;
  payments: number;
  paymentHash: string;
  paidAt: number;
  hourEndToPaidMs: number;
  settleMs: number | null;
  recovered: boolean;
  channelId: string | null;
  workerInvoice: string | null;
  workerBalanceBeforeCkb: number | null;
  workerBalanceAfterCkb: number | null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new ApiError(0, "Could not reach the Styca server. Check your connection and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? `Request failed (${res.status})`);
  return body as T;
}

/** The control token for a shift lives only in this tab's session storage. */
const tokenKey = (id: string) => `styca-token:${id}`;

const memoryTokens = new Map<string, string>();

function readToken(id: string): string {
  const mem = memoryTokens.get(id);
  if (mem) return mem;
  try {
    return sessionStorage.getItem(tokenKey(id)) ?? "";
  } catch {
    return "";
  }
}

function saveToken(id: string, token: string) {
  memoryTokens.set(id, token);
  try {
    sessionStorage.setItem(tokenKey(id), token);
  } catch {
    // memory copy still works for this page view
  }
}

export function hasToken(id: string): boolean {
  return !!readToken(id);
}

export const api = {
  status: () => req<Status>("/api/status"),
  start: async (mode: "judges" | "try") => {
    const { controlToken, ...shift } = await req<Shift & { controlToken: string }>("/api/shifts", {
      method: "POST",
      body: JSON.stringify({ mode }),
    });
    saveToken(shift.id, controlToken);
    return shift as Shift;
  },
  shift: (id: string) => req<Shift>(`/api/shifts/${id}`),
  action: (id: string, action: "pause" | "resume" | "stop" | "employer-off" | "employer-on") =>
    req<Shift>(`/api/shifts/${id}/${action}`, { method: "POST", headers: { "x-shift-token": readToken(id) } }),
  externalPayout: (invoice: string) => req<Payout>("/api/external-payout", { method: "POST", body: JSON.stringify({ invoice }) }),
  paychecks: (limit = 20) => req<{ paychecks: Paycheck[] }>(`/api/paychecks?limit=${limit}`),
  proof: (limit = 100, offset = 0) => req<{ totals: ProofTotals; payments: Payout[] }>(`/api/proof?limit=${limit}&offset=${offset}`),
};

export const EXPLORER_TX = "https://testnet.explorer.nervos.org/transaction/";
