# Setup receipts

Real Fiber Network testnet payments made while setting up Styca, before any app code ran. Two fnn v0.10.1 nodes on one machine: node A is the employer, node B is the worker.

## How the nodes were set up

1. Downloaded `fnn_v0.10.1-x86_64-linux-portable.tar.gz` and checked the fnn binary sha256: `07774eb9a53ca969fd96440b4a852530ad31039ed536cf5fa63d2f97d3817368` (match).
2. Generated two throwaway testnet keys (never committed) and wrote configs with `scripts/fiber/make-config.sh` (RPC on 127.0.0.1 only, A on 8227, B on 8237).
3. Funded both node addresses with 10,000 testnet CKB each from the Nervos faucet API.
4. `connect_peer` A to B, then `open_channel` from A with 4,000 CKB. Node B auto-accepted and added 100 CKB. The channel reached `ChannelReady` in about 2 minutes.
5. Ran `scripts/fiber/proof-payments.ts`: one invoice payment and one keysend payment.

The funding transaction is committed on CKB testnet in block 0x1657936 (channel cell: 4,100 CKB).

## Receipts

| Item | Value |
| --- | --- |
| Run at (UTC) | 2026-12-18T11:56:51.023Z |
| fnn version | 0.10.1 (d9b6bbd 2026-11-14) |
| Employer node (A) pubkey | `035025afecfd9fa96e27159e7c0e9c5330e6fc1bb5a7f055c3311ccd1d4597b43a` |
| Worker node (B) pubkey | `02b357d231f103c3b0ce6bf8fa5eb204e7661ba52002a77e2c8ba568cd81e78222` |
| Channel id | `0xeee0ebafd8027ad7048a357082ce2c00fa70e8d1f13e3ae57cc09063676d9f19` |
| Funding tx | [`0x8db234f0555fcd3cd0605a236ef97b5a3ea292103e47db3046aac8ccad7e5457`](https://testnet.explorer.nervos.org/transaction/0x8db234f0555fcd3cd0605a236ef97b5a3ea292103e47db3046aac8ccad7e5457) |
| Invoice payment, 1 CKB | `0x706ec31364ebb22811c4eb93b3ff78307a03766ae951d94f7ee7b7e65e0e6ac1` status Success, fee 0 shannons, 76 ms, worker invoice Received |
| Keysend, 0.0001 CKB | `0xa5e68258fc0c1b76a4e151afc449d2328a20387270b79a6bd161aa4faaff2cee` status Success, fee 0 shannons, 30 ms |

The worker node's `get_invoice` for the invoice payment returned `Paid`.

Times above are from `send_payment` to `get_payment` returning `Success`, with both nodes on the same machine. On the hosted service both nodes also share one machine.
