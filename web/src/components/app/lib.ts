// Small helpers shared by the studio, the order room and the public desk.

import type { CommissionView, DeskView, Status } from "@/lib/api-types";
import { EPOCH_MINUTES, epochsToWords, tari } from "@/lib/format";

/** Frisket's mediation key: the default arbiter for desks opened from the studio. */
export const FRISKET_ARBITER = "fad6c6db9a93344899172c592af841ab6fd9ddf15cbe555e18d441e885b82e10";

export const SAPIENT_INSTALL = "https://chromewebstore.google.com/detail/tari-ootle-wallet/demkeckolenopkgnfbnpflkpbbdhpgkl";

export const DESK_RE = /^component_[0-9a-f]{64}$/;

export const daysToEpochs = (days: number) => Math.max(1, Math.round((days * 24 * 60) / EPOCH_MINUTES));

/** "25.5" TARI → "25500000" µT; null when it is not a positive amount with ≤ 6 decimals. */
export function toMicro(input: string): string | null {
  const s = input.trim();
  if (!/^\d+(\.\d{0,6})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  const v = BigInt(w) * BigInt(1_000_000) + BigInt((f + "000000").slice(0, 6));
  return v > BigInt(0) ? v.toString() : null;
}

/** µT share of a price at `bps`. */
export function share(price: string, bps: number): string {
  return ((BigInt(price) * BigInt(bps)) / BigInt(10_000)).toString();
}

export const T = (micro: string | bigint) => `${tari(micro)} TARI`;

/** "in about 5 h" / "about 2 days ago", relative to the desk's current epoch. */
export function relEpoch(target: number, now: number): string {
  const d = target - now;
  if (d === 0) return "this epoch";
  return d > 0 ? `in about ${epochsToWords(d)}` : `about ${epochsToWords(-d)} ago`;
}

/** Last epoch of a review window (submitted_at + review_epochs is the first epoch after it). */
export const reviewEnds = (c: CommissionView) => c.submittedAt + c.reviewEpochs;
export const inReview = (c: CommissionView, epoch: number) => epoch < reviewEnds(c);

/** When the client may take the escrow back (the contract's `refund` guard), or null if never. */
export function refundAfter(c: CommissionView): number | null {
  switch (c.status) {
    case "Funded":
    case "SketchApproved":
      return c.deliverBy;
    case "FinalSubmitted":
    case "Accepted":
      return Math.max(c.submittedAt + c.reviewEpochs + c.deliverWithin, c.deliverBy);
    default:
      return null;
  }
}
export function canRefund(c: CommissionView, epoch: number): boolean {
  const after = refundAfter(c);
  return after !== null && epoch > after;
}

export const OPEN: Status[] = ["Quoted", "Funded", "SketchSubmitted", "SketchApproved", "FinalSubmitted", "Accepted", "Disputed"];
export const isLive = (c: CommissionView) => OPEN.includes(c.status);

export async function readDesk(address: string, signal?: AbortSignal): Promise<DeskView> {
  let res: Response;
  try {
    res = await fetch(`/api/desk/${encodeURIComponent(address)}`, { cache: "no-store", signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Error("Can't reach Frisket's server. Check your connection and try again.");
  }
  if (res.status === 404) throw new Error("No desk lives at this address on mainnet.");
  if (res.status === 400) throw new Error("That is not a component address.");
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ? `The indexer answered: ${body.error}` : `The server answered ${res.status}.`);
  return body as DeskView;
}

/** Sniffs the type of a decrypted file from its first bytes. */
export function sniff(b: Uint8Array): { mime: string; ext: string; image: boolean } {
  const h = (n: number) => Array.from(b.slice(0, n), (x) => x.toString(16).padStart(2, "0")).join("");
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (h(8) === "89504e470d0a1a0a") return { mime: "image/png", ext: "png", image: true };
  if (h(3) === "ffd8ff") return { mime: "image/jpeg", ext: "jpg", image: true };
  if (ascii(0, 4) === "GIF8") return { mime: "image/gif", ext: "gif", image: true };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp", image: true };
  if (ascii(4, 12) === "ftypavif") return { mime: "image/avif", ext: "avif", image: true };
  // SVG can carry script: never render it inline or serve it from our origin; offer it as a download only.
  if (ascii(0, 5) === "<?xml" || ascii(0, 4) === "<svg") return { mime: "application/octet-stream", ext: "svg", image: false };
  if (ascii(0, 4) === "%PDF") return { mime: "application/pdf", ext: "pdf", image: false };
  if (ascii(0, 4) === "8BPS") return { mime: "image/vnd.adobe.photoshop", ext: "psd", image: false };
  if (h(4) === "504b0304") return { mime: "application/zip", ext: "zip", image: false };
  return { mime: "application/octet-stream", ext: "bin", image: false };
}

export const ab = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
