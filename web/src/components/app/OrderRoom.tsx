"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DoneRow, QuietButton, TurnButton, WaitRow } from "@/components/Actions";
import { ArtWindow, type ArtMode } from "@/components/ArtWindow";
import { Chip } from "@/components/Chip";
import { Refused } from "@/components/Refused";
import { StateChip } from "@/components/Screen";
import type { DeskView } from "@/lib/api-types";
import { errorMessage, fetchBytes } from "@/lib/client";
import { fromHex, openFile, openPreview, readSecretFromHash, sealedUrl, sha256, toHex } from "@/lib/crypto";
import { epochsToWords, pct, short, shortAddr, STATUS_LABEL, tari } from "@/lib/format";
import { ActionFailure, LastTx, Receipts, Timeline, WalletStrip } from "./parts";
import { canRefund, FRISKET_ARBITER, inReview, readDesk, refundAfter, relEpoch, reviewEnds, share, sniff, T } from "./lib";
import { NO_SECRETS, getOrder, orderKey, putOrder, useStored, type OrderSecrets } from "./store";
import { useAsyncValue } from "./useAsyncValue";
import { phaseNote, useChainActions, useWallet } from "./useSapient";
import "./app.css";

const enc = new TextEncoder();

type Check = { ok: boolean | null; text: ReactNode };

interface Opened {
  state: "idle" | "loading" | "ok" | "failed";
  url?: string;
  ext?: string;
  image?: boolean;
  error?: string;
  hashOk?: boolean;
}

const IDLE: Opened = { state: "idle" };
const LOADING: Opened = { state: "loading" };

/** Fetches a sealed file by the hash the chain holds, checks it, and opens it in the browser. */
function useSealed(url: string | null, expect: string | null, open: ((sealed: Uint8Array) => Promise<ArrayBuffer>) | null, dep: string): Opened {
  const key = url && expect && open ? `${url}|${dep}` : null;
  const [res, setRes] = useState<{ key: string; o: Opened } | null>(null);
  useEffect(() => {
    if (!key || !url || !open) return;
    let live = true;
    let made: string | null = null;
    (async () => {
      try {
        const sealed = await fetchBytes(url);
        const hashOk = (await sha256(sealed)) === expect;
        if (!hashOk) throw new Error("The stored file doesn't match the hash on chain.");
        const plain = new Uint8Array(await open(sealed));
        const kind = sniff(plain);
        made = URL.createObjectURL(new Blob([plain as BlobPart], { type: kind.mime }));
        if (live) setRes({ key, o: { state: "ok", url: made, ext: kind.ext, image: kind.image, hashOk } });
      } catch (e) {
        const msg =
          e instanceof DOMException && e.name === "OperationError" ? "It didn't open with this secret: the link may be from another order." : errorMessage(e);
        if (live) setRes({ key, o: { state: "failed", error: msg } });
      }
    })();
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
    // `open` and `expect` are derived from `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return IDLE;
  return res?.key === key ? res.o : LOADING;
}

export function OrderRoom({ desk: deskAddr, id }: { desk: string; id: number }) {
  const wallet = useWallet();
  const acts = useChainActions(`order:${deskAddr}:${id}`, "client");
  const [desk, setDesk] = useState<DeskView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const secrets = useStored<OrderSecrets>(orderKey(deskAddr, id), NO_SECRETS);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [wipe, setWipe] = useState(false);
  const [linkMismatch, setLinkMismatch] = useState(false);
  const lastStatus = useRef<string | null>(null);

  // The secret arrives in the #fragment of the order link; keep it so the room works without it next time.
  useEffect(() => {
    // A secret already kept in this browser (for example the artist's own) is never replaced by a
    // link: a different one would only make the deliveries unreadable.
    const s = readSecretFromHash();
    const b = new URLSearchParams(window.location.hash.slice(1)).get("b");
    const kept = getOrder(deskAddr, id);
    if (s && !kept.shared) putOrder(deskAddr, id, { shared: toHex(s), ...(b ? { brief: b } : {}) });
    else if (s && kept.shared !== toHex(s)) setLinkMismatch(true);
  }, [deskAddr, id]);

  /** Applies a fresh read. The final wipes in only when this page watched the claim land. */
  const apply = useCallback(
    (d: DeskView) => {
      const st = d.commissions.find((x) => x.id === id)?.status ?? null;
      if (lastStatus.current && lastStatus.current !== "Completed" && st === "Completed") setWipe(true);
      lastStatus.current = st;
      setDesk(d);
      setErr(null);
    },
    [id],
  );

  const load = useCallback(
    async (quiet = false) => {
      try {
        const d = await readDesk(deskAddr);
        apply(d);
        return d;
      } catch (e) {
        if (!quiet) setErr(errorMessage(e));
        return null;
      }
    },
    [deskAddr, apply],
  );

  useEffect(() => {
    let live = true;
    readDesk(deskAddr).then(
      (d) => live && apply(d),
      (e) => live && setErr(errorMessage(e)),
    );
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [deskAddr, apply, load]);

  const c = desk?.commissions.find((x) => x.id === id) ?? null;
  const shared = secrets.shared ? fromHex(secrets.shared) : null;
  const info = `${deskAddr}/${id}`;

  const briefOk = useAsyncValue(c && secrets.brief ? `${secrets.brief}|${c.brief}` : null, async () => (await sha256(enc.encode(secrets.brief!))) === c!.brief);

  const sketch = useSealed(
    c?.sketchPreview && shared ? sealedUrl(deskAddr, id, c.sketchPreview) : null,
    c?.sketchPreview ?? null,
    shared ? (b) => openPreview(b, shared, info) : null,
    secrets.shared ?? "",
  );
  const preview = useSealed(
    c?.finalPreview && shared ? sealedUrl(deskAddr, id, c.finalPreview) : null,
    c?.finalPreview ?? null,
    shared ? (b) => openPreview(b, shared, info) : null,
    secrets.shared ?? "",
  );
  const keyHalf = c?.keyHalf ?? null;
  const final = useSealed(
    c?.finalCipher && keyHalf && shared ? sealedUrl(deskAddr, id, c.finalCipher) : null,
    c?.finalCipher ?? null,
    shared && keyHalf ? (b) => openFile(b, fromHex(keyHalf), shared, info) : null,
    `${secrets.shared ?? ""}${keyHalf ?? ""}`,
  );
  const keyOk = useAsyncValue(c?.keyHalf && c.keyHash ? `${c.keyHalf}|${c.keyHash}` : null, async () => (await sha256(fromHex(c!.keyHalf!))) === c!.keyHash);

  // The final's image mounts under the preview first, then flips on the next frame so the wipe can run.
  const [shownFinal, setShownFinal] = useState<string | null>(null);
  useEffect(() => {
    if (final.state !== "ok" || !final.url) return;
    const u = final.url;
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setShownFinal(u));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [final.state, final.url]);

  if (err && !desk) {
    return (
      <div className="fx-head" style={{ paddingTop: 40 }}>
        <p className="fx-kicker">Order room</p>
        <h1 className="try-h">This order can&apos;t be read.</h1>
        <div className="fx-ground-err" style={{ marginTop: 24, maxWidth: 640 }}>
          <Refused label="Not found">{err}</Refused>
          <p className="fx-p" style={{ marginTop: 12 }}>
            <button type="button" className="fx-link" onClick={() => void load()}>
              Try again
            </button>
          </p>
        </div>
      </div>
    );
  }
  if (!desk) return <RoomSkeleton />;
  if (!c) {
    return (
      <div className="fx-head" style={{ paddingTop: 40 }}>
        <p className="fx-kicker">
          Order room · <Link href={`/desk/${deskAddr}`}>desk {shortAddr(deskAddr)}</Link>
        </p>
        <h1 className="try-h">No commission #{id} on this desk.</h1>
        <p className="try-sub">The desk has {desk.nextId} commission{desk.nextId === 1 ? "" : "s"}. Check the link the artist sent you.</p>
      </div>
    );
  }

  const epoch = desk.epoch;
  const conn = wallet.conn;
  const pk = conn?.publicKey ?? null;
  const isClient = !!pk && c.client === pk;
  const forOther = !!pk && !!c.client && c.client !== pk;
  const fin = ["Completed", "Refunded", "Cancelled", "Resolved"].includes(c.status);
  const k = (m: string) => `${c.id}:${m}`;
  const mine = acts.pending;
  const pend = (m: string) => (mine?.key === k(m) ? { label: phaseNote(mine), secs: acts.secs } : null);
  const busyElse = (m: string) => !!acts.pending && mine?.key !== k(m);

  const call = async (
    method: "fund" | "approve_sketch" | "request_revision" | "accept" | "dispute" | "refund" | "cancel",
    sentence: string,
    args: Record<string, string | number> = {},
  ) => {
    setConfirm(null);
    const r = await acts.run({ key: k(method), req: { desk: deskAddr, method, args: { id: c.id, ...args } }, sentence, id: c.id });
    if (r) await load(true);
  };
  const ask = (key: string, fn: () => void) => (confirm === key ? fn() : setConfirm(key));

  // ---- the art window ----
  const mode: ArtMode =
    final.state === "ok" && final.image && shownFinal === final.url ? "final" : preview.state === "ok" ? "preview" : sketch.state === "ok" && !c.finalPreview ? "sketch" : "none";
  const loadingArt = [sketch, preview, final].some((x) => x.state === "loading");
  const emptyText = !shared
    ? "Sealed. Open the order link the artist sent you to see deliveries."
    : loadingArt
      ? "Decrypting in your browser…"
      : c.sketchPreview || c.finalPreview
        ? (sketch.error ?? preview.error ?? "Couldn't open the delivery.")
        : "Nothing delivered yet";
  const tag = mode === "final" ? "Final · unmasked by the payment" : mode === "preview" ? "Preview · the final is still encrypted" : mode === "sketch" ? "Sketch · opened in your browser" : "";

  // ---- browser checks ----
  const checks: Check[] = [];
  if (secrets.brief)
    checks.push({ ok: briefOk, text: briefOk === false ? "The brief in your link doesn't match the hash on chain." : "The brief in your link matches the hash on chain." });
  if (c.sketchPreview && shared && sketch.state !== "idle")
    checks.push({
      ok: sketch.state === "ok" ? true : sketch.state === "failed" ? false : null,
      text: sketch.state === "failed" ? `Sketch: ${sketch.error}` : <>Sketch matches its hash on chain <code>{short(c.sketchPreview, 6, 6)}</code> and opened with your secret.</>,
    });
  if (c.finalPreview && shared && preview.state !== "idle")
    checks.push({
      ok: preview.state === "ok" ? true : preview.state === "failed" ? false : null,
      text: preview.state === "failed" ? `Preview: ${preview.error}` : <>Preview matches its hash on chain <code>{short(c.finalPreview, 6, 6)}</code>.</>,
    });
  if (c.finalCipher && !keyHalf)
    checks.push({ ok: null, text: <>The final is stored encrypted, committed as <code>{short(c.finalCipher, 6, 6)}</code>. Its key appears on chain only when the artist is paid.</> });
  if (keyHalf) checks.push({ ok: keyOk, text: <>The key half revealed by the payment matches the hash committed with the final <code>{short(c.keyHash, 6, 6)}</code>.</> });
  if (keyHalf && shared && final.state !== "idle")
    checks.push({
      ok: final.state === "ok" ? true : final.state === "failed" ? false : null,
      text: final.state === "failed" ? `Final: ${final.error}` : "Decrypted in your browser with the key the payment revealed.",
    });

  // ---- the client's next action ----
  const refundable = canRefund(c, epoch);
  const after = refundAfter(c);
  let action: ReactNode = null;
  let secondary: ReactNode = null;
  const needConnect = !conn && !fin && c.status !== "Disputed";

  if (needConnect && wallet.phase === "missing") {
    action = null;
  } else if (needConnect) {
    action = (
      <TurnButton onClick={() => void wallet.connect()} disabled={wallet.phase === "checking" || wallet.phase === "connecting"}>
        {wallet.phase === "connecting" ? "Check the Sapient popup" : c.status === "Quoted" ? `Connect Sapient to pay ${T(c.price)}` : "Connect Sapient to act on this order"}
      </TurnButton>
    );
  } else if (forOther && c.status !== "Completed") {
    action = <WaitRow>This order belongs to another wallet. Connect the wallet the artist quoted.</WaitRow>;
  } else {
    switch (c.status) {
      case "Quoted":
        action = (
          <TurnButton onClick={() => call("fund", `#${c.id}: paid ${tari(c.price)} TARI into the artist's escrow.`, { client: pk!, clientAccount: conn!.account, amount: c.price })} pending={pend("fund")} disabled={busyElse("fund")}>
            Pay {T(c.price)} into escrow
          </TurnButton>
        );
        if (isClient)
          secondary = (
            <QuietButton onClick={() => ask("cancel", () => call("cancel", `#${c.id}: quote declined.`))} disabled={!!acts.pending}>
              {pend("cancel") ? phaseNote(mine!) : confirm === "cancel" ? "Click again to decline this quote" : "Decline the quote"}
            </QuietButton>
          );
        break;
      case "Funded":
      case "SketchApproved":
        action = refundable ? (
          <TurnButton onClick={() => call("refund", `#${c.id}: deadline passed; ${tari(c.escrow.balance)} TARI returned to you.`)} pending={pend("refund")} disabled={busyElse("refund")}>
            The deadline passed: take back {T(c.escrow.balance)}
          </TurnButton>
        ) : (
          <WaitRow>
            {c.status === "Funded" && c.sketchBps > 0 ? "The artist is sketching." : "The artist is finishing the final."} Due {relEpoch(c.deliverBy, epoch)}.
          </WaitRow>
        );
        break;
      case "SketchSubmitted":
        if (isClient && inReview(c, epoch)) {
          action = (
            <TurnButton onClick={() => call("approve_sketch", `#${c.id}: sketch approved; ${tari(share(c.price, c.sketchBps))} TARI released to the artist.`)} pending={pend("approve_sketch")} disabled={busyElse("approve_sketch")}>
              Approve the sketch · releases {T(share(c.price, c.sketchBps))}
            </TurnButton>
          );
          secondary = reviewMore();
        } else {
          action = <WaitRow>The review window closed {relEpoch(reviewEnds(c), epoch)}; the sketch share can now be released.</WaitRow>;
        }
        break;
      case "FinalSubmitted":
        if (isClient && inReview(c, epoch)) {
          action = (
            <TurnButton onClick={() => call("accept", `#${c.id}: final accepted. The artist's claim will pay them and reveal the key.`)} pending={pend("accept")} disabled={busyElse("accept")}>
              Accept the final
            </TurnButton>
          );
          secondary = reviewMore();
        } else {
          action = refundable ? (
            <TurnButton onClick={() => call("refund", `#${c.id}: the artist never claimed; ${tari(c.escrow.balance)} TARI returned to you.`)} pending={pend("refund")} disabled={busyElse("refund")}>
              Unclaimed: take back {T(c.escrow.balance)}
            </TurnButton>
          ) : (
            <WaitRow>Review window closed. The artist&apos;s claim pays them and unmasks your file in one transaction.</WaitRow>
          );
        }
        break;
      case "Accepted":
        action = refundable ? (
          <TurnButton onClick={() => call("refund", `#${c.id}: the artist never claimed; ${tari(c.escrow.balance)} TARI returned to you.`)} pending={pend("refund")} disabled={busyElse("refund")}>
            Unclaimed: take back {T(c.escrow.balance)}
          </TurnButton>
        ) : (
          <WaitRow>Accepted. The artist&apos;s claim pays them and unmasks your file in the same transaction.</WaitRow>
        );
        break;
      case "Completed":
      case "Resolved":
        if (final.state === "ok" && final.url)
          action = (
            <DoneRow href={final.url} download={`frisket-${c.id}.${final.ext}`}>
              Download the final ({final.ext?.toUpperCase()})
            </DoneRow>
          );
        else if (c.status === "Resolved") action = <DoneRow>Resolved: {T(c.paidToArtist)} to the artist, {T(c.returnedToClient)} back to you.</DoneRow>;
        else if (!shared) action = null;
        else if (final.state === "failed") action = <Refused label="Didn't open">{final.error}</Refused>;
        else action = <WaitRow>Decrypting the final in your browser…</WaitRow>;
        break;
      case "Refunded":
        action = <DoneRow>{T(c.returnedToClient)} went back to the client.</DoneRow>;
        break;
      case "Cancelled":
        action = <DoneRow>Cancelled{c.returnedToClient !== "0" ? `; ${T(c.returnedToClient)} went back to the client` : ""}.</DoneRow>;
        break;
      case "Disputed":
        action = <WaitRow>Disputed. The arbiter decides how the escrow splits.</WaitRow>;
        break;
    }
  }

  function reviewMore() {
    const left = c!.revisionsLeft;
    return (
      <div className="fx-actions-2">
        <QuietButton
          onClick={() => ask("revise", () => call("request_revision", `#${c!.id}: revision requested; ${left - 1} left.`))}
          disabled={left === 0 || !!acts.pending}
        >
          {pend("request_revision") ? phaseNote(mine!) : left === 0 ? "No revisions left" : confirm === "revise" ? "Click again to ask" : `Ask for a revision · ${left} left`}
        </QuietButton>
        <QuietButton onClick={() => ask("dispute", () => call("dispute", `#${c!.id}: disputed; the arbiter now decides the split.`))} disabled={!desk!.arbiter || !!acts.pending}>
          {pend("dispute") ? phaseNote(mine!) : !desk!.arbiter ? "No arbiter on this desk" : confirm === "dispute" ? "Click again to dispute" : "Dispute"}
        </QuietButton>
      </div>
    );
  }

  const sub =
    c.status === "Quoted"
      ? `The artist quoted ${T(c.price)}. Paying puts it in escrow on their desk, not in their pocket.`
      : c.status === "Completed"
        ? "Paid and unmasked. The claim that paid the artist put the key on chain."
        : c.status === "Refunded"
          ? "The deadline passed and the escrow went back to the client."
          : `${T(c.escrow.balance)} is held in escrow. ${c.paidToArtist !== "0" ? `${T(c.paidToArtist)} has been released to the artist.` : "Nothing has been released yet."}`;

  return (
    <>
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">
            Order room · <Link href={`/desk/${deskAddr}`}>desk {shortAddr(deskAddr)}</Link>
          </p>
          <h1 className="try-h">Commission #{c.id}</h1>
          <p className="try-sub">{sub}</p>
        </div>
        <div className="run-meta">
          <span>
            Epoch <code>{epoch}</code> · mainnet
          </span>
          <button type="button" className="ulink" onClick={() => void load()}>
            Refresh from the chain
          </button>
        </div>
      </header>

      <div className="fx-grid fx-grid--room">
        <div className="fx-col">
          <article className="panel fx-panel fx-art" aria-labelledby="art-h">
            <div className="ph" style={{ marginBottom: 14 }}>
              <h2 className="role" id="art-h">
                Your commission
                <span className="order">{shared ? "Deliveries open in this browser only." : "The order link is needed to see deliveries."}</span>
                {linkMismatch ? (
                  <span className="order" role="alert">
                    This link carries a different secret from the one kept in this browser, so the kept one is used.
                  </span>
                ) : null}
              </h2>
              <StateChip state={STATUS_LABEL[c.status]} tone={fin ? "fin" : c.status === "Quoted" ? "idle" : "live"} />
            </div>
            <ArtWindow mode={mode} src={{ sketch: sketch.url, preview: preview.url, final: final.image ? final.url : null }} tag={tag} wipe={wipe} empty={emptyText} finalAlt={`The final for commission #${c.id}`} />

            {!shared ? (
              <p className="fx-note fx-note--warn">
                <b>Open the order link the artist sent you.</b> Sketches, previews and the final are sealed with a secret that travels only in
                that link, after the #. Frisket&apos;s server never sees it, so it can&apos;t show them to you either.
              </p>
            ) : null}

            {checks.length ? (
              <ul className="checks" aria-label="Checks your browser ran">
                {checks.map((x, i) => (
                  <li key={i}>
                    <span className={x.ok === null ? "mark pend" : x.ok ? "mark" : "mark no"} aria-hidden="true" />
                    <span>{x.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {!fin || wallet.phase === "connected" ? (
              <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--p-hair)" }}>
                <WalletStrip wallet={wallet} role="client" hideConnect />
              </div>
            ) : null}
            {action ? <div className="act">{action}</div> : null}
            {secondary ? <div style={{ marginTop: 8 }}>{secondary}</div> : null}
            {acts.failure ? <ActionFailure failure={acts.failure} onDismiss={() => acts.setFailure(null)} /> : null}
            {acts.receipts[0] ? <LastTx r={acts.receipts[0]} /> : null}
            {after !== null && !refundable && !fin && c.status !== "Quoted" ? (
              <p className="fx-p fx-p--muted">
                If the artist misses it, you can take the escrow back after epoch <code>{after}</code> ({relEpoch(after + 1, epoch)}). Nobody can stop
                that call.
              </p>
            ) : null}
          </article>
        </div>

        <div className="fx-col">
          <article className="panel fx-panel" aria-labelledby="t-h">
            <div className="ph">
              <h2 className="role" id="t-h">
                Terms
                <span className="order">Held by the desk contract on Tari Ootle mainnet.</span>
              </h2>
            </div>
            <p className="say" style={{ minHeight: 0 }}>
              <Chip mono>{tari(c.price)} TARI</Chip> into escrow.{" "}
              {c.sketchBps > 0 ? (
                <>
                  Approving the sketch releases <Chip mono>{pct(c.sketchBps)}</Chip>; the rest pays out in the transaction that reveals the final&apos;s key.
                </>
              ) : (
                <>All of it pays out in the transaction that reveals the final&apos;s key.</>
              )}
            </p>
            <dl className="fx-facts">
              <div>
                <dt>Held in escrow</dt>
                <dd>{T(c.escrow.balance)}</dd>
              </div>
              <div>
                <dt>Released to the artist</dt>
                <dd>{T(c.paidToArtist)}</dd>
              </div>
              <div>
                <dt>{c.fundedAt > 0 && !fin ? "Final due" : "Delivery"}</dt>
                <dd>
                  {fin
                    ? `within ${epochsToWords(c.deliverWithin)} of payment`
                    : c.fundedAt > 0
                      ? relEpoch(c.deliverBy, epoch)
                      : `within ${epochsToWords(c.deliverWithin)} of payment`}
                  <small>{c.fundedAt > 0 && !fin ? `epoch ${c.deliverBy}` : `${c.deliverWithin} epochs`}</small>
                </dd>
              </div>
              <div>
                <dt>Review window</dt>
                <dd>
                  {c.reviewEpochs > 0 ? `${epochsToWords(c.reviewEpochs)} per delivery` : "None: accepted on delivery"}
                  {c.submittedAt > 0 && (c.status === "SketchSubmitted" || c.status === "FinalSubmitted") ? (
                    <small>closes epoch {reviewEnds(c)}</small>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt>Revisions left</dt>
                <dd>{c.revisionsLeft}</dd>
              </div>
              <div>
                <dt>Disputes</dt>
                <dd>{desk.arbiter === FRISKET_ARBITER ? "Frisket mediation" : desk.arbiter ? `Arbiter ${short(desk.arbiter)}` : "No arbiter"}</dd>
              </div>
            </dl>
            {secrets.brief ? (
              <p className="fx-p" style={{ overflowWrap: "anywhere" }}>
                <b style={{ fontWeight: 600 }}>Brief.</b> {secrets.brief}
              </p>
            ) : (
              <p className="fx-p fx-p--muted">
                Brief hash on chain <code>{short(c.brief, 6, 6)}</code>. The text travels in the order link.
              </p>
            )}
            <h3 className="fx-h3">Progress</h3>
            <Timeline c={c} />
          </article>

          <Receipts
            receipts={acts.receipts}
            pending={acts.pending}
            secs={acts.secs}
            fresh={acts.fresh}
            signer="you"
            empty="Your payment and approvals will land here with their explorer links."
          />
        </div>
      </div>
    </>
  );
}

export function RoomSkeleton() {
  return (
    <div aria-busy="true" aria-label="Reading the order from mainnet">
      <header className="try-head fx-head">
        <div>
          <p className="fx-kicker">Order room</p>
          <h1 className="try-h">Reading the chain…</h1>
        </div>
      </header>
      <div className="fx-grid fx-grid--room">
        <div className="fx-skel" style={{ minHeight: 520 }} />
        <div className="fx-skel" style={{ minHeight: 420 }} />
      </div>
    </div>
  );
}

