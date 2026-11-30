import { NextResponse } from "next/server";
import type { SapientBuildRequest } from "@/lib/api-types";
import { buildSapientRequest } from "@/server/sapient";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as SapientBuildRequest;
    return NextResponse.json({ params: buildSapientRequest(body) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
