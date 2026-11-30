// Frisket chain pipeline: server-side wallet, tx build/sign/submit, state reads, event stream.
// Pinned: @tari-project/ootle{,-indexer,-secret-key-wallet}@0.23.0, ootle-wasm{,-bor}@0.57.0.
// Node >= 22 needs NODE_OPTIONS=--experimental-wasm-modules.

import {
  Network,
  OotleWallet,
  TARI_RESOURCE_ADDRESS,
  TransactionBuilder,
  amountLiteral,
  componentAddressLiteral,
  decodeEvent,
  decodeExecuteResult,
  feesCharged,
  estimatedFee,
  iterVaultIdsInState,
  resolveMaxEpoch,
  resourceAddressLiteral,
  sealTransaction,
  signTransaction,
  toHexStr,
  fromHexStr,
  upSubstateValue,
  decodeSubstateValue,
  classifyOutcome,
  type Signer,
} from "@tari-project/ootle";
import { IndexerProvider } from "@tari-project/ootle-indexer";
import { SecretKeyWallet } from "@tari-project/ootle-secret-key-wallet";
import { generateOotleAddress, generateOotleSecretKey, ootlePublicKeyFromSecretKey } from "@tari-project/ootle-wasm";
import * as bor from "@tari-project/ootle-wasm-bor";
import type {
  ExecuteResult,
  InputDeclaration,
  InstructionArg,
  UnsignedTransactionV1,
} from "@tari-project/ootle-ts-bindings";
import { blake2b } from "@noble/hashes/blake2b";
import { readFile } from "node:fs/promises";

export { Network, TARI_RESOURCE_ADDRESS };
export const TARI = 1_000_000n; // µT per TARI

// ---------------------------------------------------------------------------------------------
// Networks
// ---------------------------------------------------------------------------------------------

export type NetName = "esmeralda" | "mainnet";
export const NETS: Record<NetName, { network: Network; indexer: string; addressHrp: string }> = {
  esmeralda: { network: Network.Esmeralda, indexer: "https://ootle-indexer-a.tari.com", addressHrp: "otl_esm" },
  // defaultIndexerUrl() has no MainNet entry: always pass the URL explicitly.
  mainnet: { network: Network.MainNet, indexer: "https://indexer-a.ootle.tari.com", addressHrp: "otl" },
};

export function netFromEnv(): NetName {
  const n = (process.env.OOTLE_NETWORK ?? "mainnet").toLowerCase();
  if (n !== "esmeralda" && n !== "mainnet") throw new Error(`OOTLE_NETWORK must be esmeralda|mainnet, got ${n}`);
  return n;
}

export async function connect(net: NetName = netFromEnv()): Promise<IndexerProvider> {
  const { indexer, network } = NETS[net];
  return IndexerProvider.connect({ url: process.env.OOTLE_INDEXER_URL ?? indexer, network, defaultTransactionTimeoutMs: 120_000 });
}

export function indexerUrl(net: NetName = netFromEnv()): string {
  return (process.env.OOTLE_INDEXER_URL ?? NETS[net].indexer).replace(/\/$/, "");
}

// ---------------------------------------------------------------------------------------------
// Wallets
// ---------------------------------------------------------------------------------------------

export interface ServerWallet {
  /** Signer for txs. Holds the owner (spend) secret and the view secret in memory. */
  signer: SecretKeyWallet;
  /** Multi-signer wrapper (needed by the stealth authorizer). */
  wallet: OotleWallet;
  ownerPublicKeyHex: string;
  viewPublicKeyHex: string;
  /** bech32m `otl_esm_1…` / `otl_1…` address (carries owner key + view key). Same keys on every network. */
  address: string;
  /** The built-in Account component for this key. Deterministic; exists once something creates it. */
  account: string;
  network: Network;
}

export interface WalletSecrets {
  ownerSecretHex: string;
  viewSecretHex: string;
}

/** Fresh random owner + view keypair. Persist the returned secrets (only in .env). */
export function makeWallet(net: NetName = netFromEnv()): { secrets: WalletSecrets; wallet: ServerWallet } {
  const sk = generateOotleSecretKey();
  const secrets = { ownerSecretHex: toHexStr(sk.owner_key), viewSecretHex: toHexStr(sk.view_key) };
  return { secrets, wallet: loadWallet(secrets, net) };
}

export function loadWallet(secrets: WalletSecrets, net: NetName = netFromEnv()): ServerWallet {
  const network = NETS[net].network;
  const owner = fromHexStr(secrets.ownerSecretHex);
  const view = fromHexStr(secrets.viewSecretHex);
  const pk = ootlePublicKeyFromSecretKey(owner, view);
  const signer = SecretKeyWallet.fromKeypair(owner, pk.owner_key, network, view);
  const address = generateOotleAddress(pk.owner_key, pk.view_key, network);
  const ownerPublicKeyHex = toHexStr(pk.owner_key);
  const wallet = new OotleWallet().registerKeyProvider(address, signer).setDefaultSigner(address);
  return {
    signer,
    wallet,
    ownerPublicKeyHex,
    viewPublicKeyHex: toHexStr(pk.view_key),
    address,
    account: deriveAccountAddress(ownerPublicKeyHex),
    network,
  };
}

/** Load wallet `<PREFIX>_OWNER_SECRET` / `<PREFIX>_VIEW_SECRET` from process.env. */
export function walletFromEnv(prefix: string, net: NetName = netFromEnv()): ServerWallet {
  const ownerSecretHex = process.env[`${prefix}_OWNER_SECRET`];
  const viewSecretHex = process.env[`${prefix}_VIEW_SECRET`];
  if (!ownerSecretHex || !viewSecretHex) throw new Error(`${prefix}_OWNER_SECRET / ${prefix}_VIEW_SECRET missing in .env`);
  return loadWallet({ ownerSecretHex, viewSecretHex }, net);
}

/**
 * Account component address for an owner public key, exactly as the engine derives it
 * (tari_engine_types::component::derive_component_address_from_public_key with the Account
 * template address [0;32]): Blake2b-256 over the tari_crypto domain tag
 * "com.tari.ootle.engine.v0.ComponentAddress" (u64-LE length prefixed), then borsh(template
 * address) = 32 raw bytes, then borsh(&[u8]) of the key = u32-LE length (32) + 32 bytes.
 * Verified against live Esmeralda accounts.
 */
export function deriveAccountAddress(ownerPublicKeyHex: string): string {
  const label = new TextEncoder().encode("com.tari.ootle.engine.v0.ComponentAddress");
  const len = new Uint8Array(8);
  new DataView(len.buffer).setBigUint64(0, BigInt(label.length), true);
  const h = blake2b.create({ dkLen: 32 });
  h.update(len);
  h.update(label);
  h.update(new Uint8Array(32)); // ACCOUNT_TEMPLATE_ADDRESS
  h.update(new Uint8Array([32, 0, 0, 0])); // borsh slice length
  h.update(fromHexStr(ownerPublicKeyHex));
  return "component_" + toHexStr(h.digest());
}

// ---------------------------------------------------------------------------------------------
// State reads
// ---------------------------------------------------------------------------------------------

/**
 * Lossless JSON.parse: integers beyond 2^53 become bigint (the SDK's own decoders JSON.parse the
 * wasm output and silently round u64/u128 values such as large amounts or timestamps).
 */
export function parseExact(json: string): any {
  return (JSON.parse as any)(json, (_k: string, v: any, ctx?: { source?: string }) =>
    typeof v === "number" && !Number.isSafeInteger(v) && ctx?.source && /^-?\d+$/.test(ctx.source) ? BigInt(ctx.source) : v,
  );
}

/** Exact decoders over @tari-project/ootle-wasm-bor (base64 CBOR as served by the indexer). */
export const decodeExact = {
  substate: (b64: string) => parseExact(bor.decodeSubstateValue(b64)),
  event: (b64: string) => parseExact(bor.decodeEvent(b64)),
  executeResult: (b64: string) => parseExact(bor.decodeExecuteResult(b64)),
  receipt: (b64: string) => parseExact(bor.decodeTransactionReceipt(b64)),
};

/** Decoded substate value (JSON) or null if the substate does not exist. */
export async function getSubstateJson(provider: IndexerProvider, id: string): Promise<any | null> {
  try {
    const r = await provider.getSubstate(id);
    const up: any = (r.state as any).up;
    return up ? decodeExact.substate(up.substate) : null;
  } catch (e: any) {
    if (e?.name === "SubstateNotFoundError" || /not found|404/i.test(String(e?.message))) return null;
    throw e;
  }
}

/**
 * Turn the engine's `{"@cbor": …}` sentinels (tags, maps with non-text keys, bytes) into plain
 * JSON: tagged addresses become "component_…"/"vault_…"/"resource_…" strings, maps become
 * arrays of [k, v] pairs (or objects when every key is a string/number), bytes become hex.
 */
const TAG_PREFIX: Record<number, string> = {
  128: "component_",
  129: "metadata",
  130: "nft_",
  131: "resource_",
  132: "vault_",
  136: "tombstone_",
  138: "vnfp_",
  141: "utxo_",
};
export function plain(v: any): any {
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") {
    if (v["@cbor"] === "bytes") return v.hex;
    if (v["@cbor"] === "tag") {
      const inner = plain(v.value);
      const p = TAG_PREFIX[v.tag];
      return p && typeof inner === "string" && p.endsWith("_") ? p + inner : { tag: v.tag, value: inner };
    }
    if (v["@cbor"] === "map") {
      const entries = (v.entries as any[]).map(([k, val]) => [plain(k), plain(val)]);
      return entries.every(([k]) => typeof k === "string" || typeof k === "number")
        ? Object.fromEntries(entries)
        : entries;
    }
    const out: any = {};
    for (const [k, val] of Object.entries(v)) out[k] = plain(val);
    return out;
  }
  return v;
}

export interface ComponentState {
  address: string;
  version: number;
  templateAddress: string;
  ownerRule: unknown;
  /** Struct fields in declaration order (minicbor encodes a struct as an array). */
  fields: any[];
  raw: any;
  vaultIds: string[];
}

export async function getComponentState(provider: IndexerProvider, component: string): Promise<ComponentState | null> {
  const r = await provider.getSubstate(component).catch(() => null);
  if (!r) return null;
  const up: any = (r.state as any).up;
  const v: any = up ? decodeExact.substate(up.substate) : null;
  if (!v || !("Component" in v)) throw new Error(`${component} is not a component`);
  const state = v.Component.body.state;
  return {
    address: component,
    version: r.version,
    templateAddress: v.Component.header.template_address,
    ownerRule: v.Component.header.owner_rule,
    fields: plain(state),
    raw: state,
    vaultIds: Array.from(iterVaultIdsInState(state)).map((h) => (h.startsWith("vault_") ? h : `vault_${h}`)),
  };
}

/** Revealed balance of one vault (µT for TARI). Stealth/confidential vaults: revealed part only. */
export async function getVaultBalance(provider: IndexerProvider, vaultId: string): Promise<{ resource: string; amount: bigint } | null> {
  const v: any = await getSubstateJson(provider, vaultId);
  if (!v) return null;
  const c = v.Vault.resource_container;
  const arm = c.Fungible ?? c.Stealth ?? c.Confidential ?? c.NonFungible;
  const amount = arm.amount ?? arm.revealed_amount ?? (arm.token_ids ? arm.token_ids.length : 0);
  return { resource: arm.address, amount: BigInt(amount) };
}

/** Revealed (public) balances of an account. `exists=false` => account component not created yet. */
export async function balance(provider: IndexerProvider, account: string): Promise<{ exists: boolean; balances: Record<string, bigint>; vaults: string[] }> {
  const s = await getComponentState(provider, account);
  if (!s) return { exists: false, balances: {}, vaults: [] };
  const balances: Record<string, bigint> = {};
  for (const vid of s.vaultIds) {
    const b = await getVaultBalance(provider, vid);
    if (b) balances[b.resource] = (balances[b.resource] ?? 0n) + b.amount;
  }
  return { exists: true, balances, vaults: s.vaultIds };
}

export async function fundCheck(provider: IndexerProvider, w: ServerWallet, minMicroTari = 0n) {
  const b = await balance(provider, w.account);
  const tari = b.balances[TARI_RESOURCE_ADDRESS] ?? 0n;
  return { ...b, tari, ok: b.exists && tari >= minMicroTari };
}

// ---------------------------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------------------------

/** Inputs the engine needs for every component the tx touches: the component + all its vaults. */
export async function inputsFor(provider: IndexerProvider, components: string[]): Promise<InputDeclaration[]> {
  const out: InputDeclaration[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      out.push({ substate_id: id, version: null, is_write: true });
    }
  };
  for (const c of components) {
    const s = await getComponentState(provider, c);
    if (!s) continue; // not created yet (e.g. a CreateAccount in the same tx)
    add(c);
    s.vaultIds.forEach(add);
  }
  return out;
}

export interface TxOptions {
  /** Max fee in µT (pay_fee on the fee payer's account). Default 0.05 TARI. */
  maxFee?: bigint;
  /** Account paying the fee. Default: the first signer's account. */
  feeFrom?: string;
  /** Components whose substates (and vaults) must be declared as inputs. */
  touch?: string[];
  /** Extra raw inputs. */
  inputs?: InputDeclaration[];
  /** Validity window in epochs (default 10). */
  leadEpochs?: number;
  /** Run on /transactions/dry-run instead of submitting. */
  dryRun?: boolean;
  /** Nonce (distinguishes otherwise-identical txs). Default: Date.now(). */
  nonce?: bigint;
  /** Fee instructions builder override (e.g. create-account-then-pay). */
  feeBuilder?: (b: TransactionBuilder) => TransactionBuilder;
}

export interface TxOutcome {
  transactionId: string;
  outcome: "Commit" | "FeeIntentCommit" | "Reject" | "DryRunAccept" | "DryRunReject";
  reason?: string;
  /** µT actually charged (sum of the cost breakdown). */
  feeCharged?: bigint;
  /** Fee to submit at, from a dry run (charged + allowance). */
  feeEstimate?: bigint;
  events: Array<{ topic: string; payload: Record<string, string>; substate_id: string | null; template_address: string }>;
  upSubstates: string[];
  returnValues?: unknown;
  execute: ExecuteResult | null;
}

function summarise(transactionId: string, er: ExecuteResult | null, base: Partial<TxOutcome>): TxOutcome {
  const fin: any = er?.finalize;
  const res = fin?.result ?? {};
  const diff = res.Accept ?? (res.AcceptFeeRejectRest ? res.AcceptFeeRejectRest[0] : null);
  return {
    transactionId,
    outcome: base.outcome!,
    reason: base.reason ?? (res.Reject ? JSON.stringify(res.Reject) : res.AcceptFeeRejectRest ? JSON.stringify(res.AcceptFeeRejectRest[1]) : undefined),
    feeCharged: fin?.fee_receipt ? feesCharged(fin.fee_receipt) : undefined,
    feeEstimate: fin?.fee_receipt ? estimatedFee(fin.fee_receipt) : undefined,
    events: (fin?.events ?? []).map((e: any) => ({
      topic: e.topic,
      payload: e.payload,
      substate_id: e.substate_id ?? null,
      template_address: e.template_address,
    })),
    upSubstates: (diff?.up_substates ?? []).map((u: any) => u[0]),
    execute: er,
  };
}

/** Build → sign → submit (or dry-run) → wait for finalization. Throws only on transport errors. */
export async function buildAndSubmit(
  provider: IndexerProvider,
  signers: ServerWallet[],
  build: (b: TransactionBuilder) => TransactionBuilder,
  opts: TxOptions = {},
): Promise<TxOutcome> {
  const payer = opts.feeFrom ?? signers[0].account;
  const maxFee = opts.maxFee ?? 50_000n;
  let b = TransactionBuilder.new(provider.network(), await resolveMaxEpoch(provider, opts.leadEpochs ?? 10)).withNonce(
    opts.nonce ?? BigInt(Date.now()),
  );
  b = opts.feeBuilder ? b.withFeeInstructionsBuilder(opts.feeBuilder) : b.feeTransactionPayFromComponent(payer, maxFee);
  b = build(b);
  const inputs = [...(await inputsFor(provider, [payer, ...(opts.touch ?? [])])), ...(opts.inputs ?? [])];
  if (inputs.length) b = b.withInputs(inputs);
  const unsigned = b.buildUnsignedTransaction();
  return submitUnsigned(provider, signers.map((s) => s.signer), unsigned, opts.dryRun ?? false);
}

export async function submitUnsigned(
  provider: IndexerProvider,
  signers: Signer[],
  unsigned: UnsignedTransactionV1,
  dryRun = false,
): Promise<TxOutcome> {
  const tx: UnsignedTransactionV1 = { ...unsigned, dry_run: dryRun };
  const signed = await signTransaction(signers, tx);
  const envelope = sealTransaction(signed);
  if (dryRun) {
    // ootle.ts sendDryRun posts to /transactions, which the indexer refuses for dry runs.
    const res = await fetch(`${indexerUrl()}/transactions/dry-run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction: envelope }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`dry-run HTTP ${res.status}: ${text}`);
    const j = JSON.parse(text);
    const er = decodeExact.executeResult(j.result);
    const r: any = er.finalize.result;
    return summarise(j.transaction_id, er, { outcome: "Accept" in r ? "DryRunAccept" : "DryRunReject" });
  }
  const { transaction_id } = await provider.submitTransaction(envelope);
  const final = await waitFinal(provider, transaction_id);
  return final;
}

/** Poll the indexer until the tx is finalized/rejected (SSE watcher is optional; REST is robust). */
export async function waitFinal(provider: IndexerProvider, txId: string, timeoutMs = 180_000): Promise<TxOutcome> {
  const t0 = Date.now();
  let delay = 800;
  while (Date.now() - t0 < timeoutMs) {
    const r = await provider.getTransactionResult(txId).catch(() => null);
    if (r && r.result !== "Pending") {
      const res: any = r.result;
      if ("Rejected" in res) return summarise(txId, null, { outcome: "Reject", reason: res.Rejected.details });
      const fin = res.Finalized;
      const er = fin.execution_result ? decodeExact.executeResult(fin.execution_result) : null;
      const cls = classifyOutcome(r.result);
      return summarise(txId, er, {
        outcome: (cls?.outcome as any) ?? (("Commit" in fin.final_decision || fin.final_decision === "Commit") ? "Commit" : "Reject"),
        reason: cls?.reason ?? fin.abort_details ?? undefined,
      });
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 4000);
  }
  throw new Error(`timeout waiting for ${txId}`);
}

// ---------------------------------------------------------------------------------------------
// High-level helpers
// ---------------------------------------------------------------------------------------------

/** Call a method with literal args. Touches the component (and its vaults) as inputs. */
export async function callMethod(
  provider: IndexerProvider,
  w: ServerWallet,
  component: string,
  method: string,
  args: InstructionArg[],
  opts: TxOptions = {},
): Promise<TxOutcome> {
  return buildAndSubmit(provider, [w], (b) => b.callMethod({ componentAddress: component, methodName: method }, args), {
    ...opts,
    touch: [component, ...(opts.touch ?? [])],
  });
}

/** Instructions: account.withdraw(TARI, amount) → workspace var. Public (revealed) balance only. */
export function withdrawTariToBucket(b: TransactionBuilder, account: string, amount: bigint, varName = "bucket"): TransactionBuilder {
  return b
    .callMethod({ componentAddress: account, methodName: "withdraw" }, [
      resourceAddressLiteral(TARI_RESOURCE_ADDRESS),
      amountLiteral(amount),
    ])
    .saveVar(varName);
}

/** Withdraw `amount` TARI from the wallet's account and pass the bucket as the FIRST arg of `method`. */
export async function callWithBucket(
  provider: IndexerProvider,
  w: ServerWallet,
  component: string,
  method: string,
  amount: bigint,
  extraArgs: InstructionArg[] = [],
  opts: TxOptions = {},
): Promise<TxOutcome> {
  return buildAndSubmit(
    provider,
    [w],
    (b) =>
      withdrawTariToBucket(b, w.account, amount, "bucket").callMethod(
        { componentAddress: component, methodName: method },
        [{ Workspace: "bucket" }, ...extraArgs] as any,
      ),
    { ...opts, touch: [component, ...(opts.touch ?? [])] },
  );
}

/** Call a template function (constructor) and return the new component address from the diff. */
export async function callFunction(
  provider: IndexerProvider,
  w: ServerWallet,
  templateAddress: string,
  fn: string,
  args: InstructionArg[],
  opts: TxOptions = {},
): Promise<TxOutcome & { component?: string }> {
  const tpl = templateAddress.replace(/^template_/, "");
  const out = await buildAndSubmit(provider, [w], (b) => b.callFunction({ templateAddress: tpl, functionName: fn }, args), opts);
  const component = out.upSubstates.find((s) => s.startsWith("component_") && s !== w.account);
  return { ...out, component };
}

/** Publish a compiled template wasm. Returns the template address from the receipt diff. */
export async function publishTemplate(
  provider: IndexerProvider,
  w: ServerWallet,
  wasmPath: string,
  opts: TxOptions = {},
): Promise<TxOutcome & { templateAddress?: string; wasmBytes: number }> {
  const wasm = await readFile(wasmPath);
  const out = await buildAndSubmit(provider, [w], (b) => b.publishTemplate(wasm.toString("base64")), {
    maxFee: 3n * TARI,
    ...opts,
  });
  const templateAddress = out.upSubstates.find((s) => s.startsWith("template_"));
  return { ...out, templateAddress, wasmBytes: wasm.length };
}

/** Create the account component for `w` (paid by `payer`, who must already have funds). */
export async function createAccountFor(provider: IndexerProvider, payer: ServerWallet, w: ServerWallet, opts: TxOptions = {}) {
  return buildAndSubmit(provider, [payer], (b) => b.createAccount(w.ownerPublicKeyHex), opts);
}

/** Public transfer of TARI to an account; creates the destination account in the same tx if missing. */
export async function transferTari(provider: IndexerProvider, from: ServerWallet, toOwnerPublicKeyHex: string, amount: bigint, opts: TxOptions = {}) {
  const to = deriveAccountAddress(toOwnerPublicKeyHex);
  const exists = (await getComponentState(provider, to)) !== null;
  return buildAndSubmit(
    provider,
    [from],
    (b) => {
      const b2 = withdrawTariToBucket(b, from.account, amount, "xfer");
      return exists
        ? b2.callMethod({ componentAddress: to, methodName: "deposit" }, [{ Workspace: "xfer" }] as any)
        : b2.createAccount(toOwnerPublicKeyHex, "xfer");
    },
    { ...opts, touch: [to, ...(opts.touch ?? [])] },
  );
}

// ---------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------

export interface TemplateEvent {
  id: string | null;
  type: string;
  transactionId: string;
  topic: string;
  substateId: string | null;
  templateAddress: string;
  payload: Record<string, string>;
}

/**
 * Live template events from `GET /transactions/events/stream?template_address=<hex>` (SSE).
 * Each SSE message: `event: <topic>`, `id: <n>`, `data: {transaction_id, event: <base64 CBOR Event>}`.
 * Pass `afterId` to resume. Stops when `signal` aborts.
 */
export async function* streamEvents(
  templateAddress: string,
  signal: AbortSignal,
  opts: { afterId?: string | number; topic?: string; substateId?: string; net?: NetName } = {},
): AsyncGenerator<TemplateEvent> {
  const q = new URLSearchParams({ template_address: templateAddress.replace(/^template_/, "") });
  if (opts.afterId !== undefined) q.set("after_id", String(opts.afterId));
  if (opts.topic) q.set("topic", opts.topic);
  if (opts.substateId) q.set("substate_id", opts.substateId);
  const url = `${indexerUrl(opts.net)}/transactions/events/stream?${q}`;
  // Own SSE reader (openEventStream from ootle-indexer drops the `id:` line we need to resume).
  const res = await fetch(url, { headers: { Accept: "text/event-stream" }, signal });
  if (!res.ok || !res.body) throw new Error(`event stream HTTP ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let cur: { type: string; id: string | null; data: string } = { type: "message", id: null, data: "" };
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf(String.fromCharCode(10))) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, "");
      buf = buf.slice(nl + 1);
      if (line === "") {
        if (cur.data) {
          const d = JSON.parse(cur.data);
          const e: any = decodeExact.event(d.event);
          yield {
            id: cur.id,
            type: cur.type,
            transactionId: d.transaction_id,
            topic: e.topic,
            substateId: e.substate_id ?? null,
            templateAddress: e.template_address,
            payload: e.payload,
          };
        }
        cur = { type: "message", id: null, data: "" };
      } else if (line.startsWith("event:")) cur.type = line.slice(6).trim();
      else if (line.startsWith("id:")) cur.id = line.slice(3).trim();
      else if (line.startsWith("data:")) cur.data += line.slice(5).trim();
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Arg encoding helpers (CBOR-hex literals, same bytes Sapient expects in `{ Literal: hex }`)
// ---------------------------------------------------------------------------------------------

export { amountLiteral, componentAddressLiteral, resourceAddressLiteral, toHexStr, fromHexStr, decodeSubstateValue };

export function fmtTari(micro: bigint | undefined): string {
  if (micro === undefined) return "?";
  const s = micro.toString().padStart(7, "0");
  return `${s.slice(0, -6)}.${s.slice(-6)} TARI (${micro} µT)`;
}

/** JSON.stringify that survives bigint. */
export function j(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);
}
