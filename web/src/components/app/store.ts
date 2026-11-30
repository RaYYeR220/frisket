"use client";
// Per-browser memory for the real-wallet pages. Everything here is private to this browser:
// the shared secret of each order, the artist's key halves, the artist's desk list and the
// receipts of transactions signed here. Every access is guarded: storage can be blocked.

import { useSyncExternalStore } from "react";
import type { TxView } from "@/lib/api-types";

// ---- a tiny external store over localStorage, so components re-render when we write ----
const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
}
const cache = new Map<string, { raw: string | null; val: unknown }>();

/** Reads a JSON value from localStorage and re-renders on change. Server render and first paint get `fallback` (keep it a stable constant). */
export function useStored<T>(key: string | null, fallback: T): T {
  const get = (): T => {
    if (!key) return fallback;
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      return fallback;
    }
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.val as T;
    let val: T = fallback;
    try {
      val = raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      val = fallback;
    }
    cache.set(key, { raw, val });
    return val;
  };
  return useSyncExternalStore(subscribe, get, () => fallback);
}

export const NONE: never[] = [];
export const NO_SECRETS: OrderSecrets = {};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    emit();
    return true;
  } catch {
    return false;
  }
}

/** What this browser knows about one commission. `shared` travels in the order link; `keyHalf` never leaves the artist's browser until `claim`. */
export interface OrderSecrets {
  shared?: string; // hex, 32 bytes
  keyHalf?: string; // hex, 32 bytes (artist only)
  keyHash?: string; // sha256(keyHalf), to match against the chain
  brief?: string; // the brief text, whose sha256 is on chain
}

export const orderKey = (desk: string, id: number) => `frisket:${desk}:${id}`;

export function getOrder(desk: string, id: number): OrderSecrets {
  return read<OrderSecrets>(orderKey(desk, id), {});
}

export function putOrder(desk: string, id: number, patch: OrderSecrets): boolean {
  return write(orderKey(desk, id), { ...getOrder(desk, id), ...patch });
}

// ---- the artist's desks, per owner key ----
export const desksKey = (publicKey: string) => `frisket:desks:${publicKey}`;
export const LAST_DESK = "frisket:desk:last";

export function getDesks(publicKey: string): string[] {
  return read<string[]>(desksKey(publicKey), []);
}

export function addDesk(publicKey: string, desk: string): string[] {
  const next = [desk, ...getDesks(publicKey).filter((d) => d !== desk)].slice(0, 12);
  write(desksKey(publicKey), next);
  write("frisket:desk:last", desk);
  return next;
}

export function lastDesk(): string | null {
  return read<string | null>("frisket:desk:last", null);
}

export function setLastDesk(desk: string) {
  write("frisket:desk:last", desk);
}

// ---- receipts of transactions signed in this browser ----
export interface StoredReceipt {
  tx: TxView;
  sentence: string;
  id?: number;
}

export const rcptKey = (scope: string) => `frisket:rcpts:${scope}`;

export function getReceipts(scope: string): StoredReceipt[] {
  return read<StoredReceipt[]>(rcptKey(scope), []);
}

export function addReceipt(scope: string, r: StoredReceipt): StoredReceipt[] {
  const next = [r, ...getReceipts(scope).filter((x) => x.tx.txId !== r.tx.txId)].slice(0, 40);
  write(rcptKey(scope), next);
  return next;
}

// ---- wallet: remember that this site was connected, to reconnect quietly next time ----
export function walletRemembered(): boolean {
  return read<boolean>("frisket:wallet", false);
}
export function rememberWallet(on: boolean) {
  write("frisket:wallet", on);
}
