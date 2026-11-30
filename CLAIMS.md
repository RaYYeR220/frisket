# Claims and evidence

Every public statement about Frisket, with how you can check it.

| Claim | Tier | Evidence |
|---|---|---|
| `FrisketDesk` is published on Tari Ootle mainnet | VERIFIED-LIVE | [template](https://explorer.tari.mw/template/70b6ed6e648bfbbf3aa562341cef9693bec9c36493fa8cf1d9b1ec15e4a23415) · [publish tx](https://explorer.tari.mw/tx/87dba0401c39449f29bafd4c578e0844003bc9f33511fbdbcd21b028eaf501cc) · `pnpm verify` |
| The artist is paid only by the transaction that reveals the key half, after a hash check | REPRODUCIBLE | `template/src/lib.rs` `fn claim`; tests `claim_needs_the_committed_key`, `full_commission_pays_artist_and_platform_and_reveals_key`; `pnpm verify` re-checks `sha256(key_half) == key_hash` on every completed mainnet commission |
| A wrong key is refused on mainnet | VERIFIED-LIVE | first commission, tx `25d840fb…` in [`proof/mainnet.json`](proof/mainnet.json): engine outcome `FeeIntentCommit` (fee taken, call refused) with `key does not match the committed hash`; repeat it in `/try` |
| A full commission runs on mainnet in seconds for fractions of a cent | VERIFIED-LIVE | [`proof/mainnet.json`](proof/mainnet.json): 8 transactions, ~1.5 s each, 0.002–0.005 TARI each |
| No funded commission can be locked forever | REPRODUCIBLE | every non-terminal state has a deadline path: `refund`, auto-approval, auto-acceptance, `settle_stale_dispute`; tests `missed_deadline_refunds_the_client_in_full`, `an_unclaimed_final_eventually_refunds`, `a_silent_arbiter_cannot_lock_funds` |
| Platform fees are capped at 10% by the contract | REPRODUCIBLE | `MAX_PLATFORM_BPS` in `template/src/lib.rs`; test `platform_fee_is_capped` |
| Finals are encrypted in the browser; the server stores ciphertext only | REPRODUCIBLE | `web/src/lib/crypto.ts` (AES-256-GCM, HKDF over key half + shared secret); `/api/files` accepts raw bytes and never sees a key |
| The demo needs no wallet and no funds | VERIFIED-LIVE | `/try`; demo wallets sign, our ops wallet sponsors fees (`web/src/server/sandbox.ts`) |

## Modeled, not measured

- "Up to 180 days": the length of PayPal's buyer-protection claim window for goods and services. Card chargeback windows vary by network and issuer.

## Not claimed

- **Private amounts.** Escrowed TARI is revealed while it sits in the vault.
- **Trustless dispute resolution.** Disputes go to the arbiter key the desk names.
- **Proof that the encrypted file contains the agreed art.** The client sees a preview and can request revisions or dispute during the review window; the hash commitments make the delivered bytes tamper-evident, not their content correct.
- **Users.** The mainnet commissions so far are our own demo runs.
- **An audit.** The template has 22 tests and no external review.
