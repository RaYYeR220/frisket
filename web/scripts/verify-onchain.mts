// Read-only check of Frisket on Tari Ootle mainnet. No keys needed.
//   pnpm verify            (from web/)        or   pnpm verify <component_desk> ...
// For every desk it prints the reputation counters and, for each completed commission, checks
// that the key half revealed by the paying transaction hashes to the commitment made with the final.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect, indexerUrl } from "../src/server/chain";
import { readDesk, TEMPLATE } from "../src/server/desk";

const proof = JSON.parse(readFileSync(new URL("../../proof/mainnet.json", import.meta.url), "utf8"));
const desks: string[] = process.argv.slice(2).length ? process.argv.slice(2) : proof.sandboxDesks;
const tari = (micro: string | bigint) => (Number(micro) / 1e6).toFixed(6);

const p = await connect("mainnet");
const tpl = TEMPLATE.replace(/^template_/, "");
const res = await fetch(`${indexerUrl("mainnet")}/templates/${tpl}`);
const def: any = res.ok ? await res.json() : null;
console.log(`template ${TEMPLATE}`);
console.log(`  published on mainnet: ${res.ok ? "yes" : `NO (HTTP ${res.status})`}${def?.name ? ` · name ${def.name}` : ""}`);
console.log(`  current epoch: ${await p.getCurrentEpoch()}\n`);

let checked = 0;
let failed = 0;
for (const address of desks) {
  const d = await readDesk(p, address);
  if (!d) {
    console.log(`desk ${address}: not found`);
    failed++;
    continue;
  }
  const s = d.stats;
  console.log(`desk ${address}`);
  console.log(`  template ${d.template === TEMPLATE ? "FrisketDesk ✓" : d.template}`);
  console.log(`  quoted ${s.quoted} · funded ${s.funded} · completed ${s.completed} · refunded ${s.refunded} · disputed ${s.disputed} · paid to artist ${tari(s.paidToArtist)} TARI`);
  for (const c of d.commissions) {
    if (c.status !== "Completed") {
      console.log(`  #${c.id} ${c.status}`);
      continue;
    }
    const ok = !!c.keyHalf && !!c.keyHash && createHash("sha256").update(Buffer.from(c.keyHalf, "hex")).digest("hex") === c.keyHash;
    const paid = c.paidToArtist === c.price && c.escrow.balance === "0";
    checked++;
    if (!ok || !paid) failed++;
    console.log(`  #${c.id} Completed · sha256(key_half) == key_hash: ${ok ? "✓" : "✗"} · artist paid ${tari(c.paidToArtist)}/${tari(c.price)} TARI, escrow empty: ${paid ? "✓" : "✗"}`);
  }
  console.log("");
}
console.log(`${checked} completed commissions checked, ${failed} problems.`);
process.exit(failed ? 1 : 0);
