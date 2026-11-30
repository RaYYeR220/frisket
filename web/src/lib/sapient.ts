"use client";
// Thin client for the Sapient wallet's injected provider (window.tari).
// Flow for every write: our server builds the request params (/api/sapient/build), the wallet shows
// its approval popup, we poll until the user decides, then submit.

import type { SapientBuildRequest } from "./api-types";

interface TariProvider {
  isTariWallet?: boolean;
  request(args: { method: string; params?: unknown }): Promise<any>;
}

declare global {
  interface Window {
    tari?: TariProvider;
  }
}

export class WalletError extends Error {}

export async function provider(timeoutMs = 2500): Promise<TariProvider> {
  if (typeof window === "undefined") throw new WalletError("No browser");
  if (window.tari?.isTariWallet) return window.tari;
  return new Promise((resolve, reject) => {
    const done = () => (window.tari ? resolve(window.tari) : reject(new WalletError("Sapient wallet not found")));
    window.addEventListener("tari#initialized", done, { once: true });
    setTimeout(done, timeoutMs);
  });
}

export async function hasWallet(): Promise<boolean> {
  try {
    await provider(1200);
    return true;
  } catch {
    return false;
  }
}

export interface Connection {
  account: string; // component_…
  address: string; // otl_…
  publicKey: string; // owner public key hex
}

/** Connects, makes sure the wallet is on mainnet, and resolves the owner key for this account. */
export async function connect(): Promise<Connection> {
  const tari = await provider();
  const [account] = (await tari.request({ method: "tari_requestAccounts" })) as string[];
  if (!account) throw new WalletError("No account was shared");
  if ((await tari.request({ method: "tari_getNetwork" })) !== "mainnet") {
    await tari.request({ method: "tari_switchNetwork", params: { network: "mainnet" } });
  }
  const address = (await tari.request({ method: "tari_getWalletAddress" })) as string;
  const who = await fetch("/api/sapient/whoami", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address }),
  }).then((r) => r.json());
  if (who.error) throw new WalletError(who.error);
  return { account, address, publicKey: who.publicKey };
}

export type RequestStatus = "pending" | "approved" | "submitting" | "submitted" | "rejected" | "failed";

export interface SendResult {
  status: RequestStatus;
  result?: any;
  error?: string;
  transactionId?: string;
}

function findTxId(v: any): string | undefined {
  if (!v || typeof v !== "object") return typeof v === "string" && /^[0-9a-f]{64}$/.test(v) ? v : undefined;
  for (const k of ["transactionId", "transaction_id", "txId", "tx_id", "id"]) if (typeof v[k] === "string") return v[k];
  for (const x of Object.values(v)) {
    const hit = findTxId(x);
    if (hit) return hit;
  }
  return undefined;
}

/** Builds the request on our server, asks the wallet to approve it, then submits it. */
export async function send(req: SapientBuildRequest, onStatus?: (s: RequestStatus) => void): Promise<SendResult> {
  const built = await fetch("/api/sapient/build", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  }).then((r) => r.json());
  if (built.error) throw new WalletError(built.error);

  const tari = await provider();
  const { requestId } = await tari.request({ method: "tari_createTransactionRequest", params: built.params });
  onStatus?.("pending");
  let summary: any;
  for (;;) {
    summary = await tari.request({ method: "tari_getTransactionRequest", params: { requestId } });
    if (summary.status !== "pending") break;
    await new Promise((r) => setTimeout(r, 900));
  }
  if (summary.status === "rejected" || summary.status === "failed") return { status: summary.status, error: summary.error };
  onStatus?.("submitting");
  const result = await tari.request({ method: "tari_submitTransactionRequest", params: { requestId } });
  onStatus?.("submitted");
  return { status: "submitted", result, transactionId: findTxId(result) };
}
