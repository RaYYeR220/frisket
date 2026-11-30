// Resolves a Sapient wallet address (otl_…) to its owner public key and account component.
import { NextResponse } from "next/server";
import { parseOotleAddress } from "@tari-project/ootle-wasm";
import { deriveAccountAddress, toHexStr } from "@/server/chain";

export async function POST(req: Request) {
  try {
    const { address } = (await req.json()) as { address?: string };
    if (!address || !/^otl_[a-z0-9_]+$/.test(address)) return NextResponse.json({ error: "otl_ address required" }, { status: 400 });
    const parsed = parseOotleAddress(address);
    const publicKey = toHexStr(parsed.owner_key);
    return NextResponse.json({ publicKey, account: deriveAccountAddress(publicKey), network: parsed.network === 0 ? "mainnet" : "testnet" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
