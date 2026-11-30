import { cx } from "@/lib/format";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * A figure whose digits roll: only the digits that change move. Keep the string's width
 * stable (use tariFixed) so cells line up between values. Screen readers get the plain value.
 */
export function Roll({ value, className }: { value: string; className?: string }) {
  const chars = [...value];
  return (
    <span className={cx("roll", className)}>
      <span className="sr-only">{value}</span>
      {chars.map((ch, i) =>
        /\d/.test(ch) ? (
          <span className="dg" key={`${chars.length}-${i}`} aria-hidden="true">
            <span className="strip" style={{ transform: `translateY(${-Number(ch) * 10}%)` }}>
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span className="ch" key={`${chars.length}-${i}`} aria-hidden="true">
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
