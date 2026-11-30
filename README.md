# Frisket

**Commissions that can't be charged back — and can't be ghosted.**

![A full commission played on mainnet in Try both sides: pay, sketch, masked final, a wrong key refused by the chain, then the claim that pays the artist and unmasks the art](docs/try.gif)

A card payment or a PayPal "goods and services" payment can be pulled back for up to **180 days** after the art was delivered. A settled Frisket commission can't: the final file unmasks for the client in the same transaction that pays the artist, on [Tari Ootle](https://ootle.tari.com) mainnet.

- **Live:** https://frisket.vercel.app · **demo, no wallet needed:** [frisket.vercel.app/try](https://frisket.vercel.app/try) plays a whole commission on mainnet. You act as client and artist at once; every button is a real transaction, and the wrong-key attempt is refused by the chain.
- **Contract:** `FrisketDesk`, published on mainnet as [`template_70b6ed6e…a23415`](https://explorer.tari.mw/template/70b6ed6e648bfbbf3aa562341cef9693bec9c36493fa8cf1d9b1ec15e4a23415) ([publish tx](https://explorer.tari.mw/tx/87dba0401c39449f29bafd4c578e0844003bc9f33511fbdbcd21b028eaf501cc)).
- **Check it yourself in ten seconds:** `cd web && pnpm i && pnpm verify` reads the desks straight from the public indexer and checks every completed commission (no keys needed).

## Why

Independent artists who take commissions (character art, ref sheets, emotes, VTuber assets) get paid through PayPal, Stripe or Ko-fi. Three things go wrong again and again:

1. **The art is delivered, then the payment is reversed.** Chargebacks and "item not as described" claims land weeks later; the artist loses the money, the art, and pays a dispute fee.
2. **The artist takes the money and disappears.** Clients pay up front with no recourse.
3. **The payment processor decides who may sell what.** Adult and furry artists are routinely refused or frozen.

Frisket replaces the trust in the middle with a desk on Tari Ootle that holds the money and enforces the terms both sides agreed to.

## How it works

Each artist opens a **desk** (one `FrisketDesk` component). A commission on it moves like this:

| Step | Who | Call | What the contract enforces |
|---|---|---|---|
| Quote | artist | `quote` | price, sketch share (≤90%), delivery window, review window, revisions — for one client or an open slot |
| Pay | client | `fund` | exactly the quoted price goes into the commission's own vault |
| Sketch | artist | `submit_sketch` | commits a hash of the preview |
| Approve | client, or anyone after the review window | `approve_sketch` | releases the sketch share to the artist |
| Final | artist | `submit_final` | commits hashes of the preview, the **encrypted** file, and `sha256(key_half)` |
| Accept | client, or automatically after the review window | `accept` | — |
| **Unmask & pay** | artist | `claim(key_half)` | refuses unless `sha256(key_half)` matches the commitment; pays the rest to the artist and publishes `key_half` **in the same transaction** |

The client decrypts the final in the browser with `key_half` (read from chain state) plus a secret the two of them share off-chain. The artist can't be paid without revealing the key; the client can't get the key without the payment being made.

Side paths, each with a deadline so nothing can sit locked forever:

- **Missed deadline:** after `deliver_by`, anyone can trigger `refund`; the rest goes back to the client.
- **Revisions:** the client spends one of the agreed revisions during a review window; the artist gets more time.
- **Disputes:** during a review window the client can `dispute`; the desk's arbiter splits the escrow (and can release the key). If the arbiter stays silent for 2,160 epochs, anyone can settle it 50/50.
- **Cancel:** the artist can step back at any time before completion; the client gets everything left in escrow.
- **Tips** go straight to the artist.

Every desk keeps public counters (quoted, funded, completed, refunded, disputed…) that make up a reputation nobody can edit.

## Architecture

```
 browser ──────────────► Next.js (Vercel) ───────────────► Tari Ootle mainnet
   │ encrypt / decrypt      │ /api/sandbox/*  server-signed demo txs     │ FrisketDesk components
   │ (WebCrypto AES-GCM)    │ /api/sapient/build  wallet request params  │ escrow vaults, events
   │                        │ /api/desk/:addr  decoded desk state ◄──────┤ public indexer
   ▼                        │ /api/files  sealed files → Vercel Blob     │
 Sapient wallet ────────────┴──────────── user-signed txs ───────────────┘
```

- `template/`: the Rust/WASM template (`tari_template_lib` 0.42.1) and its test suite.
- `web/src/server/`: transaction building and signing (`@tari-project/ootle` 0.23), desk ABI and state decoding, the sandbox.
- `web/src/lib/crypto.ts`: file sealing, `AES-256-GCM` with key = `HKDF-SHA256(key_half ‖ shared_secret)`.
- `web/src/lib/sapient.ts`: the Sapient wallet flow (create request → approve → submit).
- `proof/mainnet.json`: archived receipts (the public indexer prunes transactions after ~16 h).

Nothing about a commission's money or status lives in a database: the chain is the source of truth. The server stores only sealed (encrypted) files.

## For platforms

Any commission site can open desks for its artists with **its own arbiter key** and a **platform fee capped at 10%** in the contract (`FrisketDesk::new(payout, resource, arbiter, platform, platform_bps, sheet)`). A desk is priced in any fungible resource: TARI today, a stablecoin when one lands on Ootle.

## Run it

```sh
# contract tests (Linux container; the engine JIT does not build on Windows)
sh scripts/test-template.sh            # 22 tests

# web app
cd web && pnpm i
pnpm verify                            # read-only mainnet check, no keys
pnpm dev                               # http://localhost:3000
```

The sandbox needs server keys in `web/.env.local` (`OPS_*`, `SANDBOX_<n>_*`); `pnpm sandbox:setup` creates them, funds the demo clients and opens the demo desks.

## Honest limits

- **Escrowed amounts are visible on chain.** Paying into a vault reveals the amount. Finals are encrypted in the browser before upload; the server only ever stores ciphertext. Briefs are kept off chain (the chain holds their hash).
- **The arbiter is a key the desk names.** On the demo desks it is Frisket's own key.
- **Keep the order link.** The shared secret travels in its `#fragment`; without it the final can't be decrypted, even after the key is revealed.
- **The sandbox is sponsored.** Demo transactions are signed by our demo wallets and their fees are paid by our ops wallet, with rate limits.
- **Not audited.** 22 tests cover the lifecycle, roles, refunds, disputes and the key check; there has been no external audit.

## License

MIT
