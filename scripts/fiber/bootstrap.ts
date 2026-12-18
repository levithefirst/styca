// Gets two running fnn nodes to a ready payment channel, idempotently:
// funds them from the CKB testnet faucet if needed, connects A to B, and opens
// a channel from A if there is no ready one. Safe to run on every boot.
//
// Env: FIBER_EMPLOYER_RPC, FIBER_WORKER_RPC, FIBER_WORKER_P2P_PORT (8238),
// STYCA_CHANNEL_FUNDING_CKB (3000), STYCA_AUTO_FAUCET (true), CKB_RPC_URL.
import { FiberClient, peerIdFromPubkey } from "../../server/src/fiber.ts";
import type { Script } from "../../server/src/fiber.ts";
import { scriptToAddress } from "../../server/src/ckb-address.ts";

const A = new FiberClient(process.env.FIBER_EMPLOYER_RPC ?? "http://127.0.0.1:8227", "employer");
const B = new FiberClient(process.env.FIBER_WORKER_RPC ?? "http://127.0.0.1:8237", "worker");
const workerP2p = process.env.FIBER_WORKER_P2P_PORT ?? "8238";
const fundingCkb = Number(process.env.STYCA_CHANNEL_FUNDING_CKB ?? 3000);
const autoFaucet = (process.env.STYCA_AUTO_FAUCET ?? "true") === "true";
const ckbRpc = process.env.CKB_RPC_URL ?? "https://testnet.ckbapp.dev/";
const SHANNONS = 100_000_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (m: string) => console.log(`[bootstrap] ${m}`);

async function onChainCkb(lock: Script): Promise<number> {
  const res = await fetch(ckbRpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "get_cells_capacity", params: [{ script: lock, script_type: "lock" }] }),
  });
  const j = (await res.json()) as { result?: { capacity: string } };
  return j.result ? Number(BigInt(j.result.capacity)) / SHANNONS : 0;
}

async function faucet(address: string) {
  const res = await fetch("https://faucet-api.nervos.org/claim_events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ claim_event: { address_hash: address, amount: "10000" } }),
  });
  log(`faucet claim for ${address.slice(0, 18)}...: HTTP ${res.status}`);
}

async function ensureFunds(name: string, lock: Script, needCkb: number) {
  const address = scriptToAddress(lock);
  let have = await onChainCkb(lock);
  log(`${name} address ${address} holds ${have.toFixed(2)} CKB on chain`);
  if (have >= needCkb) return;
  if (!autoFaucet) throw new Error(`${name} needs ${needCkb} CKB. Fund ${address} from https://faucet.nervos.org`);
  await faucet(address);
  for (let i = 0; i < 60 && have < needCkb; i++) {
    await sleep(5000);
    have = await onChainCkb(lock);
  }
  if (have < needCkb) throw new Error(`${name} still has ${have} CKB after the faucet. Try again later or fund ${address} by hand.`);
  log(`${name} funded: ${have.toFixed(2)} CKB`);
}

async function main() {
  const a = await A.nodeInfo();
  const b = await B.nodeInfo();
  log(`employer node ${a.pubkey} (fnn ${a.version}), worker node ${b.pubkey}`);

  const existing = await A.listChannels(b.pubkey);
  const ready = existing.find((c) => c.state.state_name === "ChannelReady");
  if (ready) {
    log(`channel ready: ${ready.channel_id}, employer side ${(Number(BigInt(ready.local_balance)) / SHANNONS).toFixed(2)} CKB`);
    await connect(b.pubkey);
    return;
  }

  await ensureFunds("employer", a.default_funding_lock_script, fundingCkb + 200);
  await ensureFunds("worker", b.default_funding_lock_script, 250);
  await connect(b.pubkey);

  const pending = (await A.listChannels(b.pubkey)).find((c) => c.state.state_name !== "Closed");
  if (!pending) {
    const r = await A.openChannel(b.pubkey, fundingCkb * SHANNONS);
    log(`opening channel with ${fundingCkb} CKB (temporary id ${r.temporary_channel_id})`);
  } else {
    log(`a channel is already opening (${pending.state.state_name})`);
  }
  for (let i = 0; i < 120; i++) {
    await sleep(5000);
    const ch = (await A.listChannels(b.pubkey)).find((c) => c.state.state_name === "ChannelReady");
    if (ch) {
      log(`channel ready: ${ch.channel_id}`);
      log(`funding tx: ${ch.channel_outpoint?.slice(0, 66)}`);
      return;
    }
  }
  throw new Error("channel did not become ready within 10 minutes; run this again to keep waiting");
}

async function connect(workerPubkey: string) {
  const peers = await A.listPeers();
  if (peers.some((p) => p.pubkey === workerPubkey)) return;
  await A.connectPeer(`/ip4/127.0.0.1/tcp/${workerP2p}/p2p/${peerIdFromPubkey(workerPubkey)}`);
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    if ((await A.listPeers()).some((p) => p.pubkey === workerPubkey)) {
      log("employer node connected to worker node");
      return;
    }
  }
  throw new Error("employer node could not connect to worker node");
}

main().catch((e) => {
  console.error(`[bootstrap] ${(e as Error).message}`);
  process.exit(1);
});
