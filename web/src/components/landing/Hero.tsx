"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DoneRow, TurnButton, WaitRow } from "@/components/Actions";
import { ArtWindow, type ArtMode } from "@/components/ArtWindow";
import { ButtonLink } from "@/components/ButtonLink";
import { Chip } from "@/components/Chip";
import { DeskMeter } from "@/components/DeskMeter";
import { FileRow, type FileStage } from "@/components/FileRow";
import { Refused } from "@/components/Refused";
import { rvDelay } from "@/components/rv";
import { Say, Screen, type Side } from "@/components/Screen";
import { cx } from "@/lib/format";
import { explorerTx } from "@/lib/site";
import { HERO_FIXTURE as F } from "./hero-fixture";

const T = (a: string) => `${a} ${F.unit}`;

type Call = "quote" | "fund" | "submit_sketch" | "approve_sketch" | "submit_final" | "accept" | "claim";

interface Beat {
  name: string;
  call: Call;
  turn: Side | null;
  paid: string;
  held: string;
  log: string;
  client: { art: ArtMode; tag: string; say: ReactNode; act?: string };
  artist: { f: FileStage; a: string; b: string; say: ReactNode; act?: string };
}

/* The 7 states, each reached by exactly one transaction. Both screens render from the same row. */
const BEATS: Beat[] = [
  {
    name: "Quoted",
    call: "quote",
    turn: "client",
    paid: "0.00",
    held: "0.00",
    log: `The artist quoted ${F.tier} at ${T(F.price)}.`,
    client: {
      art: "none",
      tag: "",
      say: (
        <>
          The artist quoted <Chip>{F.tier}</Chip> at <Chip mono>{T(F.price)}</Chip>. The sketch releases <Chip mono>{F.sketchPct}</Chip>; it is due in <Chip>{F.quoteDue}</Chip>.
        </>
      ),
      act: `Fund ${T(F.price)}`,
    },
    artist: { f: "none", a: "Nothing drawn yet", b: "", say: <>Quote sent. You draw nothing until the client funds your desk.</> },
  },
  {
    name: "Funded",
    call: "fund",
    turn: "artist",
    paid: "0.00",
    held: F.price,
    log: `The client funded the artist's desk: ${T(F.price)}.`,
    client: {
      art: "none",
      tag: "",
      say: (
        <>
          Your <Chip mono>{T(F.price)}</Chip> is held in the artist&apos;s desk, not paid out. Delivery is <Chip>{F.due}</Chip>.
        </>
      ),
    },
    artist: {
      f: "construction",
      a: "Sketch in progress",
      b: "",
      say: (
        <>
          Funded. The client&apos;s <Chip mono>{T(F.price)}</Chip> is in your desk before you draw a line.
        </>
      ),
      act: "Submit sketch",
    },
  },
  {
    name: "Sketch submitted",
    call: "submit_sketch",
    turn: "client",
    paid: "0.00",
    held: F.price,
    log: "The artist submitted the sketch.",
    client: {
      art: "sketch",
      tag: "Sketch",
      say: (
        <>
          The sketch is in. Approving it releases <Chip mono>{T(F.sketchAmt)}</Chip> to the artist; it <Chip>{F.review}</Chip>.
        </>
      ),
      act: "Approve sketch",
    },
    artist: {
      f: "sketch",
      a: "Sketch delivered",
      b: "",
      say: (
        <>
          Sketch sent. Approval, or the review window lapsing, releases <Chip mono>{T(F.sketchAmt)}</Chip> to you.
        </>
      ),
    },
  },
  {
    name: "Sketch approved",
    call: "approve_sketch",
    turn: "artist",
    paid: F.sketchAmt,
    held: F.rest,
    log: `The client approved the sketch; ${T(F.sketchAmt)} released.`,
    client: {
      art: "sketch",
      tag: "Sketch · approved",
      say: (
        <>
          Approved. The other <Chip mono>{T(F.rest)}</Chip> stays in the desk until your final opens.
        </>
      ),
    },
    artist: {
      f: "sketch",
      a: "Sketch approved",
      b: "",
      say: (
        <>
          <Chip mono>{T(F.sketchAmt)}</Chip> released to you. The final goes out encrypted, with a watermarked preview.
        </>
      ),
      act: "Submit final",
    },
  },
  {
    name: "Final submitted",
    call: "submit_final",
    turn: "client",
    paid: F.sketchAmt,
    held: F.rest,
    log: "The artist submitted the final, encrypted.",
    client: {
      art: "preview",
      tag: "Preview only · encrypted",
      say: (
        <>
          The final is in, encrypted. You hold a <Chip>watermarked preview</Chip> until the artist is paid.
        </>
      ),
      act: "Accept final",
    },
    artist: {
      f: "final",
      a: "Final delivered, encrypted",
      b: `key_hash ${F.keyHash}`,
      say: (
        <>
          Final sent. The chain holds its <Chip mono>key_hash</Chip>; the client sees only the preview.
        </>
      ),
    },
  },
  {
    name: "Accepted",
    call: "accept",
    turn: "artist",
    paid: F.sketchAmt,
    held: F.rest,
    log: "The client accepted the final.",
    client: {
      art: "preview",
      tag: "Preview only · key not revealed",
      say: (
        <>
          Accepted. The artist&apos;s claim pays <Chip mono>{T(F.rest)}</Chip> and reveals your key in one transaction.
        </>
      ),
    },
    artist: {
      f: "final",
      a: "Final accepted",
      b: `key_hash ${F.keyHash}`,
      say: <>Accepted. Claim with your key half: it pays you and opens their file at once.</>,
      act: `Claim ${T(F.rest)}`,
    },
  },
  {
    name: "Unmasked & paid",
    call: "claim",
    turn: null,
    paid: F.price,
    held: "0.00",
    log: `The artist claimed ${T(F.rest)}; the final unmasked.`,
    client: {
      art: "final",
      tag: "Unmasked · full-res",
      say: <>Unmasked. The key arrived with the payment: the file is yours, and the payment is settled on chain.</>,
    },
    artist: {
      f: "final",
      a: "Key revealed with the payment",
      b: "sha256(key_half) = key_hash",
      say: (
        <>
          Paid <Chip mono>{T(F.rest)}</Chip>. Your key half checked against <Chip mono>key_hash</Chip>, and their file opened in the same transaction.
        </>
      ),
    },
  },
];
const LAST = BEATS.length - 1;
const OPEN_ON = 4; // the decisive moment: the final is in, masked; the client's turn to accept
const txOf = (call: Call) => (F.tx as Record<string, string | null>)[call] ?? null;

export function Hero() {
  const [idx, setIdx] = useState(OPEN_ON);
  const [fromTx, setFromTx] = useState(false);
  const [flash, setFlash] = useState(false);
  const [land, setLand] = useState(false);
  const [delta, setDelta] = useState<string | null>(null);
  const [signing, setSigning] = useState<Side | null>(null);
  const [press, setPress] = useState(false);
  const [refusing, setRefusing] = useState<"press" | "shown" | null>(null);
  const [resetting, setResetting] = useState(false);
  const [auto, setAuto] = useState(true);
  const [reduce, setReduce] = useState(false);

  const sandboxRef = useRef<HTMLElement>(null);
  const discRef = useRef<HTMLSpanElement>(null);
  const pillRef = useRef<HTMLElement | null>(null);
  const s = useRef({ idx: OPEN_ON, busy: false, refusing: false, auto: true, reduce: false, beat: 0, resume: 0 });
  const timers = useRef(new Set<number>());

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
    return id;
  }, []);

  const apply = useCallback(
    (i: number, tx: boolean) => {
      const prev = s.current.idx;
      s.current.idx = i;
      setIdx(i);
      setFromTx(tx);
      const r = s.current.reduce;
      if (tx && !r) {
        setFlash(true);
        later(() => setFlash(false), 520);
        setLand(true);
        later(() => setLand(false), 600);
      }
      const gain = Math.round((parseFloat(BEATS[i].paid) - parseFloat(BEATS[prev].paid)) * 100);
      if (tx && gain > 0) {
        setDelta(`+${(gain / 100).toFixed(2)}`);
        later(() => setDelta(null), 2000);
      } else if (!tx) setDelta(null);
    },
    [later],
  );

  const schedule = useCallback(() => {
    const st = s.current;
    clearTimeout(st.beat);
    if (!st.auto || st.reduce || document.hidden) return;
    st.beat = later(
      () => {
        if (st.busy || st.refusing) {
          schedule();
          return;
        }
        if (st.idx < LAST) actRef.current();
        else resetRef.current();
      },
      st.idx < LAST ? 2400 : 4400,
    );
  }, [later]);

  /* one transaction: sign, the disc runs down the line, both screens update on arrival */
  const travel = useCallback((done: () => void) => {
    const disc = discRef.current;
    const pill = pillRef.current;
    if (s.current.reduce || !disc || !pill || typeof disc.animate !== "function") {
      done();
      return;
    }
    const pr = pill.getBoundingClientRect();
    const dr = disc.getBoundingClientRect();
    const dist = Math.max(40, pr.top - dr.top - 6);
    const a = disc.animate(
      [
        { transform: "translateY(0)", opacity: 0 },
        { transform: `translateY(${dist * 0.06}px)`, opacity: 1, offset: 0.08 },
        { transform: `translateY(${dist}px)`, opacity: 1, offset: 0.94 },
        { transform: `translateY(${dist}px)`, opacity: 0 },
      ],
      { duration: 860, easing: "cubic-bezier(.65,0,.35,1)", fill: "none" },
    );
    a.onfinish = done;
    a.oncancel = done;
  }, []);

  const act = useCallback(() => {
    const st = s.current;
    if (st.busy || st.refusing || st.idx >= LAST) return;
    st.busy = true;
    const side = BEATS[st.idx].turn;
    setSigning(side);
    setPress(true);
    later(
      () => {
        setPress(false);
        travel(() => {
          apply(st.idx + 1, true);
          setSigning(null);
          st.busy = false;
          schedule();
        });
      },
      st.reduce ? 0 : 460,
    );
  }, [apply, later, schedule, travel]);

  const reset = useCallback(() => {
    if (s.current.reduce) {
      apply(0, false);
      return;
    }
    setResetting(true);
    later(() => {
      apply(0, false);
      requestAnimationFrame(() => setResetting(false));
      schedule();
    }, 320);
  }, [apply, later, schedule]);

  const actRef = useRef(act);
  const resetRef = useRef(reset);
  useEffect(() => {
    actRef.current = act;
    resetRef.current = reset;
  }, [act, reset]);

  const takeOver = useCallback(
    (ms = 9000) => {
      const st = s.current;
      st.auto = false;
      setAuto(false);
      clearTimeout(st.beat);
      clearTimeout(st.resume);
      if (!st.reduce)
        st.resume = later(() => {
          st.auto = true;
          setAuto(true);
          schedule();
        }, ms);
    },
    [later, schedule],
  );

  /* "Take the art without paying": the client screen tries Download full-res and is refused */
  const tryTake = useCallback(() => {
    const st = s.current;
    if (st.idx >= LAST || st.busy || st.refusing) return;
    takeOver(10000);
    st.refusing = true;
    setRefusing("press");
    later(() => setRefusing("shown"), st.reduce ? 0 : 380);
    later(
      () => {
        st.refusing = false;
        setRefusing(null);
      },
      st.reduce ? 3200 : 3800,
    );
  }, [later, takeOver]);

  useEffect(() => {
    const st = s.current;
    const set = timers.current;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    st.reduce = mq.matches;
    // A state machine started from the media query: reduced motion opens on the end state.
    /* eslint-disable react-hooks/set-state-in-effect */
    setReduce(mq.matches);
    if (mq.matches) {
      st.auto = false;
      setAuto(false);
      apply(LAST, false);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    schedule();
    const onVis = () => {
      if (document.hidden) clearTimeout(st.beat);
      else schedule();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      set.forEach((id) => clearTimeout(id));
      set.clear();
    };
  }, [apply, schedule]);

  const b = BEATS[idx];
  const wipe = fromTx && b.client.art === "final" && !reduce;
  const tot = parseFloat(F.price);

  const actFor = (side: Side): ReactNode => {
    if (side === "client" && refusing) {
      return (
        <button className={cx("try", refusing === "press" && "press")} type="button" disabled>
          Download full-res
        </button>
      );
    }
    if (b.turn === side) {
      const label = b[side].act;
      return (
        <TurnButton
          press={signing === side && press}
          signing={signing === side}
          onClick={() => {
            takeOver();
            act();
          }}
        >
          {signing === side ? "Confirm in Sapient" : label}
        </TurnButton>
      );
    }
    if (idx === LAST) {
      return side === "client" ? (
        <DoneRow href={F.art.final} download="frisket-sample-final.png">
          Download full-res
        </DoneRow>
      ) : (
        <DoneRow>Paid in full</DoneRow>
      );
    }
    return <WaitRow>Waiting for the {side === "client" ? "artist" : "client"}</WaitRow>;
  };

  const logRows: number[] = [];
  for (let k = idx; k >= Math.max(0, idx - 2); k--) logRows.push(k);
  const pillTx = txOf(b.call);
  const anim = !reduce;

  return (
    <section className="hero wrap" aria-labelledby="hero-h">
      <div className="claim">
        <h1 id="hero-h" className="h1 rv" style={rvDelay(".08s")}>
          <span>Paid on delivery.</span>
          <span className="h1-b">Delivered on payment.</span>
        </h1>
        <p className="sub rv" style={rvDelay(".18s")}>
          Your client can&apos;t take the art and charge it back. You can&apos;t take the money and vanish. The key to the final and the payment move in one transaction.
        </p>
        <div className="ctas rv" style={rvDelay(".26s")}>
          <ButtonLink href="/studio" prefetch={false} arrow>
            Open your desk
          </ButtonLink>
          <ButtonLink href="/try" variant="ghost">
            Try both sides
          </ButtonLink>
        </div>
      </div>

      <section
        ref={sandboxRef}
        className={cx("sandbox rv", resetting && "is-resetting")}
        style={rvDelay(".34s")}
        aria-label="Sample commission: the client's screen and the artist's screen, one transaction line between them"
      >
        <Screen
          side="client"
          role="You, the client"
          order={`${F.order} · ${F.tier}`}
          state={b.name}
          tone={idx === LAST ? "fin" : "live"}
          flash={flash}
        >
          <ArtWindow
            mode={b.client.art}
            src={F.art}
            tag={b.client.tag}
            wipe={wipe}
            finalAlt="The finished commission: a lynx bust in a high-collar jacket"
          />
          {refusing === "shown" ? (
            <Say swapKey={anim ? "refused" : undefined}>
              <Refused>Locked until claim. The key isn&apos;t revealed yet.</Refused>
            </Say>
          ) : (
            <Say swapKey={anim ? `c${idx}` : undefined}>{b.client.say}</Say>
          )}
          <div className={cx("act", anim && "swap")} key={`ca${idx}-${refusing ?? ""}`}>
            {actFor("client")}
          </div>
        </Screen>

        <div className="rail">
          <span className="line" aria-hidden="true" />
          <span className="cap" aria-hidden="true" />
          <span className="disc" ref={discRef} aria-hidden="true" />
          {pillTx ? (
            <a
              ref={(el) => {
                pillRef.current = el;
              }}
              className={cx("txpill", land && "land")}
              href={explorerTx(pillTx)}
              target="_blank"
              rel="noopener"
              aria-live="polite"
            >
              <i aria-hidden="true" />
              <span className="tcall">{b.call}</span>
              <span className="tid">· {pillTx.slice(0, 4)}…{pillTx.slice(-4)} ↗</span>
            </a>
          ) : (
            <span
              ref={(el) => {
                pillRef.current = el;
              }}
              className={cx("txpill", land && "land")} aria-live="polite">
              <i aria-hidden="true" />
              <span className="tcall">{b.call}</span>
            </span>
          )}
        </div>

        <Screen
          side="artist"
          role="You, the artist"
          order={`${F.order} · ${F.tier}`}
          state={b.name}
          tone={idx === LAST ? "fin" : "live"}
          flash={flash}
        >
          <DeskMeter
            paid={b.paid}
            held={b.held}
            of={F.price}
            paidFrac={parseFloat(b.paid) / tot}
            heldFrac={parseFloat(b.held) / tot}
            delta={delta}
          />
          <p className="terms">
            Quote: {F.tier} for{" "}
            <span className="chip chip--m" title="Held in your desk once funded">
              {T(F.price)}
              <i className={cx("ok", idx >= 1 && "on")} aria-hidden="true" />
            </span>
            , sketch releases{" "}
            <span className="chip chip--m" title="Released to you at sketch approval">
              {F.sketchPct}
              <i className={cx("ok", idx >= 3 && "on")} aria-hidden="true" />
            </span>
            , due in{" "}
            <span className="chip" title="Final delivered before the deadline">
              {F.quoteDue}
              <i className={cx("ok", idx >= 4 && "on")} aria-hidden="true" />
            </span>
            .
          </p>
          <FileRow stage={b.artist.f} src={F.art} title={b.artist.a} code={b.artist.b || null} />
          <Say swapKey={anim ? `a${idx}` : undefined}>{b.artist.say}</Say>
          <div className={cx("act", anim && "swap")} key={`aa${idx}`}>
            {actFor("artist")}
          </div>
        </Screen>

        <div className="below-l">
          {idx < LAST ? (
            <button className="ghost" type="button" onClick={tryTake}>
              Take the art without paying
            </button>
          ) : null}
        </div>
        <div className="below-r">
          <span className="hint">
            {idx === LAST ? (
              <button
                type="button"
                onClick={() => {
                  takeOver();
                  reset();
                }}
              >
                Play it again
              </button>
            ) : auto ? (
              "Press a glowing button to play"
            ) : (
              `Your turn: the ${b.turn}`
            )}
          </span>
        </div>
      </section>

      <aside className="happened rv" style={rvDelay(".42s")} aria-labelledby="happened-h">
        <p className="proof">
          <span className="live" aria-hidden="true" />
          Live on Tari Ootle mainnet · works with the Sapient wallet
        </p>
        <h2 id="happened-h" className="hh">
          What just happened
        </h2>
        <ol className="log" aria-live="polite">
          {logRows.map((k) => {
            const st = BEATS[k];
            const id = txOf(st.call);
            return (
              <li key={k} className={k === idx && fromTx && anim ? "new" : undefined}>
                <span>{st.log}</span>
                {id ? (
                  <a className="tx" href={explorerTx(id)} target="_blank" rel="noopener" title={`${st.call} on the explorer`}>
                    {id.slice(0, 4)}…{id.slice(-4)} ↗
                  </a>
                ) : (
                  <span className="tx">{st.call}</span>
                )}
              </li>
            );
          })}
        </ol>
      </aside>
    </section>
  );
}
