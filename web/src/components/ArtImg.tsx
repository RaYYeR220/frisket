/** Plain <img>: the art swaps by opacity/clip-path and may be a blob: URL, so next/image doesn't fit. */
export function ArtImg({ src, className, alt = "" }: { src: string; className?: string; alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} className={className} alt={alt} decoding="async" draggable={false} />;
}
