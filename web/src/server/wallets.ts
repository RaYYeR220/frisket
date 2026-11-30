// Server wallets: the ops/sponsor wallet and the sandbox slots, loaded from environment variables.
import "server-only";
import { connect, loadWallet, type ServerWallet } from "./chain";
import type { IndexerProvider } from "@tari-project/ootle-indexer";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

let provider: Promise<IndexerProvider> | null = null;
export function chain(): Promise<IndexerProvider> {
  provider ??= connect();
  return provider;
}

let opsWallet: ServerWallet | null = null;
export function ops(): ServerWallet {
  opsWallet ??= loadWallet({ ownerSecretHex: need("OPS_OWNER_SECRET"), viewSecretHex: need("OPS_VIEW_SECRET") });
  return opsWallet;
}

export interface Slot {
  index: number;
  desk: string;
  artist: ServerWallet;
  client: ServerWallet;
}

const slotCache = new Map<number, Slot>();
export function slotCount(): number {
  let n = 0;
  while (process.env[`SANDBOX_${n}_DESK`]) n++;
  return n;
}

export function slot(index: number): Slot {
  const cached = slotCache.get(index);
  if (cached) return cached;
  const s: Slot = {
    index,
    desk: need(`SANDBOX_${index}_DESK`),
    artist: loadWallet({ ownerSecretHex: need(`SANDBOX_${index}_ARTIST_OWNER`), viewSecretHex: need(`SANDBOX_${index}_ARTIST_VIEW`) }),
    client: loadWallet({ ownerSecretHex: need(`SANDBOX_${index}_CLIENT_OWNER`), viewSecretHex: need(`SANDBOX_${index}_CLIENT_VIEW`) }),
  };
  slotCache.set(index, s);
  return s;
}

export function slotForDesk(desk: string): Slot | null {
  for (let i = 0; i < slotCount(); i++) if (process.env[`SANDBOX_${i}_DESK`] === desk) return slot(i);
  return null;
}
