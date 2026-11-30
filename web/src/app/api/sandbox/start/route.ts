import { NextResponse } from "next/server";
import { rateLimit, SandboxError, start } from "@/server/sandbox";
import { clientIp } from "@/server/guard";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    rateLimit(clientIp(req));
    return NextResponse.json(await start());
  } catch (e) {
    const status = e instanceof SandboxError ? e.status : 500;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}
