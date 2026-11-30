// "Try both sides": every step is a real mainnet transaction, signed by the slot's demo artist or
// demo client, with fees sponsored by the ops wallet. State lives on chain; nothing is stored here.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { CommissionView, SandboxAction, SandboxRun, SandboxStepRequest, SandboxStepResponse, Status, TxView } from "@/lib/api-types";
import { fundCheck, transferTari, TARI } from "./chain";
import { call, fund, readDesk, txView, type CallCtx } from "./desk";
import { chain, ops, slot, slotCount, slotForDesk, type Slot } from "./wallets";
import { allow, signRun, verifyRun } from "./guard";

export const PRICE = 100_000n; // 0.1 TARI
const FLOAT_MIN = 500_000n; // top the demo client up below 0.5 TARI
const FLOAT_TOPUP = 2n * TARI;
const OPS_MIN = 5n * TARI; // stop the sandbox before the sponsor runs dry

export class SandboxError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

// Best-effort per-instance rate limits.
export function rateLimit(ip: string) {
  if (!allow(`start:${ip}`, 8, 3_600_000)) throw new SandboxError("You have started 8 demo commissions in the last hour. Try again a little later.", 429);
  if (!allow("start:all", 120, 3_600_000)) throw new SandboxError("The sandbox is busy. Try again in a few minutes.", 429);
}

export function stepLimit(ip: string) {
  if (!allow(`step:${ip}`, 90, 3_600_000)) throw new SandboxError("Too many demo transactions from your address this hour.", 429);
  if (!allow("step:all", 1200, 3_600_000)) throw new SandboxError("The sandbox is busy. Try again in a few minutes.", 429);
}

// Which actions make sense in which on-chain state. Checked before anything is signed, so a
// replayed or out-of-order request costs nothing.
const ALLOWED: Record<SandboxAction, Status[]> = {
  fund: ["Quoted"],
  submit_sketch: ["Funded"],
  approve_sketch: ["SketchSubmitted"],
  request_revision: ["SketchSubmitted", "FinalSubmitted"],
  submit_final: ["SketchApproved"],
  accept: ["FinalSubmitted"],
  wrong_key: ["Accepted"],
  claim: ["Accepted"],
};
const wrongKeyTried = new Set<string>();

let nextSlot = Math.floor(Math.random() * 1000);
function pickSlot(): Slot {
  const n = slotCount();
  if (!n) throw new SandboxError("The sandbox is not configured.", 503);
  return slot(nextSlot++ % n);
}

function ctxFor(s: Slot, provider: Awaited<ReturnType<typeof chain>>): CallCtx {
  return { provider, sponsor: ops(), touch: [s.artist.account, s.client.account] };
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function commission(s: Slot, id: number): Promise<CommissionView> {
  const desk = await readDesk(await chain(), s.desk, [id]);
  const c = desk?.commissions.find((x) => x.id === id);
  if (!c) throw new SandboxError("Commission not found on chain.", 404);
  return c;
}

export async function start(): Promise<SandboxRun> {
  const provider = await chain();
  const sponsor = await fundCheck(provider, ops());
  if (sponsor.tari < OPS_MIN) throw new SandboxError("The demo wallet is out of TARI for today. Read-only views still work.", 503);
  const s = pickSlot();
  const ctx = ctxFor(s, provider);
  const txs: TxView[] = [];

  const client = await fundCheck(provider, s.client);
  if (client.tari < FLOAT_MIN) {
    const top = await transferTari(provider, ops(), s.client.ownerPublicKeyHex, FLOAT_TOPUP);
    if (top.outcome !== "Commit") throw new SandboxError(`Could not top up the demo client: ${top.reason ?? top.outcome}`, 502);
  }

  const before = await readDesk(provider, s.desk, []);
  if (!before) throw new SandboxError("Demo desk not found on chain.", 502);
  const id = before.nextId;
  const out = await call(ctx, s.artist, s.desk, "quote", {
    client: s.client.ownerPublicKeyHex,
    price: PRICE,
    sketchBps: 3000,
    deliverWithin: 72, // ~1 day of mainnet epochs
    reviewEpochs: 3, // ~1 hour on mainnet, so revisions work in the demo; real desks use days
    revisions: 1,
    brief: sha(`Bust, flat colour · demo ${id} · ${Date.now()}`),
  });
  txs.push(txView("quote", "artist", out));
  if (out.outcome !== "Commit") throw new SandboxError(`The quote was rejected: ${txs[0].reason ?? out.outcome}`, 502);

  return {
    runId: `${s.index}-${id}`,
    token: signRun(s.desk, id),
    desk: s.desk,
    commissionId: id,
    price: String(PRICE),
    artist: { account: s.artist.account, publicKey: s.artist.ownerPublicKeyHex },
    client: { account: s.client.account, publicKey: s.client.ownerPublicKeyHex },
    art: { sketch: "/art/sketch.svg", preview: "/art/preview.png", final: "/art/final.png" },
    txs,
    commission: await commission(s, id),
  };
}

const HEX64 = /^[0-9a-f]{64}$/;
function needHash(v: string | undefined, name: string): string {
  const h = (v ?? "").toLowerCase().replace(/^0x/, "");
  if (!HEX64.test(h)) throw new SandboxError(`${name} must be 32 bytes of hex`);
  return h;
}

const SIGNER: Record<SandboxAction, "artist" | "client"> = {
  fund: "client",
  submit_sketch: "artist",
  approve_sketch: "client",
  request_revision: "client",
  submit_final: "artist",
  accept: "client",
  wrong_key: "artist",
  claim: "artist",
};

export async function step(req: SandboxStepRequest): Promise<SandboxStepResponse> {
  const s = slotForDesk(req.desk);
  if (!s) throw new SandboxError("Unknown demo desk.", 404);
  const id = Number(req.commissionId);
  if (!Number.isInteger(id) || id < 0) throw new SandboxError("Bad commission id.");
  if (!verifyRun(s.desk, id, req.token)) throw new SandboxError("This demo run is not yours, or it has expired. Start a new one.", 403);
  const provider = await chain();
  const ctx = ctxFor(s, provider);
  const current = await commission(s, id);
  if (current.client !== s.client.ownerPublicKeyHex) throw new SandboxError("Not a sandbox commission.", 403);

  const signer = SIGNER[req.action];
  if (!signer) throw new SandboxError("Unknown action.");
  if (!ALLOWED[req.action].includes(current.status))
    throw new SandboxError(`"${req.action}" doesn't apply while the commission is ${current.status}.`, 409);
  if (req.action === "wrong_key") {
    const k = `${s.desk}:${id}`;
    if (wrongKeyTried.has(k)) throw new SandboxError("The wrong-key attempt was already made for this run.", 409);
    wrongKeyTried.add(k);
  }
  let out;
  switch (req.action) {
    case "fund":
      out = await fund(ctx, s.client, s.desk, id, BigInt(current.price));
      break;
    case "submit_sketch":
      out = await call(ctx, s.artist, s.desk, "submit_sketch", { id, preview: needHash(req.previewHash, "previewHash") });
      break;
    case "approve_sketch":
      out = await call(ctx, s.client, s.desk, "approve_sketch", { id });
      break;
    case "request_revision":
      out = await call(ctx, s.client, s.desk, "request_revision", { id });
      break;
    case "submit_final":
      out = await call(ctx, s.artist, s.desk, "submit_final", {
        id,
        preview: needHash(req.previewHash, "previewHash"),
        cipher: needHash(req.cipherHash, "cipherHash"),
        keyHash: needHash(req.keyHash, "keyHash"),
      });
      break;
    case "accept":
      out = await call(ctx, s.client, s.desk, "accept", { id });
      break;
    case "wrong_key":
      out = await call(ctx, s.artist, s.desk, "claim", { id, keyHalf: randomBytes(32).toString("hex") });
      break;
    case "claim":
      out = await call(ctx, s.artist, s.desk, "claim", { id, keyHalf: needHash(req.keyHalf, "keyHalf") });
      break;
  }
  const tx = txView(req.action === "wrong_key" ? "claim (wrong key)" : req.action, signer, out!);
  const [c, artist, client] = await Promise.all([commission(s, id), fundCheck(provider, s.artist), fundCheck(provider, s.client)]);
  return {
    tx,
    commission: c,
    balances: { artist: String(artist.tari), client: String(client.tari), escrow: c.escrow.balance },
  };
}
