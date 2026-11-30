import type { Status, TxView } from "./api-types";

const ZERO = BigInt(0);
const TWO = BigInt(2);
const MICRO = BigInt(1_000_000);

/** µT (string or bigint) → TARI string. Keeps at least `min` decimals, trims the rest of the zeros. */
export function tari(micro: string | bigint | null | undefined, min = 2): string {
  if (micro === null || micro === undefined || micro === "") return "—";
  let v: bigint;
  try {
    v = typeof micro === "bigint" ? micro : BigInt(micro);
  } catch {
    return "—";
  }
  const neg = v < ZERO;
  if (neg) v = -v;
  const whole = v / MICRO;
  let frac = (v % MICRO).toString().padStart(6, "0");
  while (frac.length > min && frac.endsWith("0")) frac = frac.slice(0, -1);
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${w}${frac ? `.${frac}` : ""}`;
}

/** Fixed-decimal TARI for figures that roll digit by digit (constant width as values change). */
export function tariFixed(micro: string | bigint | null | undefined, decimals = 2): string {
  if (micro === null || micro === undefined || micro === "") return "—";
  const v = typeof micro === "bigint" ? micro : BigInt(micro);
  const scale = BigInt(10 ** (6 - decimals));
  const rounded = (v + scale / TWO) / scale;
  const s = rounded.toString().padStart(decimals + 1, "0");
  return `${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
}

/** Percent from basis points: 3000 → "30%". */
export function pct(bps: number): string {
  const p = bps / 100;
  return `${Number.isInteger(p) ? p : p.toFixed(1)}%`;
}

/** Truncated hex with an ellipsis: 8a2e…41d7. Strips component_/template_ prefixes only when asked. */
export function short(hex: string | null | undefined, head = 4, tail = 4): string {
  if (!hex) return "—";
  if (hex.length <= head + tail + 1) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

/** Address with its prefix kept: component_70b6…3415. */
export function shortAddr(addr: string | null | undefined, head = 4, tail = 4): string {
  if (!addr) return "—";
  const m = addr.match(/^([a-z]+_)(.*)$/);
  if (!m) return short(addr, head, tail);
  return `${m[1]}${short(m[2], head, tail)}`;
}

/** ~19 minutes per epoch on Ootle mainnet. */
export const EPOCH_MINUTES = 19;

export function epochsToWords(epochs: number): string {
  const mins = epochs * EPOCH_MINUTES;
  if (mins < 90) return `${mins} min`;
  const hours = mins / 60;
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
}

export const STATUS_LABEL: Record<Status, string> = {
  Quoted: "Quoted",
  Funded: "Funded",
  SketchSubmitted: "Sketch submitted",
  SketchApproved: "Sketch approved",
  FinalSubmitted: "Final submitted",
  Accepted: "Accepted",
  Completed: "Unmasked & paid",
  Refunded: "Refunded after deadline",
  Cancelled: "Cancelled",
  Disputed: "Disputed",
  Resolved: "Resolved",
};

/** A transaction the engine refused (the fee may still have been taken). */
export function isRefused(tx: Pick<TxView, "outcome">): boolean {
  return tx.outcome !== "Commit" && tx.outcome !== "DryRunAccept";
}

export function clockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
