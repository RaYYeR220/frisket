"use client";

import { useState, type ReactNode } from "react";
import { Refused } from "@/components/Refused";
import { PendingReceipt, TxReceipt } from "@/components/TxReceipt";
import type { CommissionView, Status } from "@/lib/api-types";
import { cx, isRefused, short, shortAddr } from "@/lib/format";
import { explorerTx } from "@/lib/site";
import { copyText, SAPIENT_INSTALL } from "./lib";
import type { StoredReceipt } from "./store";
import { phaseNote, type Failure, type Pending, type WalletState } from "./useSapient";

/** The wallet strip at the top of a panel: missing / connect / connected. */
export function WalletStrip({ wallet, role, hideConnect }: { wallet: WalletState; role: "artist" | "client"; hideConnect?: boolean }) {
  const { phase, conn, error } = wallet;
  if (phase === "connected" && conn) {
    return (
      <div className="fx-wallet">
        <div className="fx-wallet-id">
          <b>
            <span className="fx-dot" aria-hidden="true" />
            Sapient connected · mainnet
          </b>
          <code title={conn.account}>{shortAddr(conn.account, 6, 6)}</code>
        </div>
      </div>
    );
  }
  if (phase === "missing") {
    return (
      <div>
        <div className="fx-wallet">
          <div className="fx-wallet-id">
            <b>
              <span className="fx-dot fx-dot--off" aria-hidden="true" />
              No Sapient wallet in this browser
            </b>
          </div>
          <a className="fx-btn" href={SAPIENT_INSTALL} target="_blank" rel="noopener">
            Install Sapient ↗
          </a>
        </div>
        <p className="fx-p fx-p--muted">
          Frisket never holds your keys: every {role === "artist" ? "quote, delivery and claim" : "payment and approval"} is signed in the Sapient
          extension for Chrome. Install it, add some TARI on mainnet, then reload this page.
        </p>
      </div>
    );
  }
  return (
    <div>
      <div className="fx-wallet">
        <div className="fx-wallet-id">
          <b>
            <span className="fx-dot fx-dot--off" aria-hidden="true" />
            {phase === "checking" ? "Looking for Sapient…" : phase === "connecting" ? "Waiting for Sapient…" : "Wallet not connected"}
          </b>
        </div>
        {hideConnect ? null : (
          <button type="button" className="fx-btn" onClick={() => void wallet.connect()} disabled={phase === "checking" || phase === "connecting"}>
            {phase === "connecting" ? "Check the Sapient popup" : "Connect Sapient"}
          </button>
        )}
      </div>
      {error ? (
        <p className="fx-p" role="alert">
          <Refused label="Not connected">{error}</Refused>
        </p>
      ) : null}
    </div>
  );
}

/** Inline error under an action: declined, failed, or not finalized yet. */
export function ActionFailure({ failure, onDismiss }: { failure: Failure; onDismiss?: () => void }) {
  return (
    <div role="alert" style={{ marginTop: 8 }}>
      <Refused label="Not sent">
        {failure.message}
        {failure.txId ? (
          <>
            {" "}
            <a className="fx-link" href={explorerTx(failure.txId)} target="_blank" rel="noopener">
              Open on the explorer ↗
            </a>
          </>
        ) : null}
        {onDismiss ? (
          <>
            {" "}
            <button type="button" className="fx-link" onClick={onDismiss}>
              Dismiss
            </button>
          </>
        ) : null}
      </Refused>
    </div>
  );
}

/** Receipts of this browser's transactions, on the ground. */
export function Receipts({
  receipts,
  pending,
  secs,
  fresh,
  signer,
  empty,
}: {
  receipts: StoredReceipt[];
  pending: Pending | null;
  secs: number;
  fresh: string | null;
  signer: string;
  empty: ReactNode;
}) {
  return (
    <section aria-labelledby="rcpt-h">
      <div className="fx-sh">
        <h2 id="rcpt-h">Receipts</h2>
        <span>signed in this browser · mainnet</span>
      </div>
      {receipts.length === 0 && !pending ? <div className="rr-empty" style={{ marginTop: 0 }}>{empty}</div> : null}
      <ul className="rr-list fx-rcpts" aria-live="polite">
        {pending && pending.phase !== "preparing" ? (
          <PendingReceipt method={pending.method} signer={signer} secs={secs} note={phaseNote(pending)} />
        ) : null}
        {receipts.map((r) => (
          <TxReceipt key={r.tx.txId} tx={r.tx} sentence={r.sentence} fresh={r.tx.txId === fresh} />
        ))}
      </ul>
    </section>
  );
}

/** A copyable order link. */
export function CopyLink({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState<null | boolean>(null);
  return (
    <div className="fx-link-box">
      <input className="fx-input" readOnly value={value} aria-label="Order link" onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="fx-btn"
        onClick={async () => {
          const ok = await copyText(value);
          setDone(ok);
          setTimeout(() => setDone(null), 1800);
        }}
      >
        {done === true ? "Copied" : done === false ? "Select and copy" : label}
      </button>
    </div>
  );
}

// ---- the commission's path, as a timeline ----

const RANK: Record<string, number> = {
  Quoted: 0,
  Funded: 1,
  SketchSubmitted: 2,
  SketchApproved: 3,
  FinalSubmitted: 4,
  Accepted: 5,
  Completed: 6,
};

const ENDS: Partial<Record<Status, string>> = {
  Refunded: "Refunded to the client",
  Cancelled: "Cancelled",
  Disputed: "Disputed: with the arbiter",
  Resolved: "Resolved by the arbiter",
};

export function Timeline({ c, extra }: { c: CommissionView; extra?: Partial<Record<string, ReactNode>> }) {
  const steps: { s: string; label: string }[] = [
    { s: "Quoted", label: "Quoted" },
    { s: "Funded", label: "Paid into escrow" },
    ...(c.sketchBps > 0
      ? [
          { s: "SketchSubmitted", label: "Sketch delivered" },
          { s: "SketchApproved", label: "Sketch approved, share released" },
        ]
      : []),
    { s: "FinalSubmitted", label: "Final delivered, encrypted" },
    { s: "Accepted", label: "Accepted" },
    { s: "Completed", label: "Paid and unmasked in one transaction" },
  ];
  const end = ENDS[c.status];
  // For terminal side-exits, place the exit after the last step the commission reached.
  const reached =
    RANK[c.status] ??
    (c.finalCipher ? 4 : c.sketchPreview ? (c.paidToArtist !== "0" ? 3 : 2) : c.fundedAt > 0 || c.status === "Refunded" ? 1 : 0);
  return (
    <ol className="fx-tl">
      {steps.map((st) => {
        const r = RANK[st.s];
        const state = end ? (r <= reached ? "done" : "off") : r < reached ? "done" : r === reached ? (c.status === "Completed" ? "done" : "now") : "next";
        if (end && r > reached) return null;
        return (
          <li key={st.s} data-s={state} aria-current={state === "now" ? "step" : undefined}>
            <i aria-hidden="true" />
            <span>{st.label}</span>
            {extra?.[st.s] ? <small>{extra[st.s]}</small> : <span />}
          </li>
        );
      })}
      {end ? (
        <li data-s="now" aria-current="step">
          <i aria-hidden="true" />
          <span>{end}</span>
          <span />
        </li>
      ) : null}
    </ol>
  );
}

/** The latest transaction for one commission, inline where the action happened. */
export function LastTx({ r }: { r: StoredReceipt }) {
  const refused = isRefused(r.tx);
  return (
    <p className={cx("fx-last", refused && "fx-last--no")}>
      <span className="fx-last-o">{refused ? "Refused" : "Committed"}</span>
      <code>{r.tx.method}</code>
      {refused && r.tx.reason ? <q>{r.tx.reason}</q> : null}
      <a href={r.tx.explorer} target="_blank" rel="noopener" aria-label={`${r.tx.method} transaction ${r.tx.txId} on the explorer`}>
        {short(r.tx.txId)} ↗
      </a>
    </p>
  );
}
