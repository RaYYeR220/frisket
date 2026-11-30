import { NextResponse } from "next/server";
import { readDesk } from "@/server/desk";
import { chain } from "@/server/wallets";

export async function GET(_req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!/^component_[0-9a-f]{64}$/.test(address)) return NextResponse.json({ error: "bad address" }, { status: 400 });
  try {
    const desk = await readDesk(await chain(), address);
    if (!desk) return NextResponse.json({ error: "desk not found" }, { status: 404 });
    return NextResponse.json(desk, { headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
