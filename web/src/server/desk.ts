// FrisketDesk: argument encoding, state decoding and server-signed calls.

import {
  TARI_RESOURCE_ADDRESS,
  amountLiteral,
  boolLiteral,
  bytesLiteral,
  componentAddressLiteral,
  intLiteral,
  noneLiteral,
  publicKeyLiteral,
  resourceAddressLiteral,
} from "@tari-project/ootle";
import type { InstructionArg } from "@tari-project/ootle-ts-bindings";
import type { IndexerProvider } from "@tari-project/ootle-indexer";
import type { CommissionView, DeskStats, DeskView, Status, TxView } from "@/lib/api-types";
import {
  buildAndSubmit,
  fromHexStr,
  getComponentState,
  getVaultBalance,
  netFromEnv,
  withdrawTariToBucket,
  type ServerWallet,
  type TxOptions,
  type TxOutcome,
} from "./chain";

export const TEMPLATE =
  process.env.FRISKET_TEMPLATE ?? "template_70b6ed6e648bfbbf3aa562341cef9693bec9c36493fa8cf1d9b1ec15e4a23415";
export const EXPLORER = process.env.FRISKET_EXPLORER ?? "https://explorer.tari.mw";
export const TARI = TARI_RESOURCE_ADDRESS;

// ---------------------------------------------------------------------------------------------
// Argument encoding (the same CBOR-hex literals Sapient expects as { Literal: hex })
// ---------------------------------------------------------------------------------------------

const hash = (hex: string): InstructionArg => bytesLiteral(fromHexStr(hex));
const pk = (hex: string): InstructionArg => publicKeyLiteral(fromHexStr(hex));
const u64 = (n: number | bigint | string): InstructionArg => intLiteral(BigInt(n));
const comp = (a: string): InstructionArg => componentAddressLiteral(a as any);
function opt<T>(v: T | null | undefined, f: (x: T) => InstructionArg): InstructionArg {
  return v === null || v === undefined || v === "" ? noneLiteral() : f(v);
}

export const ZERO_HASH = "00".repeat(32);

export const encode = {
  open_desk: (a: { payout: string; resource?: string; arbiter?: string | null; platform?: string | null; platformBps?: number; sheet?: string }) => [
    comp(a.payout),
    resourceAddressLiteral((a.resource ?? TARI) as any),
    opt(a.arbiter, pk),
    opt(a.platform, comp),
    u64(a.platformBps ?? 0),
    hash(a.sheet ?? ZERO_HASH),
  ],
  quote: (a: { client?: string | null; price: string | bigint; sketchBps: number; deliverWithin: number; reviewEpochs: number; revisions: number; brief: string }) => [
    opt(a.client, pk),
    amountLiteral(BigInt(a.price)),
    u64(a.sketchBps),
    u64(a.deliverWithin),
    u64(a.reviewEpochs),
    u64(a.revisions),
    hash(a.brief),
  ],
  /** `fund` takes the payment bucket as its last argument; callers append it. */
  fund: (a: { id: number; client: string; clientAccount: string }) => [u64(a.id), pk(a.client), comp(a.clientAccount)],
  submit_sketch: (a: { id: number; preview: string }) => [u64(a.id), hash(a.preview)],
  approve_sketch: (a: { id: number }) => [u64(a.id)],
  request_revision: (a: { id: number; note?: string }) => [u64(a.id), hash(a.note ?? ZERO_HASH)],
  submit_final: (a: { id: number; preview: string; cipher: string; keyHash: string }) => [u64(a.id), hash(a.preview), hash(a.cipher), hash(a.keyHash)],
  accept: (a: { id: number }) => [u64(a.id)],
  claim: (a: { id: number; keyHalf: string }) => [u64(a.id), hash(a.keyHalf)],
  dispute: (a: { id: number; reason?: string }) => [u64(a.id), hash(a.reason ?? ZERO_HASH)],
  resolve: (a: { id: number; artistBps: number; keyHalf?: string | null }) => [u64(a.id), u64(a.artistBps), opt(a.keyHalf, hash)],
  settle_stale_dispute: (a: { id: number }) => [u64(a.id)],
  refund: (a: { id: number }) => [u64(a.id)],
  cancel: (a: { id: number }) => [u64(a.id)],
  set_open: (a: { open: boolean }) => [boolLiteral(a.open)],
  set_sheet: (a: { sheet: string }) => [hash(a.sheet)],
  /** `tip` takes the bucket as its last argument; callers append it. */
  tip: (a: { id: number }) => [u64(a.id)],
};

export type DeskMethod = keyof typeof encode;

// ---------------------------------------------------------------------------------------------
// State decoding
// ---------------------------------------------------------------------------------------------

const STATUSES: Status[] = [
  "Quoted",
  "Funded",
  "SketchSubmitted",
  "SketchApproved",
  "FinalSubmitted",
  "Accepted",
  "Completed",
  "Refunded",
  "Cancelled",
  "Disputed",
  "Resolved",
];

function decodeStatus(v: any): Status {
  if (typeof v === "number" || typeof v === "bigint") return STATUSES[Number(v)];
  if (Array.isArray(v)) return decodeStatus(v[0]);
  if (typeof v === "string") return (STATUSES.includes(v as Status) ? v : STATUSES[Number(v)]) as Status;
  if (v && typeof v === "object") return decodeStatus(Object.keys(v)[0]);
  throw new Error(`unknown status encoding ${JSON.stringify(v)}`);
}

const str = (v: any) => (v === null || v === undefined ? "0" : typeof v === "object" && "value" in v ? String(v.value) : String(v));
const num = (v: any) => Number(v ?? 0);
const hex = (v: any): string | null => (v === null || v === undefined ? null : typeof v === "string" ? v.replace(/^0x/, "") : null);

function decodeCommission(id: number, f: any[], balances: Map<string, bigint>): CommissionView {
  const vault = String(f[9]);
  return {
    id,
    client: hex(f[0]),
    clientAccount: f[1] ?? null,
    price: str(f[2]),
    sketchBps: num(f[3]),
    deliverWithin: num(f[4]),
    reviewEpochs: num(f[5]),
    revisionsLeft: num(f[6]),
    brief: hex(f[7]) ?? ZERO_HASH,
    status: decodeStatus(f[8]),
    escrow: { vault, balance: String(balances.get(vault) ?? 0n) },
    fundedAt: num(f[10]),
    deliverBy: num(f[11]),
    submittedAt: num(f[12]),
    sketchPreview: hex(f[13]),
    finalPreview: hex(f[14]),
    finalCipher: hex(f[15]),
    keyHash: hex(f[16]),
    keyHalf: hex(f[17]),
    paidToArtist: str(f[18]),
    returnedToClient: str(f[19]),
    disputeReason: hex(f[20]),
    disputedAt: num(f[21]),
  };
}

function decodeStats(s: any[]): DeskStats {
  return {
    quoted: num(s[0]),
    funded: num(s[1]),
    completed: num(s[2]),
    refunded: num(s[3]),
    cancelled: num(s[4]),
    disputed: num(s[5]),
    resolved: num(s[6]),
    revisions: num(s[7]),
    paidToArtist: str(s[8]),
    returnedToClients: str(s[9]),
    tips: str(s[10]),
  };
}

/** Reads a desk. `only` limits which commissions get their vault balance fetched. */
export async function readDesk(provider: IndexerProvider, address: string, only?: number[]): Promise<DeskView | null> {
  const s = await getComponentState(provider, address);
  if (!s) return null;
  const f = s.fields;
  const map = f[9] ?? {};
  const entries: [number, any[]][] = Array.isArray(map) ? map.map(([k, v]: any) => [Number(k), v]) : Object.entries(map).map(([k, v]) => [Number(k), v as any[]]);
  const wanted = entries.filter(([id]) => !only || only.includes(id));
  const balances = new Map<string, bigint>();
  await Promise.all(
    wanted.map(async ([, c]) => {
      const vault = String(c[9]);
      const b = await getVaultBalance(provider, vault).catch(() => null);
      balances.set(vault, b?.amount ?? 0n);
    }),
  );
  const epoch = Number(await provider.getCurrentEpoch().catch(() => 0));
  return {
    address,
    template: s.templateAddress.startsWith("template_") ? s.templateAddress : `template_${s.templateAddress}`,
    network: netFromEnv(),
    artist: hex(f[0]) ?? "",
    payout: f[1],
    resource: f[2],
    arbiter: hex(f[3]),
    platform: f[4] ?? null,
    platformBps: num(f[5]),
    sheet: hex(f[6]) ?? ZERO_HASH,
    open: Boolean(f[7]),
    nextId: num(f[8]),
    commissions: wanted.map(([id, c]) => decodeCommission(id, c, balances)).sort((a, b) => b.id - a.id),
    stats: decodeStats(f[10] ?? []),
    epoch,
  };
}

// ---------------------------------------------------------------------------------------------
// Server-signed calls (used by the sandbox). Fees are paid by `sponsor`.
// ---------------------------------------------------------------------------------------------

export interface CallCtx {
  provider: IndexerProvider;
  sponsor: ServerWallet;
  /** Accounts the call may pay out to (artist payout, client refund account, platform). */
  touch?: string[];
}

function opts(ctx: CallCtx, desk: string | null, extra: TxOptions = {}): TxOptions {
  return {
    feeFrom: ctx.sponsor.account,
    maxFee: 100_000n,
    touch: [...(desk ? [desk] : []), ...(ctx.touch ?? [])],
    ...extra,
  };
}

/** Opens a desk signed by `artist`; returns the outcome with the new component address. */
export async function openDesk(ctx: CallCtx, artist: ServerWallet, a: Parameters<typeof encode.open_desk>[0]) {
  const out = await buildAndSubmit(
    ctx.provider,
    [artist, ctx.sponsor],
    (b) => b.callFunction({ templateAddress: TEMPLATE.replace(/^template_/, ""), functionName: "new" } as any, encode.open_desk(a)),
    opts(ctx, null, { maxFee: 200_000n, touch: [a.payout, ...(a.platform ? [a.platform] : []), ...(ctx.touch ?? [])] }),
  );
  const component = out.upSubstates.find((s) => s.startsWith("component_") && s !== artist.account && s !== ctx.sponsor.account);
  return { ...out, component };
}

export async function call(ctx: CallCtx, signer: ServerWallet, desk: string, method: Exclude<DeskMethod, "open_desk" | "fund" | "tip">, args: any) {
  const encoded = (encode as any)[method](args) as InstructionArg[];
  return buildAndSubmit(
    ctx.provider,
    [signer, ctx.sponsor],
    (b) => b.callMethod({ componentAddress: desk, methodName: method }, encoded),
    opts(ctx, desk),
  );
}

/** Client pays `amount` µT from their own account into the commission. */
export async function fund(ctx: CallCtx, client: ServerWallet, desk: string, id: number, amount: bigint) {
  return buildAndSubmit(
    ctx.provider,
    [client, ctx.sponsor],
    (b) =>
      withdrawTariToBucket(b, client.account, amount, "payment").callMethod({ componentAddress: desk, methodName: "fund" }, [
        ...encode.fund({ id, client: client.ownerPublicKeyHex, clientAccount: client.account }),
        { Workspace: "payment" },
      ] as any),
    opts(ctx, desk, { touch: [desk, client.account, ...(ctx.touch ?? [])] }),
  );
}

export function txView(method: string, signer: TxView["signer"], out: TxOutcome): TxView {
  return {
    method,
    txId: out.transactionId,
    // FeeIntentCommit = the fee was taken but the call itself was refused: show it as a rejection.
    outcome: out.outcome === "FeeIntentCommit" ? "Reject" : out.outcome,
    reason: out.outcome === "Commit" ? undefined : cleanReason(out.reason),
    fee: String(out.feeCharged ?? 0n),
    explorer: `${EXPLORER}/tx/${out.transactionId}`,
    at: new Date().toISOString(),
    signer,
  };
}

/** Pulls the template's panic message out of the engine's rejection JSON. */
export function cleanReason(reason?: string): string | undefined {
  if (!reason) return reason;
  const known = [
    "key does not match the committed hash",
    "final is not accepted yet",
    "only the client can do this",
    "only the artist can do this",
    "the artist still has time",
    "payment must equal the quoted price",
    "this quote is for another client",
    "commission is not awaiting payment",
    "review window has closed",
    "no revisions left",
  ];
  const hit = known.find((k) => reason.includes(k));
  if (hit) return hit;
  const m = reason.match(/panicked[^"]*?:\s*([^"\\]+)/i) ?? reason.match(/Panic[^"]*?"([^"]+)"/);
  return (m?.[1] ?? reason).slice(0, 240);
}
