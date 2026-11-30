import type { ReactNode } from "react";
import type { TxView } from "@/lib/api-types";
import { clockTime, cx, isRefused, short, tari } from "@/lib/format";

const SIGNER: Record<TxView["signer"], string> = {
  artist: "artist",
  client: "client",
  arbiter: "arbiter",
  anyone: "anyone",
};

/**
 * One transaction receipt on the ground: call, outcome, a plain sentence, signer, fee in
 * TARI and the explorer link. A refused transaction turns white and quotes the engine's
 * reason verbatim.
 */
export function TxReceipt({ tx, sentence, fresh }: { tx: TxView; sentence?: ReactNode; fresh?: boolean }) {
  const refused = isRefused(tx);
  return (
    <li className={cx("rcpt", refused && "rcpt--refused", fresh && "new")}>
      <div className="rcpt-1">
        <span className="rcpt-m">{tx.method}</span>
        <span className="rcpt-o">
          <i aria-hidden="true" />
          {refused ? "Refused" : "Committed"}
        </span>
      </div>
      {sentence ? <div className="rcpt-2">{sentence}</div> : null}
      {refused ? (
        <div className="rcpt-why">
          The chain refused it{tx.reason ? ": " : "."}
          {tx.reason ? <q>{tx.reason}</q> : null}
        </div>
      ) : null}
      <div className="rcpt-3">
        <span title={tx.at ? `Signed by the ${SIGNER[tx.signer]} at ${clockTime(tx.at)}` : undefined}>
          {SIGNER[tx.signer]} · fee {tari(tx.fee)} TARI
        </span>
        {tx.explorer ? (
          <a href={tx.explorer} target="_blank" rel="noopener" aria-label={`${tx.method} transaction ${tx.txId} on the explorer`}>
            {short(tx.txId)} ↗
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** The in-flight row: the call being signed, by whom, and how long the chain has taken so far. */
export function PendingReceipt({ method, signer, note, secs }: { method: string; signer: string; note?: ReactNode; secs: number }) {
  return (
    <li className="rcpt rcpt--pending" aria-live="polite">
      <div className="rcpt-1">
        <span className="rcpt-m">{method}</span>
        <span className="rcpt-o">
          <i aria-hidden="true" />
          Signing
        </span>
      </div>
      <div className="rcpt-2">{note ?? `Signed by ${signer}, waiting for mainnet to finalize.`}</div>
      <div className="rcpt-3">
        <span>{signer}</span>
        <span>{secs} s</span>
      </div>
    </li>
  );
}
