// Stores sealed finals. The bytes are encrypted in the browser before they are uploaded.
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";

const MAX = 12 * 1024 * 1024;

export async function POST(req: Request) {
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length) return NextResponse.json({ error: "empty body" }, { status: 400 });
  if (buf.length > MAX) return NextResponse.json({ error: "file too large (12 MB max)" }, { status: 413 });
  const sha256 = createHash("sha256").update(buf).digest("hex");
  try {
    const blob = await put(`sealed/${sha256}.bin`, buf, {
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
