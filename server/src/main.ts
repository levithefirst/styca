import { loadConfig } from "./config.ts";
import { Ledger } from "./db.ts";
import { Engine } from "./engine.ts";
import { FiberClient } from "./fiber.ts";
import { createServer } from "./http.ts";

const cfg = loadConfig();
const ledger = new Ledger(cfg.dbPath);
const engine = new Engine(
  cfg,
  ledger,
  new FiberClient(cfg.employerRpc, "employer"),
  new FiberClient(cfg.workerRpc, "worker"),
);

const server = createServer(engine, cfg);
server.listen(cfg.port, () => {
  console.log(`styca listening on :${cfg.port} (namespace ${cfg.namespace}, ledger ${cfg.dbPath})`);
});

// Pay nothing new until every payment a previous run left open is settled.
engine.start();
engine.init().catch((e) => console.error("startup check failed, will keep retrying:", (e as Error).message));

let closing = false;
async function shutdown(sig: string) {
  if (closing) return;
  closing = true;
  console.log(`${sig}: finishing payments in flight`);
  engine.stop();
  server.close();
  await engine.drain(10_000);
  ledger.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
