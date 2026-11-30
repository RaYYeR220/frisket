// Sets up the "Try both sides" sandbox on mainnet: per slot an artist wallet with an open desk and a
// funded client wallet. Secrets are appended to web/.env.local; fees and float come from the ops wallet.
//   OOTLE_NETWORK=mainnet npx tsx scripts/sandbox-setup.ts <slots> <clientFloatTari>
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { connect, createAccountFor, fmtTari, fundCheck, getComponentState, loadWallet, makeWallet, transferTari, TARI } from "../src/server/chain";
import { openDesk } from "../src/server/desk";

const ENV = new URL("../.env.local", import.meta.url);
const read = () => (existsSync(ENV) ? Object.fromEntries(readFileSync(ENV, "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {}) as Record<string, string>;
const slots = Number(process.argv[2] ?? 3);
const float = BigInt(process.argv[3] ?? 3) * TARI;

let env = read();
const p = await connect();
const ops = loadWallet({ ownerSecretHex: env.OPS_OWNER_SECRET, viewSecretHex: env.OPS_VIEW_SECRET });
console.log(`ops ${ops.account} ${fmtTari((await fundCheck(p, ops)).tari)}`);

for (let i = 0; i < slots; i++) {
  for (const role of ["ARTIST", "CLIENT"]) {
    const k = `SANDBOX_${i}_${role}`;
    if (!env[`${k}_OWNER`]) {
      const { secrets } = makeWallet();
      appendFileSync(ENV, `${k}_OWNER=${secrets.ownerSecretHex}\n${k}_VIEW=${secrets.viewSecretHex}\n`);
    }
  }
  env = read();
  const artist = loadWallet({ ownerSecretHex: env[`SANDBOX_${i}_ARTIST_OWNER`], viewSecretHex: env[`SANDBOX_${i}_ARTIST_VIEW`] });
  const client = loadWallet({ ownerSecretHex: env[`SANDBOX_${i}_CLIENT_OWNER`], viewSecretHex: env[`SANDBOX_${i}_CLIENT_VIEW`] });

  if (!(await getComponentState(p, artist.account))) {
    const r = await createAccountFor(p, ops, artist, { feeFrom: ops.account });
    console.log(`slot ${i} artist account: ${r.outcome} ${r.transactionId}`);
  }
  const c = await fundCheck(p, client);
  if (c.tari < float) {
    const r = await transferTari(p, ops, client.ownerPublicKeyHex, float - c.tari);
    console.log(`slot ${i} client float: ${r.outcome} ${r.transactionId} ${r.reason ?? ""}`);
  }
  if (!env[`SANDBOX_${i}_DESK`]) {
    const r = await openDesk({ provider: p, sponsor: ops }, artist, { payout: artist.account, arbiter: ops.ownerPublicKeyHex });
    console.log(`slot ${i} desk: ${r.outcome} ${r.transactionId} ${r.component} ${r.reason ?? ""}`);
    if (r.outcome === "Commit" && r.component) appendFileSync(ENV, `SANDBOX_${i}_DESK=${r.component}\n`);
  }
  env = read();
  console.log(`slot ${i}: artist ${artist.account} client ${client.account} desk ${env[`SANDBOX_${i}_DESK`]}`);
}
