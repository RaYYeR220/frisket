"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Refused } from "@/components/Refused";
import { StateChip } from "@/components/Screen";
import type { DeskView } from "@/lib/api-types";
import { errorMessage } from "@/lib/client";
import { short, shortAddr, STATUS_LABEL, tari } from "@/lib/format";
import { TEMPLATE_URL } from "@/lib/site";
import { FRISKET_ARBITER, readDesk, relEpoch } from "./lib";
import "./app.css";

/** The artist's public record: counters the contract keeps, and every commission's state and money. No private data. */
export function PublicDesk({ address }: { address: string }) {
  const [desk, setDesk] = useState<DeskView | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDesk(await readDesk(address));
      setErr(null);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [address]);

  useEffect(() => {
    let live = true;
    readDesk(address).then(
      (d) => live && setDesk(d),
      (e) => live && setErr(errorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [address]);

  if (err && !desk) {
    return (
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Desk · {shortAddr(address)}</p>
          <h1 className="try-h">This desk can&apos;t be read.</h1>
          <div className="fx-ground-err" style={{ marginTop: 24, maxWidth: 640 }}>
            <Refused label="Not found">{err}</Refused>
            <p className="fx-p" style={{ marginTop: 12 }}>
              <button type="button" className="fx-link" onClick={() => void load()}>
                Try again
              </button>
            </p>
          </div>
        </div>
      </header>
    );
  }
  if (!desk) return <DeskSkeleton address={address} />;

  const s = desk.stats;
  const stats: { k: string; v: string; unit?: string }[] = [
    { k: "Quoted", v: String(s.quoted) },
    { k: "Funded", v: String(s.funded) },
    { k: "Completed", v: String(s.completed) },
    { k: "Refunded", v: String(s.refunded) },
    { k: "Disputed", v: String(s.disputed) },
    { k: "Paid out", v: tari(s.paidToArtist), unit: "TARI" },
  ];

  return (
    <>
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Artist desk · Tari Ootle {desk.network}</p>
          <h1 className="try-h">
            {desk.stats.completed} delivered, {desk.stats.refunded} refunded.
          </h1>
          <p className="try-sub">
            Every number here is read from the desk contract at epoch {desk.epoch}. The artist can&apos;t edit them: the contract counts each
            payment, delivery, refund and dispute as it happens.
          </p>
        </div>
        <div className="run-meta">
          <StateChip state={desk.open ? "Open for quotes" : "Closed for quotes"} tone={desk.open ? "live" : "idle"} />
          <button type="button" className="ulink" onClick={() => void load()}>
            Refresh from the chain
          </button>
        </div>
      </header>

      <dl className="fx-stats" aria-label="Desk record">
        {stats.map((x) => (
          <div className="fx-stat" key={x.k}>
            <dt>{x.k}</dt>
            <dd>
              {x.v}
              {x.unit ? <span>{x.unit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      <div className="fx-meta">
        <span>
          Desk <code title={desk.address}>{shortAddr(desk.address, 6, 6)}</code>
        </span>
        <span>
          Artist key <code title={desk.artist}>{short(desk.artist, 6, 6)}</code>
        </span>
        <span>Disputes: {desk.arbiter === FRISKET_ARBITER ? "Frisket mediation" : desk.arbiter ? `arbiter ${short(desk.arbiter)}` : "no arbiter"}</span>
        <span>
          {s.cancelled} cancelled · {s.revisions} revisions · {tari(s.returnedToClients)} TARI returned to clients
          {s.tips !== "0" ? ` · ${tari(s.tips)} TARI in tips` : ""}
        </span>
        <a href={TEMPLATE_URL} target="_blank" rel="noopener">
          FrisketDesk template ↗
        </a>
      </div>

      <article className="panel fx-panel" style={{ marginTop: 28 }} aria-labelledby="cl-h">
        <div className="ph">
          <h2 className="role" id="cl-h">
            Commissions
            <span className="order">Amounts and states only. Briefs, files and keys stay between the artist and each client.</span>
          </h2>
        </div>
        {desk.commissions.length === 0 ? (
          <p className="fx-p fx-p--muted">No commissions yet.</p>
        ) : (
          <div className="fx-table-wrap" tabIndex={0} aria-label="Commissions table">
            <table className="fx-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">State</th>
                  <th scope="col" className="r">
                    Price
                  </th>
                  <th scope="col" className="r">
                    In escrow
                  </th>
                  <th scope="col" className="r">
                    To the artist
                  </th>
                  <th scope="col" className="r">
                    Back to the client
                  </th>
                  <th scope="col">Deadline</th>
                  <th scope="col">
                    <span className="sr-only">Order room</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {desk.commissions.map((c) => {
                  const fin = ["Completed", "Refunded", "Cancelled", "Resolved"].includes(c.status);
                  return (
                    <tr key={c.id}>
                      <td className="fx-mono">{c.id}</td>
                      <td>
                        <StateChip state={STATUS_LABEL[c.status]} tone={fin ? "fin" : c.status === "Quoted" ? "idle" : "live"} />
                      </td>
                      <td className="fx-mono r">{tari(c.price)}</td>
                      <td className="fx-mono r">{tari(c.escrow.balance)}</td>
                      <td className="fx-mono r">{tari(c.paidToArtist)}</td>
                      <td className="fx-mono r">{tari(c.returnedToClient)}</td>
                      <td>{c.fundedAt > 0 && !fin ? relEpoch(c.deliverBy, desk.epoch) : "—"}</td>
                      <td>
                        <Link className="fx-link" href={`/c/${desk.address}/${c.id}`} aria-label={`Order room for commission ${c.id}`}>
                          Order room
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>
      <p className="fx-foot-note">
        Amounts in TARI. Are you the artist?{" "}
        <Link className="ulink" href="/studio">
          Open the studio
        </Link>
      </p>
    </>
  );
}

export function DeskSkeleton({ address }: { address: string }) {
  return (
    <div aria-busy="true" aria-label="Reading the desk from mainnet">
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Artist desk{address ? ` · ${shortAddr(address)}` : ""}</p>
          <h1 className="try-h">Reading the chain…</h1>
        </div>
      </header>
      <div className="fx-skel" style={{ minHeight: 110 }} />
      <div className="fx-skel" style={{ minHeight: 280, marginTop: 28 }} />
    </div>
  );
}
