// Minimal JSON-RPC client for one fnn node. RPC is localhost only.
import { createHash } from "node:crypto";

export class FiberRpcError extends Error {
  code: number | undefined;
  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

export interface Script {
  code_hash: string;
  hash_type: "type" | "data" | "data1" | "data2";
  args: string;
}

export interface NodeInfo {
  version: string;
  commit_hash: string;
  pubkey: string;
  default_funding_lock_script: Script;
  channel_count: string;
  peers_count: string;
}

export interface Channel {
  channel_id: string;
  channel_outpoint: string | null;
  pubkey: string;
  state: { state_name: string; state_flags?: string };
  local_balance: string;
  remote_balance: string;
  offered_tlc_balance: string;
  received_tlc_balance: string;
  is_acceptor: boolean;
  enabled: boolean;
  created_at: string;
}

export interface Payment {
  payment_hash: string;
  status: "Created" | "Inflight" | "Success" | "Failed";
  created_at: string;
  last_updated_at: string;
  failed_error?: string | null;
  fee: string;
}

export interface NewInvoiceResult {
  invoice_address: string;
  invoice: { data: { payment_hash: string } };
}

export interface InvoiceInfo {
  invoice_address: string;
  status: "Open" | "Cancelled" | "Expired" | "Received" | "Paid";
}

export interface ParsedInvoice {
  invoice: { currency: string; amount?: string; data: { payment_hash: string; timestamp: string } };
}

export class FiberClient {
  readonly url: string;
  readonly name: string;
  private id = 0;

  constructor(url: string, name: string) {
    this.url = url;
    this.name = name;
  }

  async call<T>(method: string, params: Record<string, unknown> = {}, timeoutMs = 15_000): Promise<T> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params: [params] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new FiberRpcError(`${this.name} ${method}: HTTP ${res.status}`);
    const body = (await res.json()) as { result?: T; error?: { message: string; code: number } };
    if (body.error) throw new FiberRpcError(`${this.name} ${method}: ${body.error.message}`, body.error.code);
    return body.result as T;
  }

  nodeInfo() {
    return this.call<NodeInfo>("node_info");
  }

  async listChannels(pubkey?: string): Promise<Channel[]> {
    const r = await this.call<{ channels: Channel[] }>("list_channels", pubkey ? { pubkey } : {});
    return r.channels;
  }

  async listPeers(): Promise<{ pubkey: string; address: string }[]> {
    const r = await this.call<{ peers: { pubkey: string; address: string }[] }>("list_peers");
    return r.peers;
  }

  connectPeer(address: string) {
    return this.call<null>("connect_peer", { address, save: true });
  }

  openChannel(pubkey: string, fundingShannons: number) {
    return this.call<{ temporary_channel_id: string }>("open_channel", {
      pubkey,
      funding_amount: "0x" + BigInt(fundingShannons).toString(16),
      public: false,
    });
  }

  newInvoice(amountShannons: number, description: string, expirySeconds = 3600) {
    return this.call<NewInvoiceResult>("new_invoice", {
      amount: "0x" + BigInt(amountShannons).toString(16),
      currency: "Fibt",
      description,
      expiry: "0x" + expirySeconds.toString(16),
    });
  }

  sendPayment(invoice: string, timeoutSeconds = 30) {
    return this.call<Payment>("send_payment", { invoice, timeout: "0x" + timeoutSeconds.toString(16) });
  }

  getPayment(paymentHash: string) {
    return this.call<Payment>("get_payment", { payment_hash: paymentHash });
  }

  parseInvoice(invoice: string) {
    return this.call<ParsedInvoice>("parse_invoice", { invoice }, 5_000);
  }

  getInvoice(paymentHash: string) {
    return this.call<InvoiceInfo>("get_invoice", { payment_hash: paymentHash });
  }
}

/** Tentacle peer id: base58 of multihash(sha2-256, compressed pubkey). */
export function peerIdFromPubkey(pubkeyHex: string): string {
  const digest = createHash("sha256").update(Buffer.from(pubkeyHex.replace(/^0x/, ""), "hex")).digest();
  const bytes = Buffer.concat([Buffer.from([0x12, 0x20]), digest]);
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt("0x" + bytes.toString("hex"));
  let out = "";
  while (n > 0n) {
    out = alphabet[Number(n % 58n)] + out;
    n /= 58n;
  }
  return out;
}
