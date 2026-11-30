// Transaction outcome as the indexer reports it: used after a wallet submits, e.g. to find the
// component a `FrisketDesk::new` call created.
import { NextResponse } from "next/server";
import { waitFinal } from "@/server/chain";
import { cleanReason } from "@/server/desk";
import { chain } from "@/server/wallets";

export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{64}$/.test(id)) return NextResponse.json({ error: "bad transaction id" }, { status: 400 });
  try {
    const out = await waitFinal(await chain(), id, 45_000);
    return NextResponse.json({
      txId: id,
      outcome: out.outcome === "FeeIntentCommit" ? "Reject" : out.outcome,
      reason: cleanReason(out.reason),
      fee: String(out.feeCharged ?? 0n),
      components: out.upSubstates.filter((s) => s.startsWith("component_")),
      events: out.events.map((e) => ({ topic: e.topic, payload: e.payload })),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 504 });
  }
}
