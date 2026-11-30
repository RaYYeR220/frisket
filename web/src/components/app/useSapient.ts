"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SapientBuildRequest, TxView } from "@/lib/api-types";
import { connect, hasWallet, send, type Connection } from "@/lib/sapient";
import { explorerTx } from "@/lib/site";
import { addReceipt, NONE, rcptKey, rememberWallet, useStored, walletRemembered, type StoredReceipt } from "./store";

export type WalletPhase = "checking" | "missing" | "ready" | "connecting" | "connected" | "error";

export interface WalletState {
  phase: WalletPhase;
  conn: Connection | null;
  error: string | null;
  connect: () => Promise<Connection | null>;
}

function walletText(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/not found/i.test(m)) return "Sapient isn't installed in this browser.";
  if (/reject|denied|declin|cancel/i.test(m)) return "You declined the request in Sapient. Nothing was shared.";
  if (/network/i.test(m)) return `Sapient couldn't switch to mainnet: ${m}`;
  return m ? `Sapient answered: ${m}` : "Sapient didn't answer. Open the extension and try again.";
}

/** The Sapient wallet: detects the extension, connects on request, reconnects quietly when it was connected before. */
export function useWallet(): WalletState {
  const [phase, setPhase] = useState<WalletPhase>("checking");
  const [conn, setConn] = useState<Connection | null>(null);
  const [error, setError] = useState<string | null>(null);

  const doConnect = useCallback(async () => {
    setPhase("connecting");
    setError(null);
    try {
      const c = await connect();
      setConn(c);
      setPhase("connected");
      rememberWallet(true);
      return c;
    } catch (e) {
      const text = walletText(e);
      setError(text);
      setPhase(/isn't installed/.test(text) ? "missing" : "error");
      return null;
    }
  }, []);

  useEffect(() => {
    let live = true;
    hasWallet().then((ok) => {
      if (!live) return;
      if (!ok) return setPhase("missing");
      setPhase("ready");
      if (walletRemembered()) void doConnect();
    });
    return () => {
      live = false;
    };
  }, [doConnect]);

  return { phase, conn, error, connect: doConnect };
}

// ---------------------------------------------------------------------------------------------

export type ActPhase = "approve" | "submitting" | "finality" | "preparing";

export interface Pending {
  key: string; // which button started it (e.g. "3:fund")
  method: string;
  phase: ActPhase;
  note?: string;
  startedAt: number;
}

export interface Failure {
  key: string;
  message: string;
  txId?: string;
}

export interface ChainResult {
  tx: TxView;
  components: string[];
  ok: boolean;
}

const PHASE_NOTE: Record<ActPhase, string> = {
  preparing: "Preparing in your browser…",
  approve: "Approve it in the Sapient popup…",
  submitting: "Sapient is submitting it…",
  finality: "Waiting for mainnet to finalize…",
};
export const phaseNote = (p: Pending) => p.note ?? PHASE_NOTE[p.phase];

/**
 * Signs one desk call with Sapient and waits for its outcome on mainnet. Keeps a receipt for
 * every transaction that reached the chain (committed or refused) under `scope`.
 */
export function useChainActions(scope: string | null, signer: TxView["signer"]) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const receipts = useStored<StoredReceipt[]>(scope ? rcptKey(scope) : null, NONE);
  const [fresh, setFresh] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const busy = useRef(false);

  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pending]);
  const secs = pending ? Math.max(0, Math.floor((now - pending.startedAt) / 1000)) : 0;

  const mark = useCallback((key: string, phase: ActPhase, method: string, note?: string) => {
    setPending((p) => ({ key, method, phase, note, startedAt: p?.key === key ? p.startedAt : Date.now() }));
  }, []);

  const fail = useCallback((key: string, message: string, txId?: string) => {
    setFailure({ key, message, txId });
  }, []);

  /** Runs `prepare` (local crypto, uploads), then the Sapient signature, then waits for finality. */
  const run = useCallback(
    async (opts: {
      key: string;
      req: SapientBuildRequest;
      sentence: string;
      id?: number;
      prepare?: (step: (note: string) => void) => Promise<SapientBuildRequest["args"] | void>;
    }): Promise<ChainResult | null> => {
      if (busy.current) return null;
      busy.current = true;
      setFailure(null);
      const { key, req } = opts;
      try {
        let args = req.args;
        if (opts.prepare) {
          mark(key, "preparing", req.method);
          const extra = await opts.prepare((note) => mark(key, "preparing", req.method, note));
          if (extra) args = { ...args, ...extra };
        }
        mark(key, "approve", req.method);
        let res;
        try {
          res = await send({ ...req, args }, (s) => {
            if (s === "submitting" || s === "submitted") mark(key, "submitting", req.method);
          });
        } catch (e) {
          fail(key, walletText(e));
          return null;
        }
        if (res.status === "rejected") {
          fail(key, "You declined it in Sapient. Nothing was sent.");
          return null;
        }
        if (res.status === "failed") {
          fail(key, `Sapient couldn't submit it${res.error ? `: ${res.error}` : "."}`);
          return null;
        }
        const txId = res.transactionId;
        if (!txId) {
          fail(key, "Sapient submitted it but didn't return a transaction id. Refresh in a minute to see the result.");
          return null;
        }
        mark(key, "finality", req.method);
        let out: { outcome?: TxView["outcome"]; reason?: string; fee?: string; components?: string[]; error?: string } = {};
        try {
          const r = await fetch(`/api/tx/${txId}`, { cache: "no-store" });
          out = await r.json();
        } catch {
          out = { error: "network" };
        }
        if (!out.outcome) {
          fail(key, "Submitted, but mainnet hasn't finalized it yet. Check the explorer, then refresh.", txId);
          return null;
        }
        const tx: TxView = {
          method: req.method,
          txId,
          outcome: out.outcome,
          reason: out.reason,
          fee: out.fee ?? "0",
          explorer: explorerTx(txId),
          at: new Date().toISOString(),
          signer,
        };
        const ok = tx.outcome === "Commit";
        if (scope) addReceipt(scope, { tx, sentence: ok ? opts.sentence : `Tried ${req.method}. Nothing moved.`, id: opts.id });
        setFresh(txId);
        return { tx, components: out.components ?? [], ok };
      } catch (e) {
        fail(key, e instanceof Error ? e.message : "Something went wrong.");
        return null;
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [fail, mark, scope, signer],
  );

  return { run, pending, failure, setFailure, receipts, fresh, secs };
}
