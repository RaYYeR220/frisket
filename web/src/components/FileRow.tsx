import { ArtImg } from "./ArtImg";

export type FileStage = "none" | "construction" | "sketch" | "final";

/** The artist's file: a thumbnail of where the work is, a title, and an optional hash line. */
export function FileRow({
  stage,
  src,
  title,
  code,
}: {
  stage: FileStage;
  src: { construction: string; sketch?: string | null; final?: string | null };
  title: string;
  code?: string | null;
}) {
  return (
    <div className="file">
      <div className="thumb" data-f={stage} aria-hidden="true">
        <ArtImg className="t-construction" src={src.construction} />
        {src.sketch ? <ArtImg className="t-sketch" src={src.sketch} /> : null}
        {src.final ? <ArtImg className="t-final" src={src.final} /> : null}
      </div>
      <div className="file-t">
        <b>{title}</b>
        {code ? <code>{code}</code> : null}
      </div>
    </div>
  );
}
