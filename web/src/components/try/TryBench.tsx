"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DoneRow, QuietButton, TurnButton, WaitRow } from "@/components/Actions";
import { ArtWindow, type ArtMode } from "@/components/ArtWindow";
import { Chip } from "@/components/Chip";
import { DeskMeter } from "@/components/DeskMeter";
import { FileRow, type FileStage } from "@/components/FileRow";
import { Refused } from "@/components/Refused";
import { Roll } from "@/components/Roll";
import { rvDelay } from "@/components/rv";
import { Say, Screen, type Side } from "@/components/Screen";
import { PendingReceipt, TxReceipt } from "@/components/TxReceipt";
import type { CommissionView, SandboxAction, SandboxStartResponse, SandboxStepRequest, Status, TxView } from "@/lib/api-types";
import { api, ApiError, errorMessage, fetchBytes, MOCK } from "@/lib/client";
import { fromHex, openFile, prepareFinal, randomBytes, sha256 } from "@/lib/crypto";
import { cx, epochsToWords, isRefused, pct, short, shortAddr, STATUS_LABEL, tari, tariFixed } from "@/lib/format";

const TIER = "Bust, flat colour";
const CONSTRUCTION = "/art/construction.svg";

type Act = SandboxAction | "start";

const SIDE_OF: Record<Act, Side> = {
  start: "artist",
  fund: "client",
  submit_sketch: "artist",
  approve_sketch: "client",
  request_revision: "client",
  submit_final: "artist",
  accept: "client",
  wrong_key: "artist",
  claim: "artist",
};
const METHOD_OF = (a: Act) => (a === "start" ? "quote" : a === "wrong_key" ? "claim" : a);

/** How far along the happy path a status is (for the terms checkmarks). */
const RANK: Partial<Record<Status, number>> = {
  Quoted: 0,
  Funded: 1,
  SketchSubmitted: 2,
  SketchApproved: 3,
  FinalSubmitted: 4,
  Accepted: 5,
  Completed: 6,
};

interface Busy {
  action: Act;
  side: Side;
  method: string;
  sub?: string;
  startedAt: number;
}
interface Failure {
  message: string;
  action: Act | null;
  conflict: boolean;
}
interface Row {
  tx: TxView;
  sentence: ReactNode;
}
interface ClientOpen {
  phase: "verifying" | "open" | "failed";
  keyOk?: boolean;
  cipherOk?: boolean;
  url?: string;
  error?: string;
}

const ab = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

function sentenceFor(tx: TxView, before: CommissionView | null, after: CommissionView | null, wrongKey: boolean): ReactNode {
  const released = before && after ? BigInt(after.paidToArtist) - BigInt(before.paidToArtist) : BigInt(0);
  if (isRefused(tx)) {
    return wrongKey ? "The artist tried to claim with a wrong key. Nothing moved." : `The ${tx.signer} tried ${tx.method}. Nothing moved.`;
  }
  switch (tx.method) {
    case "quote":
      return after ? `The artist quoted ${tari(after.price)} TARI for order #${after.id}.` : "The artist sent a quote.";
    case "fund":
      return after ? `The client funded the desk: ${tari(after.price)} TARI held.` : "The client funded the desk.";
    case "submit_sketch":
      return "The artist submitted the sketch; its hash is on chain.";
    case "approve_sketch":
      return `The client approved the sketch; ${tari(released)} TARI released.`;
    case "request_revision":
      return "The client asked for a revision.";
    case "submit_final":
      return "The artist submitted the final, encrypted: preview, cipher and key hashes on chain.";
    case "accept":
      return "The client accepted the final.";
    case "claim":
      return `The artist claimed ${tari(released)} TARI; the key half is public and the file opened.`;
    default:
      return null;
  }
}

export function TryBench() {
  const [run, setRun] = useState<SandboxStartResponse | null>(null);
  const [c, setC] = useState<CommissionView | null>(null);
  const [balances, setBalances] = useState<{ artist: string; client: string; escrow: string } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [fail, setFail] = useState<Failure | null>(null);
  const [refusal, setRefusal] = useState<TxView | null>(null);
  const [take, setTake] = useState<"trying" | "refused" | null>(null);
  const [opened, setOpened] = useState<ClientOpen | null>(null);
  const [flash, setFlash] = useState(false);
  const [delta, setDelta] = useState<string | null>(null);
  const [wipe, setWipe] = useState(false);
  const [now, setNow] = useState(0);
  const [showAll, setShowAll] = useState(false);

  // What only the browser holds. In a real order the shared secret rides in the link's #fragment;
  // the key half stays with the artist until claim publishes it.
  const secrets = useRef<{ shared: Uint8Array | null; keyHalf: string | null; sealedUrl: string | null }>({
    shared: null,
    keyHalf: null,
    sealedUrl: null,
  });
  const clientRef = useRef<HTMLElement>(null);
  const artistRef = useRef<HTMLElement>(null);
  const discRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const turnRef = useRef<HTMLButtonElement>(null);
  const timers = useRef(new Set<number>());
  const objectUrl = useRef<string | null>(null);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  }, []);

  useEffect(() => {
    const set = timers.current;
    return () => {
      set.forEach((id) => clearTimeout(id));
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);

  // the seconds counter on whatever is being signed
  useEffect(() => {
    if (!busy) return;
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 250);
    const first = window.setTimeout(tick, 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, [busy]);

  const reduce = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* the disc runs down the rail onto the newest receipt */
  const travel = useCallback(() => {
    const disc = discRef.current;
    const list = listRef.current;
    if (!disc || !list || reduce() || typeof disc.animate !== "function" || getComputedStyle(disc).display === "none") return;
    const dist = Math.max(40, list.getBoundingClientRect().top - disc.getBoundingClientRect().top + 8);
    disc.animate(
      [
        { transform: "translateY(0)", opacity: 0 },
        { transform: `translateY(${dist * 0.08}px)`, opacity: 1, offset: 0.1 },
        { transform: `translateY(${dist}px)`, opacity: 1, offset: 0.92 },
        { transform: `translateY(${dist}px)`, opacity: 0 },
      ],
      { duration: 820, easing: "cubic-bezier(.65,0,.35,1)" },
    );
  }, []);

  const landed = useCallback(
    (tx: TxView, before: CommissionView | null, after: CommissionView, wrongKey: boolean) => {
      setRows((r) => [{ tx, sentence: sentenceFor(tx, before, after, wrongKey) }, ...r]);
      setFresh(tx.txId);
      later(() => setFresh((f) => (f === tx.txId ? null : f)), 2200);
      setC(after);
      travel();
      if (!isRefused(tx)) {
        setFlash(true);
        later(() => setFlash(false), 520);
        const gain = before ? BigInt(after.paidToArtist) - BigInt(before.paidToArtist) : BigInt(0);
        if (gain > BigInt(0)) {
          setDelta(`+${tari(gain)}`);
          later(() => setDelta(null), 2400);
        }
      }
    },
    [later, travel],
  );

  /** The client's side of claim: take the key half from the chain's answer, check it, open the file. */
  const openForClient = useCallback(async (after: CommissionView, desk: string) => {
    const { shared, sealedUrl } = secrets.current;
    setOpened({ phase: "verifying" });
    try {
      if (!after.keyHalf) throw new Error("The claim committed, but the commission doesn't show a key half yet. Refresh from chain.");
      if (!shared || !sealedUrl) throw new Error("This tab no longer holds the order link's secret, so it can't decrypt the file.");
      const keyBytes = fromHex(after.keyHalf);
      const keyOk = (await sha256(keyBytes)) === after.keyHash;
      const sealed = await fetchBytes(sealedUrl);
      const cipherOk = (await sha256(sealed)) === after.finalCipher;
      const plain = await openFile(sealed, keyBytes, shared, `${desk}/${after.id}`);
      const url = URL.createObjectURL(new Blob([plain], { type: "image/png" }));
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = url;
      setWipe(!reduce());
      setOpened({ phase: "open", keyOk, cipherOk, url });
    } catch (e) {
      setOpened({ phase: "failed", error: e instanceof DOMException ? "The file didn't decrypt with this key." : errorMessage(e) });
    }
  }, []);

  const start = useCallback(async () => {
    if (busy) return;
    setFail(null);
    setBusy({ action: "start", side: "artist", method: "quote", startedAt: Date.now() });
    try {
      const r = await api.sandboxStart();
      secrets.current = { shared: null, keyHalf: null, sealedUrl: null };
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
      setOpened(null);
      setWipe(false);
      setRefusal(null);
      setTake(null);
      setBalances(null);
      setShowAll(false);
      setRun(r);
      setC(r.commission);
      const startRows = [...r.txs].reverse().map((tx) => ({ tx, sentence: sentenceFor(tx, null, r.commission, false) }));
      setRows(startRows);
      if (r.txs.length) {
        const last = r.txs[r.txs.length - 1].txId;
        setFresh(last);
        later(() => setFresh((f) => (f === last ? null : f)), 2200);
        travel();
      }
      setFlash(true);
      later(() => setFlash(false), 520);
    } catch (e) {
      setFail({ message: errorMessage(e), action: "start", conflict: false });
    } finally {
      setBusy(null);
    }
  }, [busy, later, travel]);

  const step = useCallback(
    async (action: SandboxAction) => {
      if (!run || !c || busy) return;
      const side = SIDE_OF[action];
      const method = METHOD_OF(action);
      const t0 = Date.now();
      setFail(null);
      setTake(null);
      setBusy({ action, side, method, startedAt: t0 });
      const req: SandboxStepRequest = {
        runId: run.runId,
        token: run.token,
        desk: run.desk,
        commissionId: run.commissionId,
        action,
      };
      try {
        if (action === "submit_sketch") {
          setBusy({ action, side, method, startedAt: t0, sub: "Hashing the sketch" });
          req.previewHash = await sha256(await fetchBytes(run.art.sketch));
        }
        if (action === "submit_final") {
          setBusy({ action, side, method, startedAt: t0, sub: "Encrypting in your browser" });
          const [finalBytes, previewBytes] = await Promise.all([fetchBytes(run.art.final), fetchBytes(run.art.preview)]);
          const shared = randomBytes(32);
          const prep = await prepareFinal(ab(finalBytes), ab(previewBytes), shared, `${run.desk}/${run.commissionId}`);
          setBusy({ action, side, method, startedAt: t0, sub: `Uploading ${Math.round(prep.sealed.length / 1024)} KB of ciphertext` });
          const up = await api.upload(prep.sealed, `frisket-${run.commissionId}-final.bin`, {
            desk: run.desk,
            commissionId: run.commissionId,
            token: run.token,
          });
          if (up.sha256 !== prep.cipherHash) throw new Error("The stored file doesn't match its cipher hash. Nothing was signed.");
          secrets.current = { shared, keyHalf: prep.keyHalf, sealedUrl: up.url };
          req.previewHash = prep.previewHash;
          req.cipherHash = prep.cipherHash;
          req.keyHash = prep.keyHash;
          setBusy({ action, side, method, startedAt: t0 });
        }
        if (action === "claim") {
          if (!secrets.current.keyHalf) throw new Error("This tab no longer holds the key half it sealed the final with. Start a new commission.");
          req.keyHalf = secrets.current.keyHalf;
        }
        const res = await api.sandboxStep(req);
        const before = c;
        setBalances(res.balances);
        landed(res.tx, before, res.commission, action === "wrong_key");
        if (isRefused(res.tx)) {
          setRefusal(res.tx);
        } else {
          setRefusal(null);
          if (action === "claim") void openForClient(res.commission, run.desk);
        }
      } catch (e) {
        const conflict = e instanceof ApiError && e.status === 409;
        setFail({ message: errorMessage(e), action, conflict: conflict || (e instanceof ApiError && e.status === 408) });
      } finally {
        setBusy(null);
      }
    },
    [busy, c, landed, openForClient, run],
  );

  const resync = useCallback(async () => {
    if (!run || busy) return;
    setFail(null);
    try {
      const desk = await api.desk(run.desk);
      const latest = desk.commissions.find((x) => x.id === run.commissionId);
      if (!latest) throw new Error("The commission isn't on the desk yet. Try again in a few seconds.");
      setC(latest);
      if (latest.status === "Completed" && !opened) void openForClient(latest, run.desk);
    } catch (e) {
      setFail({ message: errorMessage(e), action: null, conflict: false });
    }
  }, [busy, openForClient, opened, run]);

  /** The client tries to open the sealed final before the claim: real AES-GCM, and it fails. */
  const tryTake = useCallback(async () => {
    const { shared, sealedUrl } = secrets.current;
    if (!run || !c || !sealedUrl || !shared) return;
    setTake("trying");
    try {
      const sealed = await fetchBytes(sealedUrl);
      // The client has the link's secret but not the key half: it isn't on chain until claim.
      await openFile(sealed, new Uint8Array(32), shared, `${run.desk}/${run.commissionId}`);
      setTake(null);
    } catch {
      setTake("refused");
    }
  }, [c, run]);

  // After each step: focus the next glowing button; on narrow screens bring its screen into view.
  const status = c?.status ?? null;
  const turn: Side | null = !run
    ? "artist"
    : status === "Quoted" || status === "SketchSubmitted" || status === "FinalSubmitted"
      ? "client"
      : status === "Funded" || status === "SketchApproved" || status === "Accepted"
        ? "artist"
        : null;
  useEffect(() => {
    if (busy || !run || !turn) return;
    const panel = turn === "client" ? clientRef.current : artistRef.current;
    if (!panel) return;
    if (window.matchMedia("(max-width: 1100px)").matches) {
      const r = panel.getBoundingClientRect();
      if (r.top > window.innerHeight * 0.6 || r.bottom < 80) {
        panel.scrollIntoView({ behavior: reduce() ? "auto" : "smooth", block: "start" });
      }
    }
    turnRef.current?.focus({ preventScroll: true });
  }, [turn, busy, run, status]);

  /* ---------- derived view ---------- */
  const price = c?.price ?? run?.price ?? null;
  const priceT = price ? `${tari(price)} TARI` : "";
  const sketchPart = c ? (BigInt(c.price) * BigInt(c.sketchBps)) / BigInt(10_000) : BigInt(0);
  const rest = c ? BigInt(c.price) - sketchPart : BigInt(0);
  const escrow = c?.escrow.balance ?? "0";
  const rank = status ? (RANK[status] ?? -1) : -1;
  const secs = busy ? Math.max(0, Math.floor((now - busy.startedAt) / 1000)) : 0;
  const ended = status === "Completed" || status === "Refunded" || status === "Cancelled" || status === "Resolved";
  const order = run ? `Order #${run.commissionId} · ${TIER}` : TIER;
  const stateName = status ? STATUS_LABEL[status] : "Not started";
  const tone = status === "Completed" ? "fin" : status ? "live" : "idle";
  const disabled = !!busy;
  // one wrong-key attempt per run is enough to show the refusal (the sandbox allows exactly one)
  const wrongTried = rows.some((r) => r.tx.method.startsWith("claim") && isRefused(r.tx));

  const pendingFor = (a: Act) =>
    busy && busy.action === a
      ? {
          label: busy.sub ? (
            <>{busy.sub}</>
          ) : (
            <>
              Signing <code>{busy.method}</code>
            </>
          ),
          secs,
        }
      : null;

  /* client screen */
  let artMode: ArtMode = "none";
  let artTag = "";
  if (status === "SketchSubmitted") artTag = "Sketch";
  if (status === "SketchSubmitted" || status === "SketchApproved") artMode = "sketch";
  if (status === "SketchApproved") artTag = "Sketch · approved";
  if (status === "FinalSubmitted" || status === "Accepted" || status === "Completed") artMode = "preview";
  if (status === "FinalSubmitted") artTag = "Preview only · encrypted";
  if (status === "Accepted" || status === "Completed") artTag = "Preview only · key not revealed";
  if (status === "Completed" && opened?.phase === "open") {
    artMode = "final";
    artTag = "Decrypted in your browser";
  }

  let clientSay: ReactNode;
  switch (status) {
    case null:
      clientSay = <>Start a commission on the artist&apos;s side. You fund it from here, and every step after that is one of yours or one of theirs.</>;
      break;
    case "Quoted":
      clientSay = (
        <>
          The artist quoted <Chip>{TIER}</Chip> at <Chip mono>{priceT}</Chip>. The sketch releases <Chip mono>{pct(c!.sketchBps)}</Chip>; delivery within{" "}
          <Chip mono>{c!.deliverWithin} epochs</Chip> (about {epochsToWords(c!.deliverWithin)}).
        </>
      );
      break;
    case "Funded":
      clientSay = (
        <>
          Your <Chip mono>{priceT}</Chip> is held in the artist&apos;s desk, not paid out. Delivery is due by epoch <Chip mono>{c!.deliverBy}</Chip>.
        </>
      );
      break;
    case "SketchSubmitted":
      clientSay = (
        <>
          The sketch is in. Approving it releases <Chip mono>{tari(sketchPart)} TARI</Chip> to the artist.
          {c!.reviewEpochs > 0 && c!.revisionsLeft > 0 ? ` Or ask for a revision (${c!.revisionsLeft} left).` : ""}
        </>
      );
      break;
    case "SketchApproved":
      clientSay = (
        <>
          Approved. The other <Chip mono>{tari(rest)} TARI</Chip> stays in the desk until your final opens.
        </>
      );
      break;
    case "FinalSubmitted":
      clientSay = (
        <>
          The final is in, encrypted. You hold a <Chip>watermarked preview</Chip> until the artist is paid.
        </>
      );
      break;
    case "Accepted":
      clientSay = (
        <>
          Accepted. The artist&apos;s claim pays <Chip mono>{tari(escrow)} TARI</Chip> and reveals your key in one transaction.
        </>
      );
      break;
    case "Completed":
      clientSay =
        opened?.phase === "open" ? (
          <>Decrypted in your browser with the key the payment revealed.</>
        ) : opened?.phase === "failed" ? (
          <Refused label="Not opened">{opened.error}</Refused>
        ) : (
          <>The claim revealed the key half. Checking it against the chain and opening your file…</>
        );
      break;
    default:
      clientSay = <>This commission ended as {STATUS_LABEL[status]}.</>;
  }
  if (take === "refused" && (status === "FinalSubmitted" || status === "Accepted")) {
    clientSay = (
      <Refused>
        Download full-res: the file is sealed, and its key half isn&apos;t on chain until the claim pays the artist.
      </Refused>
    );
  }

  let clientAct: ReactNode;
  if (turn === "client" && run) {
    const main: SandboxAction = status === "Quoted" ? "fund" : status === "SketchSubmitted" ? "approve_sketch" : "accept";
    const label = main === "fund" ? `Fund ${priceT}` : main === "approve_sketch" ? "Approve sketch" : "Accept final";
    // A zero-epoch review window is closed the moment the work lands, so the chain would refuse it.
    const canRevise = (status === "SketchSubmitted" || status === "FinalSubmitted") && (c?.revisionsLeft ?? 0) > 0 && (c?.reviewEpochs ?? 0) > 0;
    const revPending = pendingFor("request_revision");
    clientAct = (
      <>
        <TurnButton btnRef={turnRef} onClick={() => step(main)} pending={pendingFor(main)} disabled={disabled}>
          {label}
        </TurnButton>
        {canRevise ? (
          <QuietButton onClick={() => step("request_revision")} disabled={disabled}>
            {revPending ? (
              <>
                Signing <code>request_revision</code> · {revPending.secs} s
              </>
            ) : (
              "Request a revision"
            )}
          </QuietButton>
        ) : null}
      </>
    );
  } else if (status === "Completed" && opened?.phase === "open" && opened.url) {
    clientAct = (
      <DoneRow href={opened.url} download={`frisket-order-${run?.commissionId ?? ""}-final.png`}>
        Download full-res
      </DoneRow>
    );
  } else if (ended) {
    clientAct = <DoneRow>{status === "Completed" ? "Paid and unmasked" : STATUS_LABEL[status!]}</DoneRow>;
  } else {
    clientAct = <WaitRow>Waiting for the artist</WaitRow>;
  }

  /* artist screen */
  let file: { stage: FileStage; title: string; code?: string | null } = { stage: "none", title: "Nothing drawn yet" };
  if (status === "Funded") file = { stage: "construction", title: "Sketch in progress" };
  if (status === "SketchSubmitted") file = { stage: "sketch", title: "Sketch delivered", code: `preview_hash ${short(c!.sketchPreview, 6, 6)}` };
  if (status === "SketchApproved") file = { stage: "sketch", title: "Sketch approved", code: `preview_hash ${short(c!.sketchPreview, 6, 6)}` };
  if (status === "FinalSubmitted" || status === "Accepted")
    file = { stage: "final", title: status === "Accepted" ? "Final accepted" : "Final delivered, encrypted", code: `key_hash ${short(c!.keyHash, 6, 6)}` };
  if (status === "Completed") file = { stage: "final", title: "Key revealed with the payment", code: "sha256(key_half) = key_hash" };

  let artistSay: ReactNode;
  switch (status) {
    case null:
      artistSay = <>Send the client a quote. It opens a commission on your desk; you draw nothing until it is funded.</>;
      break;
    case "Quoted":
      artistSay = <>Quote sent. You draw nothing until the client funds your desk.</>;
      break;
    case "Funded":
      artistSay = (
        <>
          Funded. The client&apos;s <Chip mono>{priceT}</Chip> is in your desk before you draw a line.
        </>
      );
      break;
    case "SketchSubmitted":
      artistSay = (
        <>
          Sketch sent. Approval, or the review window lapsing, releases <Chip mono>{tari(sketchPart)} TARI</Chip> to you.
        </>
      );
      break;
    case "SketchApproved":
      artistSay = (
        <>
          <Chip mono>{tari(sketchPart)} TARI</Chip> released to you. The final goes out encrypted: your browser seals it and keeps the key half.
        </>
      );
      break;
    case "FinalSubmitted":
      artistSay = (
        <>
          Final sent. The chain holds its <Chip mono>key_hash</Chip>; the client sees only the preview.
        </>
      );
      break;
    case "Accepted":
      artistSay = refusal ? (
        <Refused>
          The chain refused it: <q>{refusal.reason ?? "rejected"}</q>. Nothing moved.
        </Refused>
      ) : (
        <>Accepted. Claim with your key half: it pays you and opens their file at once.</>
      );
      break;
    case "Completed":
      artistSay = (
        <>
          Paid in full. Your key half checked against <Chip mono>key_hash</Chip>, and their file opened in the same transaction.
        </>
      );
      break;
    default:
      artistSay = <>This commission ended as {STATUS_LABEL[status]}.</>;
  }

  let artistAct: ReactNode;
  if (!run) {
    artistAct = (
      <TurnButton btnRef={turnRef} onClick={start} pending={pendingFor("start")} disabled={disabled}>
        Send a quote
      </TurnButton>
    );
  } else if (turn === "artist") {
    const main: SandboxAction =
      status === "Funded" ? (c!.sketchBps > 0 ? "submit_sketch" : "submit_final") : status === "SketchApproved" ? "submit_final" : "claim";
    const label = main === "submit_sketch" ? "Submit sketch" : main === "submit_final" ? "Submit final, encrypted" : `Claim ${tari(escrow)} TARI`;
    const wrongPending = pendingFor("wrong_key");
    artistAct = (
      <>
        <TurnButton btnRef={turnRef} onClick={() => step(main)} pending={pendingFor(main)} disabled={disabled}>
          {label}
        </TurnButton>
        {main === "claim" && !wrongTried ? (
          <QuietButton onClick={() => step("wrong_key")} disabled={disabled}>
            {wrongPending ? (
              <>
                Signing <code>claim</code> with a wrong key · {wrongPending.secs} s
              </>
            ) : (
              "Try a wrong key"
            )}
          </QuietButton>
        ) : null}
      </>
    );
  } else if (status === "Completed") {
    artistAct = <DoneRow>Paid in full</DoneRow>;
  } else if (ended) {
    artistAct = <DoneRow>{STATUS_LABEL[status!]}</DoneRow>;
  } else {
    artistAct = <WaitRow>Waiting for the client</WaitRow>;
  }

  const fees = rows.reduce((s, r) => s + BigInt(r.tx.fee || "0"), BigInt(0));
  const visible = showAll ? rows : rows.slice(0, 6);
  const sayKey = (side: string) => `${side}-${status ?? "none"}-${refusal?.txId ?? ""}-${take ?? ""}-${opened?.phase ?? ""}`;

  return (
    <>
      <div className="try-head">
        <div>
          <h1 className="try-h rv">Try both sides</h1>
          <p className="try-sub rv" style={rvDelay(".08s")}>
            You play the client and the artist on one commission.{" "}
            {MOCK ? (
              <strong>Mock mode: nothing on this page touches the chain.</strong>
            ) : (
              <>Every button is a real transaction on Tari Ootle mainnet, signed by Frisket&apos;s demo wallets — no wallet or funds needed.</>
            )}
          </p>
        </div>
        <div className="run-meta rv" style={rvDelay(".14s")} aria-live="polite">
          {run ? (
            <>
              <span>
                Order <code>#{run.commissionId}</code> on desk <code title={run.desk}>{shortAddr(run.desk, 6, 6)}</code>
              </span>
              <span>
                {rows.length} transaction{rows.length === 1 ? "" : "s"} · fees {tari(fees)} TARI
              </span>
            </>
          ) : (
            <span>A fresh commission is quoted for each run.</span>
          )}
        </div>
      </div>

      <section className="bench rv" style={rvDelay(".2s")} aria-label="The client's screen, the transactions between them, and the artist's screen">
        <Screen side="client" role="You, the client" order={order} state={stateName} tone={tone} flash={flash} innerRef={clientRef}>
          <ArtWindow
            mode={artMode}
            src={{ sketch: run?.art.sketch, preview: run?.art.preview, final: opened?.url }}
            tag={artTag}
            wipe={wipe && artMode === "final"}
            empty={run ? "No sketch yet" : "No commission yet"}
            finalAlt="The finished commission, decrypted: a lynx bust in a high-collar jacket"
            overlay={
              opened?.phase === "verifying" ? "Opening the file with the key the payment revealed…" : take === "trying" ? "Trying to open the sealed file…" : null
            }
          />
          <Say swapKey={sayKey("c")}>{clientSay}</Say>
          {status === "Completed" && opened && opened.phase !== "failed" ? (
            <ul className="checks" aria-label="Checks your browser ran">
              <li>
                <span className={cx("mark", opened.phase === "verifying" ? "pend" : opened.keyOk ? "" : "no")} aria-hidden="true" />
                <span>
                  <code>sha256(key_half) = key_hash</code>, key half read from the claim
                </span>
              </li>
              <li>
                <span className={cx("mark", opened.phase === "verifying" ? "pend" : opened.cipherOk ? "" : "no")} aria-hidden="true" />
                <span>
                  <code>sha256(file) = cipher_hash</code>, the file you were sent
                </span>
              </li>
              <li>
                <span className={cx("mark", opened.phase === "verifying" ? "pend" : "")} aria-hidden="true" />
                <span>Decrypted with the key half and the order link&apos;s secret</span>
              </li>
            </ul>
          ) : null}
          <div className="act">
            {clientAct}
            {(status === "FinalSubmitted" || status === "Accepted") && !busy ? (
              <button type="button" className="try try--quiet" onClick={tryTake} disabled={take === "trying"}>
                Take the art without paying
              </button>
            ) : null}
          </div>
          <div className="wallet">
            <span>Client wallet</span>
            <b>{balances ? `${tari(balances.client)} TARI` : "—"}</b>
          </div>
        </Screen>

        <aside className="rr" aria-labelledby="rr-h">
          <span className="rr-line" aria-hidden="true" />
          <span className="disc" ref={discRef} aria-hidden="true" />
          <div className="rr-in">
            <div className="escrow">
              <div className="escrow-l">In escrow{run ? ` · order #${run.commissionId}` : ""}</div>
              <div className="escrow-n">
                <Roll value={tariFixed(escrow, 2)} />
                <span className="unit">TARI</span>
              </div>
              <div className="escrow-flow">
                <span>in {c && rank >= 1 ? tari(c.price) : "0.00"}</span>
                <span>out to artist {c ? tari(c.paidToArtist) : "0.00"}</span>
              </div>
            </div>
            <div className="rr-head">
              <h2 id="rr-h">Transactions</h2>
              <span>{MOCK ? "mock" : "Tari Ootle mainnet"}</span>
            </div>
            <ol className="rr-list" ref={listRef} aria-live="polite">
              {busy ? (
                <PendingReceipt
                  method={busy.method}
                  signer={busy.side === "client" ? "the client" : "the artist"}
                  secs={secs}
                  note={busy.sub ? `${busy.sub}. Nothing is signed until this finishes.` : undefined}
                />
              ) : null}
              {fail ? (
                <li className="rcpt rcpt--error" role="alert">
                  <p>{fail.message}</p>
                  <div className="row">
                    {fail.action ? (
                      <button
                        type="button"
                        className="mini mini--dark"
                        onClick={() => (fail.action === "start" ? start() : step(fail.action as SandboxAction))}
                      >
                        Try again
                      </button>
                    ) : null}
                    {run ? (
                      <button type="button" className="mini" onClick={resync}>
                        Refresh from chain
                      </button>
                    ) : null}
                    <button type="button" className="mini" onClick={() => setFail(null)}>
                      Dismiss
                    </button>
                  </div>
                </li>
              ) : null}
              {visible.map((r) => (
                <TxReceipt key={r.tx.txId} tx={r.tx} sentence={r.sentence} fresh={fresh === r.tx.txId} />
              ))}
            </ol>
            {!rows.length && !busy && !fail ? (
              <p className="rr-empty">Receipts land here: the call, who signed it, the fee, and a link to the explorer.</p>
            ) : null}
            {rows.length > 6 ? (
              <button type="button" className="rr-more" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show the latest 6" : `Show all ${rows.length}`}
              </button>
            ) : null}
            {ended ? (
              <div className="rr-foot">
                <button type="button" className="btn btn--lime" onClick={start} disabled={disabled}>
                  {busy?.action === "start" ? `Quoting · ${secs} s` : "Start another commission"}
                </button>
              </div>
            ) : null}
          </div>
        </aside>

        <Screen side="artist" role="You, the artist" order={order} state={stateName} tone={tone} flash={flash} innerRef={artistRef}>
          <DeskMeter
            paid={tariFixed(c?.paidToArtist ?? "0", 2)}
            held={tariFixed(escrow, 2)}
            of={price ? tari(price) : "—"}
            paidFrac={c ? Number(c.paidToArtist) / Number(c.price) : 0}
            heldFrac={c ? Number(escrow) / Number(c.price) : 0}
            delta={delta}
          />
          <p className="terms">
            {c ? (
              <>
                Quote: {TIER} for{" "}
                <span className="chip chip--m" title="Held in your desk once funded">
                  {priceT}
                  <i className={cx("ok", rank >= 1 && "on")} aria-hidden="true" />
                </span>
                , sketch releases{" "}
                <span className="chip chip--m" title="Released to you at sketch approval">
                  {pct(c.sketchBps)}
                  <i className={cx("ok", rank >= 3 && "on")} aria-hidden="true" />
                </span>
                , due within{" "}
                <span className="chip chip--m" title="Final delivered before the deadline">
                  {c.deliverWithin} epochs
                  <i className={cx("ok", rank >= 4 && "on")} aria-hidden="true" />
                </span>
                .
              </>
            ) : (
              <>No quote yet. Sending one opens a commission on your desk with a price, a sketch share and a deadline.</>
            )}
          </p>
          <FileRow stage={file.stage} src={{ construction: CONSTRUCTION, sketch: run?.art.sketch, final: run?.art.final }} title={file.title} code={file.code} />
          <Say swapKey={sayKey("a")}>{artistSay}</Say>
          <div className="act">{artistAct}</div>
          <div className="wallet">
            <span>Artist wallet</span>
            <b>{balances ? `${tari(balances.artist)} TARI` : "—"}</b>
          </div>
        </Screen>
      </section>
    </>
  );
}
