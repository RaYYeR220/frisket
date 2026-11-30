import { cx } from "@/lib/format";
import { Roll } from "./Roll";

/**
 * The artist's desk block: what has been paid out, what is still held, and a meter of both
 * against the price. Values are display strings (use tariFixed); fractions are 0–1.
 */
export function DeskMeter({
  paid,
  held,
  of,
  paidFrac,
  heldFrac,
  delta,
  label = "Paid to you",
  heldLabel = "Held in your desk",
}: {
  paid: string;
  held: string;
  of: string;
  paidFrac: number;
  heldFrac: number;
  delta?: string | null;
  label?: string;
  heldLabel?: string;
}) {
  return (
    <div className="desk">
      <div className="desk-l">
        <span>{label}</span>
        <b>of {of}</b>
      </div>
      <div className="amt">
        <Roll className="num" value={paid} />
        <span className="unit">TARI</span>
        <span className={cx("delta", delta && "on")} aria-hidden={!delta}>
          {delta ?? ""}
        </span>
      </div>
      <div className="meter" aria-hidden="true">
        <span className="m-paid" style={{ flexBasis: `${paidFrac * 100}%`, opacity: paidFrac ? 1 : 0 }} />
        <span className="m-held" style={{ flexBasis: `${heldFrac * 100}%`, opacity: heldFrac ? 0.55 : 0 }} />
        <span className="m-rest" />
      </div>
      <div className="held">
        <span>{heldLabel}</span>
        <b>
          <Roll value={held} />
        </b>
      </div>
    </div>
  );
}
