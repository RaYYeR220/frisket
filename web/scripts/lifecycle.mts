// Runs one full commission on a sandbox desk (mainnet) and prints every receipt.
//   OOTLE_NETWORK=mainnet npx tsx scripts/lifecycle.mts <slot>
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { connect, loadWallet } from "../src/server/chain";
import { call, fund, readDesk, txView } from "../src/server/desk";

const ENV = new URL("../.env.local", import.meta.url);
const env = Object.fromEntries(readFileSync(ENV, "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) as Record<string, string>;
const i = Number(process.argv[2] ?? 0);
const p = await connect();
const ops = loadWallet({ ownerSecretHex: env.OPS_OWNER_SECRET, viewSecretHex: env.OPS_VIEW_SECRET });
const artist = loadWallet({ ownerSecretHex: env[`SANDBOX_${i}_ARTIST_OWNER`], viewSecretHex: env[`SANDBOX_${i}_ARTIST_VIEW`] });
const client = loadWallet({ ownerSecretHex: env[`SANDBOX_${i}_CLIENT_OWNER`], viewSecretHex: env[`SANDBOX_${i}_CLIENT_VIEW`] });
const desk = env[`SANDBOX_${i}_DESK`];
const ctx = { provider: p, sponsor: ops, touch: [artist.account, client.account] };
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const keyHalf = randomBytes(32);
const PRICE = 100_000n;
const log: any[] = [];
async function step(name: string, signer: any, f: () => Promise<any>) {
  const t0 = Date.now();
  const out = await f();
  const v = txView(name, signer, out);
  log.push(v);
  console.log(`${name.padEnd(16)} ${v.outcome.padEnd(15)} ${((Date.now() - t0) / 1000).toFixed(1)}s fee=${v.fee} ${v.txId} ${v.reason ?? ""}`);
  return out;
}
const before = await readDesk(p, desk);
const id = before!.nextId;
console.log(`desk ${desk} next id ${id} epoch ${before!.epoch}`);
await step("quote", "artist", () => call(ctx, artist, desk, "quote", { client: client.ownerPublicKeyHex, price: PRICE, sketchBps: 3000, deliverWithin: 72, reviewEpochs: 0, revisions: 1, brief: sha(Buffer.from("Bust, flat colour")) }));
await step("fund", "client", () => fund(ctx, client, desk, id, PRICE));
await step("submit_sketch", "artist", () => call(ctx, artist, desk, "submit_sketch", { id, preview: sha(Buffer.from("sketch")) }));
await step("approve_sketch", "client", () => call(ctx, client, desk, "approve_sketch", { id }));
await step("submit_final", "artist", () => call(ctx, artist, desk, "submit_final", { id, preview: sha(Buffer.from("preview")), cipher: sha(Buffer.from("cipher")), keyHash: sha(keyHalf) }));
await step("accept", "client", () => call(ctx, client, desk, "accept", { id }));
await step("wrong_key", "artist", () => call(ctx, artist, desk, "claim", { id, keyHalf: randomBytes(32).toString("hex") }));
await step("claim", "artist", () => call(ctx, artist, desk, "claim", { id, keyHalf: keyHalf.toString("hex") }));
const after = await readDesk(p, desk, [id]);
console.log(JSON.stringify(after!.commissions[0], null, 0));
console.log("stats", JSON.stringify(after!.stats));
console.log("keyHalf matches:", after!.commissions[0].keyHalf === keyHalf.toString("hex"));
appendFileSync(new URL("../../../tari-ootle-mvp-nov/secrets/mainnet-deploys.log", import.meta.url), JSON.stringify({ at: new Date().toISOString(), kind: "lifecycle", desk, id, log }) + "\n");
