"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "@/lib/format";
import { ArtImg } from "./ArtImg";

export { ArtImg };

export type ArtMode = "none" | "sketch" | "preview" | "final";

export interface ArtSources {
  sketch?: string | null;
  preview?: string | null;
  final?: string | null;
}


/**
 * The client's art window. Modes: none → sketch → preview (watermarked, under the film) →
 * final (wipes in from the right with a lime edge when `wipe` is set at the moment it lands).
 */
export function ArtWindow({
  mode,
  src,
  tag,
  wipe,
  empty = "No sketch yet",
  finalAlt = "",
  overlay,
}: {
  mode: ArtMode;
  src: ArtSources;
  tag?: string;
  wipe?: boolean;
  empty?: string;
  finalAlt?: string;
  overlay?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (wipe && ref.current) ref.current.style.setProperty("--w", `-${ref.current.clientWidth}px`);
  }, [wipe]);
  return (
    <div className={cx("art", wipe && "wipe")} data-art={mode} ref={ref}>
      <div className="empty">{empty}</div>
      {src.sketch ? <ArtImg className="a-sketch" src={src.sketch} alt={mode === "sketch" ? "The artist's sketch" : ""} /> : null}
      {src.preview ? (
        <ArtImg className="a-preview" src={src.preview} alt={mode === "preview" ? "Watermarked preview of the final" : ""} />
      ) : null}
      <div className="film" aria-hidden="true" />
      {src.final ? <ArtImg className="a-final" src={src.final} alt={mode === "final" ? finalAlt : ""} /> : null}
      <span className="edge" aria-hidden="true" />
      <span className={cx("tag", mode === "final" && "open")}>{tag}</span>
      {overlay ? <div className="art-busy">{overlay}</div> : null}
    </div>
  );
}
