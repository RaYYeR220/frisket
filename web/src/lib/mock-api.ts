// In-memory stand-in for the Frisket API (NEXT_PUBLIC_FRISKET_MOCK=1). It follows the
// FrisketDesk template's rules and messages, so the UI can be built and walked end to end
// without touching mainnet. Nothing here is real: tx ids are random and link nowhere.

import type {
  CommissionView,
  DeskView,
  SandboxAction,
  SandboxStartResponse,
  SandboxStepRequest,
  SandboxStepResponse,
  TxView,
  UploadResponse,
} from "./api-types";
import type { FrisketApi } from "./client";
import { ApiError } from "./client";
import { fromHex, sha256, toHex } from "./crypto";
import { explorerTx, TEMPLATE_ADDRESS } from "./site";

const PRICE = 100_000; // µT = 0.10 TARI
const SKETCH_BPS = 3000;
const START_BALANCE = 25_000_000; // µT

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (n: number) => toHex(crypto.getRandomValues(new Uint8Array(n)));
const delay = () => sleep(900 + Math.random() * 900);
const fee = () => 1_800 + Math.floor(Math.random() * 900);

interface MockRun {
  run: SandboxStartResponse;
  c: CommissionView;
  balances: { artist: number; client: number; escrow: number };
  epoch: number;
}

const runs = new Map<string, MockRun>();
const DESK = `component_${hex(32)}`;
const ARTIST = { account: `component_${hex(32)}`, publicKey: hex(32) };
const CLIENT = { account: `component_${hex(32)}`, publicKey: hex(32) };
let nextId = 3;

function tx(method: string, signer: TxView["signer"], ok: boolean, reason?: string): TxView {
  const id = hex(32);
  return {
    method,
    txId: id,
    outcome: ok ? "Commit" : "Reject",
    reason: ok ? undefined : reason,
    fee: String(fee()),
    explorer: explorerTx(id),
    at: new Date().toISOString(),
    signer,
  };
}

const SIGNER: Record<SandboxAction, TxView["signer"]> = {
  fund: "client",
  submit_sketch: "artist",
  approve_sketch: "client",
  request_revision: "client",
  submit_final: "artist",
  accept: "client",
  wrong_key: "artist",
  claim: "artist",
};

function chargeFee(m: MockRun, t: TxView) {
  if (t.signer === "artist") m.balances.artist -= Number(t.fee);
  if (t.signer === "client") m.balances.client -= Number(t.fee);
}

function view(m: MockRun): CommissionView {
  return { ...m.c, escrow: { ...m.c.escrow, balance: String(m.balances.escrow) } };
}

/** Applies one action; returns the engine's refusal text, or null when it commits. */
function apply(m: MockRun, req: SandboxStepRequest): Promise<string | null> | string | null {
  const c = m.c;
  m.epoch += 1;
  switch (req.action) {
    case "fund":
      if (c.status !== "Quoted") return "commission is not awaiting payment";
      m.balances.client -= PRICE;
      m.balances.escrow += PRICE;
      c.status = "Funded";
      c.client = CLIENT.publicKey;
      c.clientAccount = CLIENT.account;
      c.fundedAt = m.epoch;
      c.deliverBy = m.epoch + c.deliverWithin;
      return null;
    case "submit_sketch":
      if (c.status !== "Funded") return "sketch can only follow funding";
      if (!req.previewHash) return "missing preview hash";
      c.status = "SketchSubmitted";
      c.sketchPreview = req.previewHash;
      c.submittedAt = m.epoch;
      return null;
    case "approve_sketch": {
      if (c.status !== "SketchSubmitted") return "no sketch awaiting approval";
      const part = Math.floor((PRICE * c.sketchBps) / 10_000);
      m.balances.escrow -= part;
      m.balances.artist += part;
      c.paidToArtist = String(Number(c.paidToArtist) + part);
      c.status = "SketchApproved";
      return null;
    }
    case "request_revision":
      if (c.status !== "SketchSubmitted" && c.status !== "FinalSubmitted") return "nothing to revise";
      if (c.revisionsLeft <= 0) return "no revisions left";
      c.revisionsLeft -= 1;
      c.status = c.status === "SketchSubmitted" || c.sketchBps === 0 ? "Funded" : "SketchApproved";
      if (c.status === "Funded") c.sketchPreview = null;
      c.finalPreview = null;
      c.finalCipher = null;
      c.keyHash = null;
      return null;
    case "submit_final":
      if (!(c.status === "SketchApproved" || (c.sketchBps === 0 && c.status === "Funded")))
        return "final can only follow funding (or an approved sketch)";
      if (!req.previewHash || !req.cipherHash || !req.keyHash) return "missing hashes";
      c.status = "FinalSubmitted";
      c.finalPreview = req.previewHash;
      c.finalCipher = req.cipherHash;
      c.keyHash = req.keyHash;
      c.submittedAt = m.epoch;
      return null;
    case "accept":
      if (c.status !== "FinalSubmitted") return "no final awaiting acceptance";
      c.status = "Accepted";
      return null;
    case "wrong_key":
      if (c.status !== "Accepted") return "final is not accepted yet";
      return "key does not match the committed hash";
    case "claim":
      if (c.status !== "Accepted") return "final is not accepted yet";
      if (!req.keyHalf) return "missing key half";
      return sha256(fromHex(req.keyHalf)).then((h) => {
        if (h !== c.keyHash) return "key does not match the committed hash";
        const rest = m.balances.escrow;
        m.balances.escrow = 0;
        m.balances.artist += rest;
        c.paidToArtist = String(Number(c.paidToArtist) + rest);
        c.keyHalf = req.keyHalf!;
        c.status = "Completed";
        return null;
      });
  }
}

export const mockApi: FrisketApi = {
  async desk(address) {
    await sleep(300);
    const commissions = [...runs.values()].filter((m) => m.run.desk === address).map(view);
    const done = commissions.filter((c) => c.status === "Completed");
    const d: DeskView = {
      address,
      template: TEMPLATE_ADDRESS,
      network: "mainnet",
      artist: ARTIST.publicKey,
      payout: ARTIST.account,
      resource: "resource_01010101010101010101010101010101010101010101010101010101",
      arbiter: null,
      platform: null,
      platformBps: 0,
      sheet: hex(32),
      open: true,
      nextId,
      commissions,
      stats: {
        quoted: commissions.length,
        funded: commissions.filter((c) => c.status !== "Quoted").length,
        completed: done.length,
        refunded: 0,
        cancelled: 0,
        disputed: 0,
        resolved: 0,
        revisions: 0,
        paidToArtist: String(done.reduce((s, c) => s + Number(c.paidToArtist), 0)),
        returnedToClients: "0",
        tips: "0",
      },
      epoch: 41_200,
    };
    return d;
  },

  async sandboxStart() {
    await delay();
    if (runs.size >= 12) throw new ApiError(429, "The demo wallets are busy with other visitors. Try again in a minute.", 60);
    const id = nextId++;
    const runId = hex(8);
    const quote = tx("quote", "artist", true);
    const c: CommissionView = {
      id,
      client: CLIENT.publicKey,
      clientAccount: null,
      price: String(PRICE),
      sketchBps: SKETCH_BPS,
      deliverWithin: 520,
      reviewEpochs: 75,
      revisionsLeft: 1,
      brief: hex(32),
      status: "Quoted",
      escrow: { vault: `vault_${hex(32)}`, balance: "0" },
      fundedAt: 0,
      deliverBy: 0,
      submittedAt: 0,
      sketchPreview: null,
      finalPreview: null,
      finalCipher: null,
      keyHash: null,
      keyHalf: null,
      paidToArtist: "0",
      returnedToClient: "0",
      disputeReason: null,
      disputedAt: 0,
    };
    const run: SandboxStartResponse = {
      runId,
      token: hex(16),
      desk: DESK,
      commissionId: id,
      price: String(PRICE),
      artist: ARTIST,
      client: CLIENT,
      art: { sketch: "/art/sketch.svg", preview: "/art/preview.png", final: "/art/final.png" },
      txs: [quote],
      commission: c,
    };
    const m: MockRun = { run, c, balances: { artist: START_BALANCE, client: START_BALANCE, escrow: 0 }, epoch: 41_200 };
    chargeFee(m, quote);
    runs.set(runId, m);
    return { ...run, commission: view(m) };
  },

  async sandboxStep(req) {
    const m = runs.get(req.runId);
    if (!m) throw new ApiError(404, "This demo run has expired. Start a new commission.");
    if (req.token !== m.run.token) throw new ApiError(403, "bad run token");
    await delay();
    const refusal = await apply(m, req);
    const method = req.action === "wrong_key" ? "claim" : req.action;
    const t = tx(method, SIGNER[req.action], refusal === null, refusal ?? undefined);
    chargeFee(m, t);
    return {
      tx: t,
      commission: view(m),
      balances: {
        artist: String(m.balances.artist),
        client: String(m.balances.client),
        escrow: String(m.balances.escrow),
      },
    };
  },

  async upload(bytes, filename, owner) {
    await sleep(500);
    const m = [...runs.values()].find((r) => r.run.desk === owner.desk && r.run.commissionId === owner.commissionId);
    if (!m || m.run.token !== owner.token) throw new ApiError(403, "no commission on chain is waiting for a final here");
    const copy = bytes.slice();
    const url = URL.createObjectURL(new Blob([copy], { type: "application/octet-stream" }));
    void filename;
    return { url, sha256: await sha256(copy), bytes: copy.length };
  },
};
