# Review Frisket in five minutes

1. **Play a commission on mainnet (2 minutes, no wallet).** Open [frisket.vercel.app/try](https://frisket.vercel.app/try). You are the client on the left and the artist on the right. Pay, approve the sketch, accept the masked final, then press **Try a wrong key**: the chain refuses it. Press **Claim**: the artist is paid and the client's screen decrypts the full-resolution final with the key that the payment revealed. Every row in the receipt rail links to the explorer.
2. **See the contract on mainnet.** Template `FrisketDesk`: [`template_70b6ed6e…a23415`](https://explorer.tari.mw/template/70b6ed6e648bfbbf3aa562341cef9693bec9c36493fa8cf1d9b1ec15e4a23415), [publish transaction](https://explorer.tari.mw/tx/87dba0401c39449f29bafd4c578e0844003bc9f33511fbdbcd21b028eaf501cc).
3. **Check the key-for-payment rule yourself.** `cd web && pnpm i && pnpm verify` reads the demo desks from the public indexer and, for every completed commission, checks `sha256(key_half) == key_hash` and that the escrow was paid out in full. No keys needed.
4. **Read the rule in the code.** `template/src/lib.rs`, `fn claim`: the payout and the key publication happen in the same call, after the hash check.
5. **Run the tests.** `sh scripts/test-template.sh` (Docker): 22 tests covering the full lifecycle, roles, refunds after a missed deadline, revisions, arbiter splits, the stale-dispute timeout and the wrong-key refusal.

Receipts of the first mainnet commission, kept because the public indexer prunes transactions after about 16 hours: [`proof/mainnet.json`](proof/mainnet.json). What is and isn't claimed: [`CLAIMS.md`](CLAIMS.md).
