import { NextResponse } from "next/server";
import { EXPLORER, TEMPLATE } from "@/server/desk";
import { chain, slotCount } from "@/server/wallets";

export async function GET() {
  try {
    const p = await chain();
    const epoch = Number(await p.getCurrentEpoch());
    const desks = Array.from({ length: slotCount() }, (_, i) => process.env[`SANDBOX_${i}_DESK`]);
    return NextResponse.json({ network: process.env.OOTLE_NETWORK ?? "mainnet", epoch, template: TEMPLATE, explorer: EXPLORER, sandboxDesks: desks });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
