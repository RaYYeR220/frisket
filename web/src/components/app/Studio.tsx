"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { QuietButton, TurnButton, WaitRow, DoneRow } from "@/components/Actions";
import { Chip } from "@/components/Chip";
import { DeskMeter } from "@/components/DeskMeter";
import { Refused } from "@/components/Refused";
import { StateChip } from "@/components/Screen";
import type { CommissionView, DeskView } from "@/lib/api-types";
import { api, errorMessage } from "@/lib/client";
import { fromHex, prepareFinal, randomBytes, sealPreview, sha256, toHex } from "@/lib/crypto";
import { epochsToWords, pct, short, shortAddr, STATUS_LABEL, tari, tariFixed } from "@/lib/format";
import { ActionFailure, CopyLink, LastTx, Receipts, WalletStrip } from "./parts";
import {
  canRefund,
  daysToEpochs,
  DESK_RE,
  FRISKET_ARBITER,
  inReview,
  readDesk,
  relEpoch,
  reviewEnds,
  share,
  T,
  toMicro,
} from "./lib";
import { addDesk, desksKey, LAST_DESK, NO_SECRETS, NONE, orderKey, putOrder, setLastDesk, useStored, type OrderSecrets } from "./store";
import { useAsyncValue } from "./useAsyncValue";
import { phaseNote, useChainActions, useWallet, type WalletState } from "./useSapient";
import "./app.css";

const MAX_FILE = 8_000_000;
const enc = new TextEncoder();

export function orderLink(desk: string, id: number, shared: string, brief?: string) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const b = brief ? `&b=${encodeURIComponent(brief)}` : "";
  return `${origin}/c/${desk}/${id}#s=${shared}${b}`;
}

/** Parses an order link (or just its fragment) the artist pastes to restore a secret. */
function parseOrderLink(text: string): { desk: string; id: number; shared: string; brief?: string } | null {
  const m = text.match(/\/c\/(component_[0-9a-f]{64})\/(\d+)#(.+)$/);
  if (!m) return null;
  const params = new URLSearchParams(m[3]);
  const shared = params.get("s");
  if (!shared || !/^[0-9a-f]{64}$/.test(shared)) return null;
  return { desk: m[1], id: Number(m[2]), shared, brief: params.get("b") ?? undefined };
}

type Acts = ReturnType<typeof useChainActions>;

export function Studio() {
  const wallet = useWallet();
  const pk = wallet.conn?.publicKey ?? null;
  const acts = useChainActions(pk ? `studio:${pk}` : null, "artist");

  const desks = useStored<string[]>(pk ? desksKey(pk) : null, NONE);
  const last = useStored<string | null>(LAST_DESK, null);
  const [picked, setPicked] = useState<string | null>(null);
  // The last desk used in this browser shows even before the wallet connects.
  const addr = picked ?? (last && DESK_RE.test(last) ? last : null) ?? desks[0] ?? null;

  const [view, setView] = useState<{ addr: string; desk: DeskView | null; err: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [justQuoted, setJustQuoted] = useState<{ id: number; link: string } | null>(null);
  const linkRef = useRef<HTMLElement>(null);
  // On a phone the order link renders below the form: bring it into view once it exists.
  useEffect(() => {
    if (justQuoted) linkRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [justQuoted]);
  const cur = view && view.addr === addr ? view : null;
  const desk = cur?.desk ?? null;
  const deskErr = cur?.err ?? null;
  const loading = (!!addr && !cur) || refreshing;

  /** Re-reads the desk; keeps the last good view if a quiet refresh fails. */
  const load = useCallback(async (address: string, quiet = true) => {
    try {
      const d = await readDesk(address);
      setView({ addr: address, desk: d, err: null });
      return d;
    } catch (e) {
      setView((v) => (quiet && v?.addr === address && v.desk ? v : { addr: address, desk: null, err: errorMessage(e) }));
      return null;
    }
  }, []);

  useEffect(() => {
    if (!addr) return;
    let live = true;
    readDesk(addr).then(
      (d) => live && setView({ addr, desk: d, err: null }),
      (e) => live && setView({ addr, desk: null, err: errorMessage(e) }),
    );
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load(addr);
    }, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [addr, load]);

  const refresh = async () => {
    if (!addr) return;
    setRefreshing(true);
    await load(addr, false);
    setRefreshing(false);
  };

  const pick = (a: string) => {
    setJustQuoted(null);
    setPicked(a);
    setLastDesk(a);
    if (pk) addDesk(pk, a);
  };

  const owner = !!(desk && pk && desk.artist === pk);

  return (
    <>
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Studio · for artists</p>
          <h1 className="try-h">Your desk on mainnet.</h1>
          <p className="try-sub">
            Open a desk, quote a client, and deliver against escrow. The final stays encrypted until the transaction that pays you reveals its
            key.
          </p>
        </div>
        {desk ? (
          <div className="run-meta">
            <span>
              Desk <code>{shortAddr(desk.address, 6, 6)}</code>
            </span>
            <Link className="ulink" href={`/desk/${desk.address}`}>
              Public desk page →
            </Link>
          </div>
        ) : null}
      </header>

      <div className="fx-grid">
        <div className="fx-col">
          <article className="panel fx-panel" aria-labelledby="w-h">
            <div className="ph">
              <h2 className="role" id="w-h">
                Wallet
                <span className="order">Sapient signs every call; Frisket never sees your keys.</span>
              </h2>
            </div>
            <div style={{ marginTop: 14 }}>
              <WalletStrip wallet={wallet} role="artist" />
            </div>
          </article>

          <DeskPanel
            wallet={wallet}
            desks={desks}
            addr={addr}
            desk={desk}
            owner={owner}
            loading={loading}
            error={deskErr}
            acts={acts}
            onPick={pick}
          />

          {desk && owner ? (
            <QuotePanel
              desk={desk}
              acts={acts}
              onQuoted={async (id, link) => {
                setJustQuoted({ id, link });
                await load(desk.address);
              }}
              reload={() => load(desk.address)}
            />
          ) : null}

          <Receipts
            receipts={acts.receipts}
            pending={acts.pending}
            secs={acts.secs}
            fresh={acts.fresh}
            signer="you"
            empty={pk ? "Your desk calls will land here with their explorer links." : "Connect Sapient to see the receipts signed in this browser."}
          />
        </div>

        <div className="fx-col">
          {justQuoted && desk ? (
            <article className="panel fx-panel fx-new" aria-labelledby="ol-h" ref={linkRef} tabIndex={-1}>
              <div className="ph">
                <h2 className="role" id="ol-h">
                  Order link for #{justQuoted.id}
                  <span className="order">Send this to your client. The part after # never reaches any server.</span>
                </h2>
                <StateChip state="Quoted" tone="idle" />
              </div>
              <CopyLink value={justQuoted.link} />
              <p className="fx-p fx-p--muted">
                It carries the secret that seals your sketch, preview and final, plus the brief text. The chain holds only their hashes.
              </p>
            </article>
          ) : null}

          <section aria-labelledby="c-h">
            <div className="fx-sh">
              <h2 id="c-h">Commissions{desk ? ` · ${desk.commissions.length}` : ""}</h2>
              {desk ? (
                <button type="button" onClick={() => void refresh()}>
                  {loading ? "Reading the chain…" : `Epoch ${desk.epoch} · refresh`}
                </button>
              ) : null}
            </div>
            {!addr ? (
              <div className="fx-empty">
                <b>No desk yet.</b> Open one on the left, or paste the address of a desk you already have.
              </div>
            ) : !desk && loading ? (
              <div className="fx-skel" aria-label="Loading the desk" />
            ) : desk && desk.commissions.length === 0 ? (
              <div className="fx-empty">
                <b>No commissions on this desk yet.</b> {owner ? "Quote your first client on the left." : ""}
              </div>
            ) : desk ? (
              <div className="fx-cards">
                {desk.commissions.map((c) => (
                  <ArtistCard
                    key={c.id}
                    desk={desk}
                    c={c}
                    owner={owner}
                    connected={!!pk}
                    acts={acts}
                    reload={() => load(desk.address)}
                  />
                ))}
              </div>
            ) : null}
          </section>


        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------

function DeskPanel({
  wallet,
  desks,
  addr,
  desk,
  owner,
  loading,
  error,
  acts,
  onPick,
}: {
  wallet: WalletState;
  desks: string[];
  addr: string | null;
  desk: DeskView | null;
  owner: boolean;
  loading: boolean;
  error: string | null;
  acts: Acts;
  onPick: (a: string) => void;
}) {
  const [paste, setPaste] = useState("");
  const [pasteErr, setPasteErr] = useState<string | null>(null);
  const [mediate, setMediate] = useState(true);
  const [openErr, setOpenErr] = useState<string | null>(null);
  const conn = wallet.conn;
  const busy = acts.pending?.key === "open";

  const openDesk = async () => {
    if (!conn) return;
    setOpenErr(null);
    const r = await acts.run({
      key: "open",
      req: { method: "open_desk", args: { payout: conn.account, arbiter: mediate ? FRISKET_ARBITER : null } },
      sentence: `Opened a desk${mediate ? " with Frisket mediation" : ""}. Payouts go to your account.`,
    });
    if (!r?.ok) return;
    for (const cand of r.components.filter((x) => x !== conn.account)) {
      const d = await readDesk(cand).catch(() => null);
      if (d && d.artist === conn.publicKey) return onPick(cand);
    }
    setOpenErr("The desk was created, but its address wasn't in the transaction result. Open the receipt on the explorer and paste the new component address below.");
  };

  const submitPaste = (e: FormEvent) => {
    e.preventDefault();
    const a = paste.trim();
    if (!DESK_RE.test(a)) return setPasteErr("A desk address looks like component_ followed by 64 hex characters.");
    setPasteErr(null);
    setPaste("");
    onPick(a);
  };

  return (
    <article className="panel fx-panel" aria-labelledby="d-h">
      <div className="ph">
        <h2 className="role" id="d-h">
          Desk
          <span className="order">{desk ? shortAddr(desk.address, 6, 6) : "One desk holds all your commissions."}</span>
        </h2>
        {desk ? <StateChip state={desk.open ? "Open for quotes" : "Closed"} tone={desk.open ? "live" : "idle"} /> : null}
      </div>

      {desk ? (
        <>
          <dl className="fx-facts">
            <div>
              <dt>Paid out</dt>
              <dd>{T(desk.stats.paidToArtist)}</dd>
            </div>
            <div>
              <dt>Completed</dt>
              <dd>
                {desk.stats.completed} of {desk.stats.funded} funded
              </dd>
            </div>
            <div>
              <dt>Disputes go to</dt>
              <dd>{desk.arbiter === FRISKET_ARBITER ? "Frisket mediation" : desk.arbiter ? short(desk.arbiter, 6, 6) : "No arbiter"}</dd>
            </div>
            <div>
              <dt>Payouts to</dt>
              <dd className="fx-mono" title={desk.payout}>
                {shortAddr(desk.payout)}
              </dd>
            </div>
          </dl>
          {!owner && conn ? (
            <p className="fx-note fx-note--warn">
              This desk was opened by another key. Connect the wallet that opened it to quote or deliver; you can still read it.
            </p>
          ) : null}
          {!conn ? <p className="fx-p fx-p--muted">Connect Sapient to quote and deliver from this desk.</p> : null}
        </>
      ) : addr && loading ? (
        <p className="fx-p fx-p--muted">Reading {shortAddr(addr)} from mainnet…</p>
      ) : null}

      {error ? (
        <div style={{ marginTop: 12 }}>
          <Refused label="Can't read the desk">{error}</Refused>
        </div>
      ) : null}

      {desks.length > 1 ? (
        <label className="fx-field" style={{ marginTop: 16 }}>
          <span>Your desks in this browser</span>
          <select className="fx-input fx-input--mono" value={addr ?? ""} onChange={(e) => onPick(e.target.value)}>
            {desks.map((d) => (
              <option key={d} value={d}>
                {shortAddr(d, 8, 8)}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {conn && (!desk || !owner) ? (
        <div style={{ marginTop: 18 }}>
          <h3 className="fx-h3" style={{ marginTop: 0 }}>
            Open a new desk
          </h3>
          <label className="fx-check" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={mediate} onChange={(e) => setMediate(e.target.checked)} />
            <span>
              Let Frisket mediate disputes
              <small>Without an arbiter, clients can&apos;t dispute; with one, a dispute splits the escrow by its decision.</small>
            </span>
          </label>
          <div className="act" style={{ marginTop: 12, paddingTop: 0 }}>
            <TurnButton
              onClick={openDesk}
              disabled={!!acts.pending && !busy}
              pending={busy && acts.pending ? { label: phaseNote(acts.pending), secs: acts.secs } : null}
            >
              Open your desk
            </TurnButton>
          </div>
          <p className="fx-p fx-p--muted">
            Calls <code>FrisketDesk::new</code> on mainnet. Payouts go to <code>{shortAddr(conn.account)}</code>.
          </p>
          {acts.failure?.key === "open" ? <ActionFailure failure={acts.failure} onDismiss={() => acts.setFailure(null)} /> : null}
          {openErr ? (
            <div style={{ marginTop: 8 }}>
              <Refused label="Address missing">{openErr}</Refused>
            </div>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={submitPaste} className="fx-form" style={{ marginTop: 18 }}>
        <label className="fx-field">
          <span>{desk ? "Switch to another desk" : "Already have a desk? Paste its address"}</span>
          <div className="fx-link-box" style={{ marginTop: 0 }}>
            <input
              className="fx-input fx-input--mono"
              placeholder="component_…"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              aria-invalid={pasteErr ? true : undefined}
              spellCheck={false}
              autoComplete="off"
            />
            <button type="submit" className="fx-btn fx-btn--ghost">
              Load
            </button>
          </div>
        </label>
        {pasteErr ? <span className="fx-err">{pasteErr}</span> : null}
      </form>
    </article>
  );
}

// ---------------------------------------------------------------------------------------------

function QuotePanel({
  desk,
  acts,
  onQuoted,
  reload,
}: {
  desk: DeskView;
  acts: Acts;
  onQuoted: (id: number, link: string) => void;
  reload: () => Promise<DeskView | null>;
}) {
  const [who, setWho] = useState<"client" | "open">("client");
  const [client, setClient] = useState("");
  const [price, setPrice] = useState("25");
  const [sketch, setSketch] = useState("30");
  const [days, setDays] = useState("7");
  const [review, setReview] = useState("2");
  const [revisions, setRevisions] = useState("2");
  const [brief, setBrief] = useState("");
  const [tried, setTried] = useState(false);

  const micro = toMicro(price);
  const sketchPct = Number(sketch);
  const deliverDays = Number(days);
  const reviewDays = Number(review);
  const revs = Number(revisions);
  const errs = {
    client: who === "client" && !/^otl_[a-z0-9_]+$/.test(client.trim()) ? "Paste the client's Sapient address (otl_…)." : null,
    price: micro ? null : "A positive amount, up to 6 decimals.",
    sketch: Number.isFinite(sketchPct) && sketchPct >= 0 && sketchPct <= 90 ? null : "0 to 90%.",
    days: Number.isFinite(deliverDays) && deliverDays > 0 && deliverDays <= 365 ? null : "1 to 365 days.",
    review: Number.isFinite(reviewDays) && reviewDays > 0 && reviewDays <= 60 ? null : "Up to 60 days.",
    revisions: Number.isInteger(revs) && revs >= 0 && revs <= 20 ? null : "0 to 20.",
    brief: brief.trim().length >= 4 && brief.length <= 800 ? null : "A few words, up to 800 characters.",
  };
  const valid = Object.values(errs).every((x) => !x);
  const busy = acts.pending?.key === "quote";
  const bps = Math.round(sketchPct * 100);

  const submit = async () => {
    setTried(true);
    if (!valid || !micro) return;
    const text = brief.trim();
    let id = -1;
    let shared = "";
    const r = await acts.run({
      key: "quote",
      req: {
        desk: desk.address,
        method: "quote",
        args: {
          client: null,
          price: micro,
          sketchBps: bps,
          deliverWithin: daysToEpochs(deliverDays),
          reviewEpochs: daysToEpochs(reviewDays),
          revisions: revs,
          brief: "",
        },
      },
      sentence: `Quoted ${tari(micro)} TARI${who === "open" ? " as an open slot" : ""}.`,
      prepare: async (step) => {
        let clientKey: string | null = null;
        if (who === "client") {
          step("Resolving the client's address…");
          const res = await fetch("/api/sapient/whoami", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ address: client.trim() }),
          });
          const w = await res.json().catch(() => ({}));
          if (!res.ok || !w.publicKey) throw new Error(w.error ? `That address didn't parse: ${w.error}` : "That address didn't parse.");
          if (w.network && w.network !== "mainnet") throw new Error("That address is for a test network. Ask your client for their mainnet address.");
          clientKey = w.publicKey;
        }
        step("Reading the next commission number…");
        const fresh = await readDesk(desk.address);
        if (!fresh.open) throw new Error("This desk is closed for new quotes.");
        id = fresh.nextId;
        shared = toHex(randomBytes(32));
        const briefHash = await sha256(enc.encode(text));
        // The secret is stored before signing, so a closed tab can't lose it.
        if (!putOrder(desk.address, id, { shared, brief: text }))
          throw new Error("This browser blocks local storage, so it can't keep the order secret. Allow site data and try again.");
        return { client: clientKey, brief: briefHash };
      },
    });
    if (!r?.ok || id < 0) return;
    const d = await reload();
    const c = d?.commissions.find((x) => x.id === id);
    if (d && !c) {
      // Another quote took that number first: find ours by its brief hash.
      const briefHash = await sha256(enc.encode(text));
      const mine = d.commissions.find((x) => x.brief === briefHash && x.status === "Quoted");
      if (mine) {
        putOrder(desk.address, mine.id, { shared, brief: text });
        id = mine.id;
      }
    }
    setBrief("");
    setTried(false);
    onQuoted(id, orderLink(desk.address, id, shared, text));
  };

  const show = (k: keyof typeof errs) => (tried && errs[k] ? errs[k] : null);

  return (
    <article className="panel fx-panel" aria-labelledby="q-h">
      <div className="ph">
        <h2 className="role" id="q-h">
          New quote
          <span className="order">Becomes commission #{desk.nextId} on this desk.</span>
        </h2>
      </div>
      {!desk.open ? <p className="fx-note fx-note--warn">This desk is closed for new quotes.</p> : null}
      <form
        className="fx-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!acts.pending) void submit();
        }}
        noValidate
      >
        <fieldset className="fx-fieldset">
          <legend className="fx-legend">Who pays</legend>
          <div className="fx-seg" role="radiogroup" aria-label="Who pays">
            <label>
              <input type="radio" name="who" checked={who === "client"} onChange={() => setWho("client")} />A specific client
            </label>
            <label>
              <input type="radio" name="who" checked={who === "open"} onChange={() => setWho("open")} />
              Open slot
            </label>
          </div>
        </fieldset>
        {who === "client" ? (
          <label className="fx-field">
            <span>Client&apos;s Sapient address</span>
            <input
              className="fx-input fx-input--mono"
              placeholder="otl_…"
              value={client}
              onChange={(e) => setClient(e.target.value)}
              aria-invalid={show("client") ? true : undefined}
              spellCheck={false}
              autoComplete="off"
            />
            {show("client") ? <span className="fx-err">{show("client")}</span> : null}
          </label>
        ) : (
          <p className="fx-p fx-p--muted" style={{ marginTop: 0 }}>
            The first wallet that pays takes the slot. Anyone with the order link can pay it.
          </p>
        )}

        <div className="fx-row">
          <label className="fx-field">
            <span>Price, TARI</span>
            <input className="fx-input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={show("price") ? true : undefined} />
            {show("price") ? <span className="fx-err">{show("price")}</span> : null}
          </label>
          <label className="fx-field">
            <span>Sketch share, %</span>
            <input className="fx-input" inputMode="numeric" value={sketch} onChange={(e) => setSketch(e.target.value)} aria-invalid={show("sketch") ? true : undefined} />
            {show("sketch") ? <span className="fx-err">{show("sketch")}</span> : null}
          </label>
        </div>
        <div className="fx-row fx-row--3">
          <label className="fx-field">
            <span>Deliver within, days</span>
            <input className="fx-input" inputMode="decimal" value={days} onChange={(e) => setDays(e.target.value)} aria-invalid={show("days") ? true : undefined} />
            {Number.isFinite(deliverDays) && deliverDays > 0 ? <small>{daysToEpochs(deliverDays)} epochs</small> : null}
            {show("days") ? <span className="fx-err">{show("days")}</span> : null}
          </label>
          <label className="fx-field">
            <span>Review window, days</span>
            <input className="fx-input" inputMode="decimal" value={review} onChange={(e) => setReview(e.target.value)} aria-invalid={show("review") ? true : undefined} />
            {Number.isFinite(reviewDays) && reviewDays > 0 ? <small>{daysToEpochs(reviewDays)} epochs</small> : null}
            {show("review") ? <span className="fx-err">{show("review")}</span> : null}
          </label>
          <label className="fx-field">
            <span>Revisions</span>
            <input className="fx-input" inputMode="numeric" value={revisions} onChange={(e) => setRevisions(e.target.value)} aria-invalid={show("revisions") ? true : undefined} />
            {show("revisions") ? <span className="fx-err">{show("revisions")}</span> : null}
          </label>
        </div>
        <label className="fx-field">
          <span>Brief</span>
          <textarea
            className="fx-textarea"
            placeholder="Bust portrait of my lynx, flat colour, 2000 px square."
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            maxLength={800}
            aria-invalid={show("brief") ? true : undefined}
          />
          {show("brief") ? <span className="fx-err">{show("brief")}</span> : <small>Only its sha256 goes on chain. The text travels in the order link.</small>}
        </label>

        {micro && errs.sketch === null ? (
          <p className="say" style={{ minHeight: 0, marginTop: 0 }}>
            The client pays <Chip mono>{tari(micro)} TARI</Chip> into escrow.{" "}
            {bps > 0 ? (
              <>
                Approving the sketch releases <Chip mono>{tari(share(micro, bps))}</Chip>; the rest pays out with the final&apos;s key.
              </>
            ) : (
              <>All of it pays out with the final&apos;s key.</>
            )}
          </p>
        ) : null}

        <div className="act" style={{ marginTop: 0, paddingTop: 0 }}>
          <TurnButton
            onClick={() => void submit()}
            disabled={!desk.open || (!!acts.pending && !busy)}
            pending={busy && acts.pending ? { label: phaseNote(acts.pending), secs: acts.secs } : null}
          >
            Quote #{desk.nextId}
          </TurnButton>
        </div>
        {acts.failure?.key === "quote" ? <ActionFailure failure={acts.failure} onDismiss={() => acts.setFailure(null)} /> : null}
      </form>
    </article>
  );
}

// ---------------------------------------------------------------------------------------------

function fixed(micro: string, price: string) {
  return tariFixed(micro, BigInt(price) % BigInt(10_000) === BigInt(0) ? 2 : 6);
}

function ArtistCard({
  desk,
  c,
  owner,
  connected,
  acts,
  reload,
}: {
  desk: DeskView;
  c: CommissionView;
  owner: boolean;
  connected: boolean;
  acts: Acts;
  reload: () => Promise<DeskView | null>;
}) {
  const secrets = useStored<OrderSecrets>(orderKey(desk.address, c.id), NO_SECRETS);
  const keyHalf = secrets.keyHalf ?? null;
  const keyOk = useAsyncValue(keyHalf && c.keyHash ? `${keyHalf}:${c.keyHash}` : null, async () => (await sha256(fromHex(keyHalf!))) === c.keyHash);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const epoch = desk.epoch;
  const k = (m: string) => `${c.id}:${m}`;
  const mine = acts.pending?.key.startsWith(`${c.id}:`) ? acts.pending : null;
  const otherBusy = !!acts.pending && !mine;
  const failure = acts.failure?.key.startsWith(`${c.id}:`) ? acts.failure : null;
  const last = acts.receipts.find((r) => r.id === c.id && r.tx.at) ?? null;

  const link = secrets.shared ? orderLink(desk.address, c.id, secrets.shared, secrets.brief) : null;
  const price = BigInt(c.price);
  const frac = (v: string) => (price > BigInt(0) ? Number((BigInt(v) * BigInt(10_000)) / price) / 10_000 : 0);
  const fin = ["Completed", "Refunded", "Cancelled", "Resolved"].includes(c.status);

  const pend = (m: string) => (mine?.key === k(m) ? { label: phaseNote(mine), secs: acts.secs } : null);

  const simple = async (method: "approve_sketch" | "claim" | "cancel", sentence: string, extra: Record<string, string> = {}) => {
    const r = await acts.run({ key: k(method), req: { desk: desk.address, method, args: { id: c.id, ...extra } }, sentence, id: c.id });
    if (r) await reload();
  };

  const claim = async () => {
    if (!secrets.keyHalf || keyOk === false) return;
    await simple("claim", `#${c.id}: claimed ${tari(c.escrow.balance)} TARI. The key is now on chain and the client's file opens.`, {
      keyHalf: secrets.keyHalf,
    });
  };

  const cancel = async () => {
    if (!confirmCancel) return setConfirmCancel(true);
    setConfirmCancel(false);
    await simple("cancel", c.status === "Quoted" ? `#${c.id}: quote withdrawn.` : `#${c.id}: cancelled; ${tari(c.escrow.balance)} TARI went back to the client.`);
  };

  let action: ReactNode = null;
  if (!connected) {
    action = !fin ? <WaitRow>Connect Sapient to act on this commission.</WaitRow> : null;
  } else if (!owner) {
    action = null;
  } else {
    switch (c.status) {
      case "Quoted":
        action = <WaitRow>Waiting for the client to pay {T(c.price)} into escrow.</WaitRow>;
        break;
      case "Funded":
      case "SketchApproved":
        action =
          c.status === "Funded" && c.sketchBps > 0 ? (
            <SketchSubmit desk={desk} c={c} secrets={secrets} acts={acts} reload={reload} />
          ) : (
            <FinalSubmit desk={desk} c={c} secrets={secrets} acts={acts} reload={reload} />
          );
        break;
      case "SketchSubmitted":
        action = inReview(c, epoch) ? (
          <WaitRow>The client is reviewing the sketch. Their window closes {relEpoch(reviewEnds(c), epoch)}.</WaitRow>
        ) : (
          <TurnButton onClick={() => simple("approve_sketch", `#${c.id}: review window passed; released the sketch share.`)} pending={pend("approve_sketch")} disabled={otherBusy}>
            Release the sketch share · {T(share(c.price, c.sketchBps))}
          </TurnButton>
        );
        break;
      case "FinalSubmitted":
      case "Accepted": {
        const canClaim = c.status === "Accepted" || !inReview(c, epoch);
        action = !canClaim ? (
          <WaitRow>The client is reviewing the final. You can claim once they accept, or {relEpoch(reviewEnds(c), epoch)} on your own.</WaitRow>
        ) : !secrets.keyHalf ? (
          <p className="fx-note fx-note--warn">
            <b>The key half isn&apos;t in this browser.</b> It was generated where the final was sealed. Claim from that browser.
          </p>
        ) : (
          <TurnButton onClick={claim} pending={pend("claim")} disabled={otherBusy || keyOk === false}>
            Claim {T(c.escrow.balance)} and unmask
          </TurnButton>
        );
        break;
      }
      case "Completed":
        action = <DoneRow>Paid {T(c.paidToArtist)}. The key is on chain; the client&apos;s file is open.</DoneRow>;
        break;
      case "Refunded":
        action = <DoneRow>Deadline passed: {T(c.returnedToClient)} went back to the client.</DoneRow>;
        break;
      case "Cancelled":
        action = <DoneRow>Cancelled{c.returnedToClient !== "0" ? `; ${T(c.returnedToClient)} went back to the client` : ""}.</DoneRow>;
        break;
      case "Disputed":
        action = <WaitRow>Disputed. The arbiter decides how the escrow splits.</WaitRow>;
        break;
      case "Resolved":
        action = (
          <DoneRow>
            Resolved: {T(c.paidToArtist)} to you, {T(c.returnedToClient)} to the client.
          </DoneRow>
        );
        break;
    }
  }

  const cancellable = owner && connected && !fin && c.status !== "Disputed";

  return (
    <article className="panel fx-panel fx-card" aria-labelledby={`c${c.id}-h`}>
      <div className="ph">
        <h3 className="role" id={`c${c.id}-h`}>
          Commission #{c.id} · {T(c.price)}
          <span className="order">{c.client ? `For client ${short(c.client, 6, 6)}` : "Open slot: the first payer takes it"}</span>
        </h3>
        <StateChip state={STATUS_LABEL[c.status]} tone={fin ? "fin" : c.status === "Quoted" ? "idle" : "live"} />
      </div>

      {c.status !== "Quoted" && c.status !== "Cancelled" ? (
        <DeskMeter
          paid={fixed(c.paidToArtist, c.price)}
          held={fixed(c.escrow.balance, c.price)}
          of={`${tari(c.price)} TARI`}
          paidFrac={frac(c.paidToArtist)}
          heldFrac={frac(c.escrow.balance)}
          label="Paid to you"
          heldLabel="Held in escrow"
        />
      ) : null}

      <dl className="fx-facts fx-facts--3">
        <div>
          <dt>Sketch share</dt>
          <dd>{c.sketchBps > 0 ? `${pct(c.sketchBps)} · ${T(share(c.price, c.sketchBps))}` : "No sketch stage"}</dd>
        </div>
        <div>
          <dt>{c.fundedAt > 0 && !fin ? "Final due" : "Deliver within"}</dt>
          <dd>
            {c.fundedAt > 0 && !fin ? relEpoch(c.deliverBy, epoch) : epochsToWords(c.deliverWithin)}
            <small>{c.fundedAt > 0 && !fin ? `epoch ${c.deliverBy}` : `${c.deliverWithin} epochs after payment`}</small>
          </dd>
        </div>
        <div>
          <dt>Review · revisions</dt>
          <dd>
            {c.reviewEpochs > 0 ? epochsToWords(c.reviewEpochs) : "none"} · {c.revisionsLeft} left
          </dd>
        </div>
      </dl>

      {secrets.brief ? (
        <p className="fx-p fx-p--muted" style={{ overflowWrap: "anywhere" }}>
          <b style={{ color: "var(--p-ink)", fontWeight: 600 }}>Brief.</b> {secrets.brief}
        </p>
      ) : null}

      {owner && !fin ? (
        link ? (
          <details style={{ marginTop: 12 }}>
            <summary className="fx-link" style={{ display: "inline", cursor: "pointer", fontSize: 14 }}>
              Order link
            </summary>
            <CopyLink value={link} />
          </details>
        ) : (
          <RestoreSecret desk={desk.address} id={c.id} />
        )
      ) : null}

      {owner && (c.status === "FinalSubmitted" || c.status === "Accepted") && secrets.keyHalf ? (
        <ul className="checks">
          <li>
            <span className={keyOk === null ? "mark pend" : keyOk ? "mark" : "mark no"} aria-hidden="true" />
            <span>
              {keyOk === false
                ? "The key half in this browser doesn't match the hash on chain. Claiming with it would be refused."
                : "The key half in this browser matches the hash committed on chain."}{" "}
              <code>{short(c.keyHash, 6, 6)}</code>
            </span>
          </li>
        </ul>
      ) : null}

      {action ? <div className="act">{action}</div> : null}
      {failure ? <ActionFailure failure={failure} onDismiss={() => acts.setFailure(null)} /> : null}
      {last ? <LastTx r={last} /> : null}

      {cancellable ? (
        <div style={{ marginTop: 8 }}>
          <QuietButton onClick={cancel} disabled={!!acts.pending}>
            {mine?.key === k("cancel")
              ? phaseNote(mine)
              : confirmCancel
                ? c.status === "Quoted"
                  ? "Click again to withdraw this quote"
                  : `Click again: cancel and return ${T(c.escrow.balance)} to the client`
                : c.status === "Quoted"
                  ? "Withdraw quote"
                  : "Cancel and refund the client"}
          </QuietButton>
        </div>
      ) : null}
      {canRefund(c, epoch) ? (
        <p className="fx-p fx-p--muted">The deadline has passed: the client can take the escrow back at any time.</p>
      ) : null}
    </article>
  );
}

function RestoreSecret({ desk, id }: { desk: string; id: number }) {
  const [v, setV] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="fx-form"
      style={{ marginTop: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        const p = parseOrderLink(v.trim());
        if (!p || p.desk !== desk || p.id !== id) return setErr(`That isn't the order link for #${id} on this desk.`);
        putOrder(desk, id, { shared: p.shared, brief: p.brief });
        setErr(null);
      }}
    >
      <label className="fx-field">
        <span>The order secret isn&apos;t in this browser. Paste the order link to deliver from here.</span>
        <div className="fx-link-box" style={{ marginTop: 0 }}>
          <input className="fx-input fx-input--mono" value={v} onChange={(e) => setV(e.target.value)} placeholder="https://…/c/component_…#s=…" spellCheck={false} />
          <button type="submit" className="fx-btn fx-btn--ghost">
            Restore
          </button>
        </div>
      </label>
      {err ? <span className="fx-err">{err}</span> : null}
    </form>
  );
}

// ---- deliveries: seal in the browser, upload ciphertext, sign the hash ----

function useObjectUrl(file: File | null) {
  const url = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return url;
}

function FilePick({ label, hint, accept, file, onFile }: { label: string; hint: string; accept?: string; file: File | null; onFile: (f: File | null) => void }) {
  const url = useObjectUrl(file);
  const tooBig = file && file.size > MAX_FILE;
  return (
    <div>
      <label className="fx-file">
        <span className="fx-file-th" style={url ? { backgroundImage: `url(${url})` } : undefined} aria-hidden="true">
          {url ? "" : "+"}
        </span>
        <span className="fx-file-t">
          <b>{label}</b>
          <span>{file ? `${file.name} · ${(file.size / 1024).toFixed(0)} KB` : hint}</span>
        </span>
        <input type="file" accept={accept} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      </label>
      {tooBig ? <span className="fx-err">Files up to 8 MB.</span> : null}
    </div>
  );
}

async function upload(sealed: Uint8Array, name: string, desk: string, id: number, expect: string) {
  const res = await api.upload(sealed, name, { desk, commissionId: id });
  if (res.sha256 !== expect) throw new Error("The stored file's hash doesn't match what this browser sealed. Nothing was signed.");
  return res;
}

function SketchSubmit({ desk, c, secrets, acts, reload }: { desk: DeskView; c: CommissionView; secrets: { shared?: string }; acts: Acts; reload: () => Promise<DeskView | null> }) {
  const [file, setFile] = useState<File | null>(null);
  const key = `${c.id}:submit_sketch`;
  const mine = acts.pending?.key === key ? acts.pending : null;
  if (!secrets.shared) return <WaitRow>Restore the order link above to deliver the sketch.</WaitRow>;
  const go = async () => {
    if (!file || file.size > MAX_FILE || !secrets.shared) return;
    const r = await acts.run({
      key,
      req: { desk: desk.address, method: "submit_sketch", args: { id: c.id } },
      sentence: `#${c.id}: sketch sealed in the browser and committed by hash. The client reviews it now.`,
      id: c.id,
      prepare: async (step) => {
        step("Sealing the sketch in your browser…");
        const sealed = await sealPreview(await file.arrayBuffer(), fromHex(secrets.shared!), `${desk.address}/${c.id}`);
        const hash = await sha256(sealed);
        step("Uploading the sealed bytes…");
        await upload(sealed, "sketch.bin", desk.address, c.id, hash);
        return { preview: hash };
      },
    });
    if (r) await reload();
  };
  return (
    <div className="fx-stack">
      <FilePick label="Sketch" hint="An image. It's sealed with the order secret before upload." accept="image/*" file={file} onFile={setFile} />
      <TurnButton onClick={go} disabled={!file || file.size > MAX_FILE || (!!acts.pending && !mine)} pending={mine ? { label: phaseNote(mine), secs: acts.secs } : null}>
        Seal and submit the sketch
      </TurnButton>
    </div>
  );
}

function FinalSubmit({
  desk,
  c,
  secrets,
  acts,
  reload,
}: {
  desk: DeskView;
  c: CommissionView;
  secrets: { shared?: string };
  acts: Acts;
  reload: () => Promise<DeskView | null>;
}) {
  const [final, setFinal] = useState<File | null>(null);
  const [preview, setPreview] = useState<File | null>(null);
  const key = `${c.id}:submit_final`;
  const mine = acts.pending?.key === key ? acts.pending : null;
  const ready = useMemo(() => !!final && !!preview && final.size <= MAX_FILE && preview.size <= MAX_FILE, [final, preview]);
  const once = useRef(false);
  if (!secrets.shared) return <WaitRow>Restore the order link above to deliver the final.</WaitRow>;
  const go = async () => {
    if (!final || !preview || !ready || !secrets.shared || once.current) return;
    once.current = true;
    const info = `${desk.address}/${c.id}`;
    const shared = fromHex(secrets.shared);
    const r = await acts.run({
      key,
      req: { desk: desk.address, method: "submit_final", args: { id: c.id } },
      sentence: `#${c.id}: final encrypted in the browser; its hash and the key's hash are on chain.`,
      id: c.id,
      prepare: async (step) => {
        step("Encrypting the final in your browser…");
        const prevBuf = await preview.arrayBuffer();
        const prep = await prepareFinal(await final.arrayBuffer(), prevBuf, shared, info);
        const sealedPrev = await sealPreview(prevBuf, shared, info);
        const prevHash = await sha256(sealedPrev);
        if (!putOrder(desk.address, c.id, { keyHalf: prep.keyHalf, keyHash: prep.keyHash }))
          throw new Error("This browser blocks local storage, so it can't keep the key half. Allow site data and try again.");
        step("Uploading the sealed final and preview…");
        await upload(prep.sealed, "final.bin", desk.address, c.id, prep.cipherHash);
        await upload(sealedPrev, "preview.bin", desk.address, c.id, prevHash);
        return { preview: prevHash, cipher: prep.cipherHash, keyHash: prep.keyHash };
      },
    });
    once.current = false;
    if (r) await reload();
  };
  return (
    <div className="fx-stack">
      <FilePick label="Final file" hint="Any file. Encrypted here; the key half stays in this browser." file={final} onFile={setFinal} />
      <FilePick label="Preview for the client" hint="A watermarked or low-res image they review before accepting." accept="image/*" file={preview} onFile={setPreview} />
      <p className="fx-note fx-note--warn">
        <b>Claim from this browser.</b> The key half that unlocks the final is generated and kept here. Clearing site data before you
        claim loses it.
      </p>
      <TurnButton onClick={go} disabled={!ready || (!!acts.pending && !mine)} pending={mine ? { label: phaseNote(mine), secs: acts.secs } : null}>
        Encrypt and submit the final
      </TurnButton>
    </div>
  );
}
