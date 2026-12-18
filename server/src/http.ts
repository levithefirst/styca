// Plain node:http server: JSON API, proof exports, health, and the built web UI.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Config, Mode } from "./config.ts";
import type { PayoutRow, ShiftRow } from "./db.ts";
import { Engine, StartError, workedMs } from "./engine.ts";
import { shannonsToCents, shannonsToCkb } from "./money.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

const SPA_ROUTES = new Set(["/", "/judges", "/try", "/proof", "/docs", "/privacy", "/terms"]);

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(data);
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 10_000) throw new StartError(413, "body too large");
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new StartError(400, "invalid JSON");
  }
}

function clientKey(req: http.IncomingMessage): string {
  // the proxy appends the address it saw, so the rightmost entry is the one we can trust
  const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim() ?? "";
  const ip = fwd || req.socket.remoteAddress || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 16);
}

export function payoutView(p: PayoutRow, centsPerCkb: number) {
  return {
    key: p.key,
    shiftId: p.shift_id,
    kind: p.kind,
    hour: p.hour,
    tick: p.tick,
    partialMs: p.partial_ms,
    amountShannons: p.amount,
    amountCkb: shannonsToCkb(p.amount),
    amountCents: shannonsToCents(p.amount, centsPerCkb),
    status: p.status,
    paymentHash: p.payment_hash,
    feeShannons: p.fee,
    dueAt: p.due_at,
    paidAt: p.paid_at,
    settleMs: p.settle_ms,
    fiberMs: p.fiber_ms,
    hourEndToPaidMs: p.paid_at !== null ? p.paid_at - p.due_at : null,
    workerInvoice: p.worker_status,
    channelId: p.channel_id,
    recovered: p.recovered === 1,
    workerBalanceBeforeCkb: p.bal_before === null ? null : shannonsToCkb(p.bal_before),
    workerBalanceAfterCkb: p.bal_after === null ? null : shannonsToCkb(p.bal_after),
    workerName: p.worker_name ?? null,
    error: p.status === "failed" ? p.error : null,
  };
}

export function shiftView(engine: Engine, s: ShiftRow) {
  const now = engine.now();
  const worked = workedMs(s, now);
  const payouts = engine.ledger.payoutsForShift(s.id);
  const paid = payouts.filter((p) => p.status === "paid" && p.kind !== "refill");
  const earned = paid.reduce((a, p) => a + p.amount, 0);
  const fullHours = Math.min(Math.floor(worked / s.hour_ms), s.hours);
  return {
    id: s.id,
    mode: s.mode,
    employer: s.employer,
    worker: s.worker,
    status: s.status,
    closed: s.closed === 1,
    employerOnline: s.employer_online === 1,
    hourMs: s.hour_ms,
    tickMs: s.tick_ms,
    hours: s.hours,
    hourPayShannons: s.hour_pay,
    hourPayCents: s.rate_cents,
    centsPerCkb: s.cents_per_ckb,
    startedAt: s.started_at,
    endedAt: s.ended_at,
    workedMs: worked,
    serverNow: now,
    fullHours,
    currentHour: Math.min(fullHours + 1, s.hours),
    earnedShannons: earned,
    earnedCents: shannonsToCents(earned, s.cents_per_ckb),
    feeShannons: paid.reduce((a, p) => a + (p.fee ?? 0), 0),
    note: s.note,
    channelId: s.channel_id,
    payouts: payouts.map((p) => payoutView(p, s.cents_per_ckb)),
    events: engine.ledger.eventsForShift(s.id).map((e) => ({ at: e.at, type: e.type, detail: e.detail })),
  };
}

function statusView(engine: Engine, cfg: Config) {
  const totals = engine.ledger.proofTotals(cfg.namespace);
  return {
    network: "CKB testnet",
    namespace: cfg.namespace,
    nodes: {
      employer: { up: engine.nodesUp.employer, pubkey: engine.employerInfo?.pubkey ?? null, version: engine.employerInfo?.version ?? null },
      worker: { up: engine.nodesUp.worker, pubkey: engine.workerInfo?.pubkey ?? null, version: engine.workerInfo?.version ?? null },
    },
    channel: {
      ready: engine.channel.ok,
      channelId: engine.channel.channelId,
      fundingTx: engine.channel.fundingTx,
      state: engine.channel.state,
      employerBalanceCkb: shannonsToCkb(engine.channel.employerBalance),
      workerBalanceCkb: shannonsToCkb(engine.channel.workerBalance),
      payrollFloatCkb: shannonsToCkb(Math.max(0, engine.availableFloat())),
      checkedAt: engine.channel.checkedAt,
      error: engine.channel.error,
    },
    rates: {
      hourlyRateCents: cfg.hourlyRateCents,
      centsPerCkb: cfg.centsPerCkb,
      judges: cfg.modes.judges,
      try: cfg.modes.try,
    },
    proof: {
      ...totals,
      paidCkb: shannonsToCkb(totals.paidShannons),
      paidCents: shannonsToCents(totals.paidShannons, cfg.centsPerCkb),
      feeCents: shannonsToCents(totals.feeShannons, cfg.centsPerCkb),
    },
    publicUrl: cfg.publicUrl,
  };
}

const CSV_COLS = [
  "timestamp_utc",
  "shift_id",
  "worker_name",
  "hour_number",
  "kind",
  "gross_demo_usd",
  "fee_usd",
  "net_demo_usd",
  "amount_ckb",
  "settle_ms",
  "payment_hash",
  "channel_id",
] as const;

/** Formula characters at the start of a text cell are neutralized so exports are safe in Excel and Google Sheets. */
export function csvCell(v: string | number | null): string {
  let t = v === null ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

function csvRow(p: ReturnType<typeof payoutView>, centsPerCkb: number): string {
  const gross = p.amountCents / 100;
  const fee = shannonsToCents(p.feeShannons ?? 0, centsPerCkb) / 100;
  const worker = p.kind === "external" ? "outside invoice" : p.kind === "refill" ? "demo refill" : (p.workerName ?? "");
  const vals = [
    p.paidAt ? new Date(p.paidAt).toISOString() : "",
    p.shiftId,
    worker,
    p.kind === "hour" || p.kind === "tick" ? p.hour : "",
    p.kind,
    gross.toFixed(2),
    fee.toFixed(2),
    (gross - fee).toFixed(2),
    p.amountCkb,
    p.settleMs ?? "",
    p.paymentHash ?? "",
    p.channelId ?? "",
  ];
  return vals.map(csvCell).join(",");
}

export function createServer(engine: Engine, cfg: Config) {
  const webRoot = cfg.webDir;

  function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string, status = 200): boolean {
    let rel = SPA_ROUTES.has(pathname) || pathname.startsWith("/r/") ? "/index.html" : pathname;
    rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
    const file = path.join(webRoot, rel);
    if (!file.startsWith(webRoot)) return false;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      return false;
    }
    if (!stat.isFile()) return false;
    const ext = path.extname(file);
    const immutable = rel.startsWith("/assets/");
    res.writeHead(status, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "content-length": stat.size,
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return true;
    }
    fs.createReadStream(file).pipe(res);
    return true;
  }

  function operatorOk(req: http.IncomingMessage) {
    if (!cfg.operatorToken) return false;
    const h = String(req.headers.authorization ?? "");
    return h === `Bearer ${cfg.operatorToken}`;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const p = url.pathname;
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader(
      "content-security-policy",
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    );
    try {
      if (p === "/livez") return send(res, 200, { ok: true });

      if (p === "/healthz") {
        const ok = engine.nodesUp.employer && engine.nodesUp.worker && engine.channel.ok;
        return send(res, ok ? 200 : 503, {
          ok,
          nodes: { employer: engine.nodesUp.employer, worker: engine.nodesUp.worker },
          channel: {
            id: engine.channel.channelId,
            state: engine.channel.state,
            employerBalanceCkb: shannonsToCkb(engine.channel.employerBalance),
            workerBalanceCkb: shannonsToCkb(engine.channel.workerBalance),
            error: engine.channel.error,
          },
          memoryRssMb: Math.round(process.memoryUsage().rss / 1048576),
        });
      }

      if (p === "/api/status" && req.method === "GET") return send(res, 200, statusView(engine, cfg));

      if (p === "/api/shifts" && req.method === "POST") {
        const body = await readJson(req);
        const mode = (body.mode === "try" ? "try" : "judges") as Mode;
        const started = await engine.startShiftGuarded(mode, clientKey(req));
        // the control token is returned this one time; only its hash is stored
        return send(res, 201, { ...shiftView(engine, started), controlToken: started.controlToken });
      }

      const m = p.match(/^\/api\/shifts\/(s_[a-z0-9]{8})(?:\/(pause|resume|stop|employer-off|employer-on))?$/);
      if (m) {
        const [, id, action] = m;
        if (!action && req.method === "GET") return send(res, 200, shiftView(engine, engine.mustShift(id)));
        if (action && req.method === "POST") {
          const body = await readJson(req);
          engine.mustShift(id);
          const token = String(req.headers["x-shift-token"] ?? "") || (typeof body.controlToken === "string" ? body.controlToken : "");
          if (!engine.checkToken(id, token)) {
            return send(res, 403, { error: "This shift belongs to another visitor, or its control token is missing." });
          }
          if (action === "pause") engine.pause(id);
          else if (action === "resume") engine.resume(id);
          else if (action === "stop") engine.stopShift(id);
          else if (action === "employer-off") engine.setEmployerOnline(id, false);
          else if (action === "employer-on") engine.setEmployerOnline(id, true);
          return send(res, 200, shiftView(engine, engine.mustShift(id)));
        }
      }

      if (p === "/api/external-payout" && req.method === "POST") {
        const body = await readJson(req);
        const row = await engine.payExternal(String(body.invoice ?? ""), clientKey(req));
        return send(res, 200, payoutView(row, cfg.centsPerCkb));
      }

      if (p === "/api/proof" && req.method === "GET") {
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100) || 100, 1), 500);
        const offset = Math.max(Number(url.searchParams.get("offset") ?? 0) || 0, 0);
        const kind = url.searchParams.get("kind");
        const rows = engine.ledger.proof(cfg.namespace, limit, offset, kind || null).map((r) => payoutView(r, cfg.centsPerCkb));
        return send(res, 200, { totals: statusView(engine, cfg).proof, payments: rows });
      }

      if (p === "/api/paychecks" && req.method === "GET") {
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 200);
        const rows = engine.ledger.paychecks(cfg.namespace, limit).map((r) => ({
          shiftId: r.shift_id,
          hour: r.hour,
          partialMs: r.partial_ms,
          totalShannons: r.total,
          totalCkb: shannonsToCkb(r.total),
          totalCents: shannonsToCents(r.total, cfg.centsPerCkb),
          feeShannons: r.fees,
          payments: r.payments,
          paymentHash: r.payment_hash,
          paidAt: r.paid_at,
          hourEndToPaidMs: r.paid_at - r.due_at,
          settleMs: r.settle_ms,
          recovered: r.recovered === 1,
          channelId: r.channel_id,
          workerInvoice: r.worker_status,
          workerBalanceBeforeCkb: r.bal_before === null ? null : shannonsToCkb(r.bal_before),
          workerBalanceAfterCkb: r.bal_after === null ? null : shannonsToCkb(r.bal_after),
        }));
        return send(res, 200, { paychecks: rows });
      }

      if ((p === "/api/proof.csv" || p === "/api/proof.json") && req.method === "GET") {
        const rows = engine.ledger.proof(cfg.namespace, 100_000).map((r) => payoutView(r, cfg.centsPerCkb));
        const stamp = new Date().toISOString().slice(0, 10);
        if (p.endsWith(".csv")) {
          const body = [CSV_COLS.join(","), ...rows.map((r) => csvRow(r, cfg.centsPerCkb))].join("\n") + "\n";
          return send(res, 200, body, {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="styca-receipts-${stamp}.csv"`,
          });
        }
        return send(
          res,
          200,
          {
            exportedAt: new Date().toISOString(),
            network: "CKB testnet via Fiber Network",
            totals: statusView(engine, cfg).proof,
            channel: { id: engine.channel.channelId, fundingTx: engine.channel.fundingTx },
            payments: rows,
          },
          { "content-disposition": `attachment; filename="styca-receipts-${stamp}.json"` },
        );
      }

      if (p.startsWith("/api/operator/")) {
        if (!operatorOk(req)) return send(res, 401, { error: "operator token required" });
        if (p === "/api/operator/refill" && req.method === "POST") {
          await engine.refillAll();
          await engine.refreshNodes();
          return send(res, 200, statusView(engine, cfg).channel);
        }
        if (p === "/api/operator/open-channel" && req.method === "POST") {
          const body = await readJson(req);
          const ckb = Number(body.fundingCkb ?? 2000);
          if (!engine.workerInfo) return send(res, 503, { error: "worker node not answering" });
          const { FiberClient } = await import("./fiber.ts");
          const a = new FiberClient(cfg.employerRpc, "employer");
          // optional: open to another public testnet node (so outside invoices can find a route)
          const target = typeof body.pubkey === "string" && body.pubkey ? body.pubkey : engine.workerInfo.pubkey;
          if (typeof body.address === "string" && body.address) await a.connectPeer(body.address);
          const r = await a.openChannel(target, Math.round(ckb * 1e8));
          return send(res, 200, { opening: r.temporary_channel_id, note: "Poll /healthz until the channel is ChannelReady." });
        }
        if (p === "/api/operator/pin-channel" && req.method === "POST") {
          const body = await readJson(req);
          engine.ledger.setKv("channel_id", String(body.channelId ?? ""));
          await engine.refreshNodes();
          return send(res, 200, statusView(engine, cfg).channel);
        }
        return send(res, 404, { error: "unknown operator route" });
      }

      if (p.startsWith("/api/")) return send(res, 404, { error: "not found" });

      if ((req.method === "GET" || req.method === "HEAD") && serveStatic(req, res, p)) return;
      if (p === "/robots.txt" || p === "/sitemap.xml") {
        const proto = String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0];
        const base = cfg.publicUrl || `${proto}://${req.headers.host ?? "localhost"}`;
        if (p === "/robots.txt") return send(res, 200, `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`);
        const urls = ["/", "/judges", "/try", "/proof", "/docs", "/privacy", "/terms"]
          .map((u) => `  <url><loc>${base}${u === "/" ? "/" : u}</loc></url>`)
          .join("\n");
        return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
          "content-type": "application/xml; charset=utf-8",
        });
      }
      if (req.method === "GET" && serveStatic(req, res, "/index.html", 404)) return;
      return send(res, 404, "not found");
    } catch (e) {
      if (e instanceof StartError) return send(res, e.status, { error: e.message });
      console.error("request failed", p, (e as Error).message);
      return send(res, 500, { error: "Something went wrong on our side. No payment was faked." });
    }
  });
  // Proxies keep idle connections longer than node's 5 s default; closing first causes sporadic 502s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;
  return server;
}
