import { NextResponse } from "next/server";
import type { SandboxStepRequest } from "@/lib/api-types";
import { SandboxError, step } from "@/server/sandbox";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as SandboxStepRequest;
    return NextResponse.json(await step(body));
  } catch (e) {
    const status = e instanceof SandboxError ? e.status : 500;
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}
