// Abuse guards for the public endpoints: signed sandbox run tokens and per-IP rate limits.
import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

function secret(): Buffer {
  const base = process.env.SANDBOX_TOKEN_SECRET ?? process.env.OPS_OWNER_SECRET;
  if (!base) throw new Error("missing token secret");
  return createHash("sha256").update(`frisket/run-token/${base}`).digest();
}

/** Token binding a sandbox run to its desk and commission id. */
export function signRun(desk: string, id: number): string {
  return createHmac("sha256", secret()).update(`${desk}:${id}`).digest("hex");
}

export function verifyRun(desk: string, id: number, token: string | undefined | null): boolean {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return false;
  const a = Buffer.from(signRun(desk, id), "hex");
  const b = Buffer.from(token, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

const buckets = new Map<string, number[]>();
/** Sliding-window limit per key (best effort: per server instance). Returns false when exceeded. */
export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);
  return true;
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
