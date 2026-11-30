// Stores sealed finals. The bytes are encrypted in the browser before they are uploaded, and an
// upload must belong to a commission that exists on chain and is still waiting for its final:
// either a sandbox run (signed run token) or a real desk + commission id.
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { readDesk } from "@/server/desk";
import { allow, clientIp, verifyRun } from "@/server/guard";
import { chain } from "@/server/wallets";

const MAX = 8 * 1024 * 1024;
const WAITING_FOR_FINAL = new Set(["Funded", "SketchApproved", "SketchSubmitted"]);

export async function POST(req: Request) {
  const ip = clientIp(req);
  if (!allow(`files:${ip}`, 20, 3_600_000)) return NextResponse.json({ error: "too many uploads this hour" }, { status: 429 });

  const desk = req.headers.get("x-frisket-desk") ?? "";
  const id = Number(req.headers.get("x-frisket-commission"));
  if (!/^component_[0-9a-f]{64}$/.test(desk) || !Number.isInteger(id) || id < 0)
    return NextResponse.json({ error: "x-frisket-desk and x-frisket-commission headers are required" }, { status: 400 });

  const token = req.headers.get("x-frisket-token");
  if (!verifyRun(desk, id, token)) {
    // Not a sandbox run: the commission must exist on chain and still be waiting for its final.
    const view = await readDesk(await chain(), desk, [id]).catch(() => null);
    const c = view?.commissions.find((x) => x.id === id);
    if (!c || !WAITING_FOR_FINAL.has(c.status))
      return NextResponse.json({ error: "no commission on chain is waiting for a final here" }, { status: 403 });
  }

  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return NextResponse.json({ error: "empty body" }, { status: 400 });
  if (buf.length > MAX) return NextResponse.json({ error: "file too large (8 MB max)" }, { status: 413 });
  const sha256 = createHash("sha256").update(buf).digest("hex");
  try {
    const blob = await put(`sealed/${desk.slice(10, 26)}/${id}/${sha256}.bin`, buf, {
      access: "public",
      contentType: "application/octet-stream",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return NextResponse.json({ url: blob.url, sha256, bytes: buf.length });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
