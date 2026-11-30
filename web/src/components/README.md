# Frisket UI components

The visual system is V09 "Both sides": an ultramarine ground, white screens (radius 28), one lime
accent for whose turn it is, and 1px hairlines instead of shadows. Tokens live in
`src/app/globals.css` (`:root`, mirrored into Tailwind via `@theme`: `bg-ground`, `text-muted`,
`font-display`, `font-mono`, `rounded-panel`, …). Bricolage Grotesque (display + body, `opsz`/`wdth`
axes) and JetBrains Mono are loaded with `next/font` in `src/app/layout.tsx`.

**Rules that keep it consistent**
- Mono is for real data only: amounts, hashes, tx ids, epochs, contract calls.
- Every chain action shows its receipt (`TxReceipt`) with the explorer link; a refusal is shown,
  never hidden (`Refused`, or a refused `TxReceipt` quoting `tx.reason` verbatim).
- Pending states name the call being signed and count seconds (`TurnButton pending`, `PendingReceipt`).
- Motion: `cubic-bezier(.16,1,.3,1)`, one tx per beat; `prefers-reduced-motion` stops loops
  (handled globally in the CSS).

## Page chrome
| Component | Use |
|---|---|
| `SiteNav` | Top nav. `current="home" \| "try" \| "studio"`. Section links go to `/#…` off the landing. |
| `SiteFooter` | Footer with GitHub and template links. |
| `Ground` | Pools + grain. Already rendered once in the root layout. |
| `Entrance` | Adds the `.ready`/`.rv-done` classes (in the root layout). Put `className="rv"` + `style={rvDelay(".1s")}` (from `rv.ts`) on anything that should fade up on load. |
| `ButtonLink` | On-ground button: `variant="light" \| "ghost" \| "lime"`, `size="sm"`, `arrow`. |

Page skeleton for a new route (`/studio`, `/desk/[address]`, `/c/[desk]/[id]`):
```tsx
<SiteNav current="studio" />
<main id="main" className="wrap">…</main>
<SiteFooter />
```
Section rhythm on the ground: `<section className="sect">` + `p.sect-k` (kicker) + `h2.h2` + `p.lede`.

## Screens (white panels)
| Component | Use |
|---|---|
| `Screen` | A white screen: `side`, `role`, `order`, `state` (chip text), `tone="live" \| "fin" \| "idle"`, `flash` (lime blink when a tx lands). Children go in the body. |
| `Say` | Sentence UI. Put `Chip`s inline; pass `swapKey` to re-animate when the sentence changes. |
| `Chip` | Inline value chip; `mono` for data. `GroundChip` is the on-ground variant. |
| `ArtWindow` | The client's art: `mode="none" \| "sketch" \| "preview" \| "final"`, `src={{sketch, preview, final}}`, `tag`, `wipe` (lime-edge reveal), `overlay` (busy text). |
| `DeskMeter` | Paid / held / meter against the price. Values are fixed-decimal strings (`tariFixed`). |
| `FileRow` | The artist's file thumbnail (`construction \| sketch \| final`) with a title and a hash line. |
| `TurnButton` | The glowing "your turn" button. `pending={{label, secs}}` while signing. |
| `WaitRow`, `DoneRow`, `QuietButton` | Other side waiting · finished state or download link · secondary action. |
| `Refused` | The refused row as a sentence. |
| `Roll` | Digit-roll figure (only changed digits move). |
| `TxReceipt`, `PendingReceipt` | Receipt cards for the ground rail (`<ol className="rr-list">`). |

## Data helpers
- `@/lib/client`: `api.desk()`, `api.sandboxStart()`, `api.sandboxStep()`, `api.upload()`, `fetchBytes()`;
  `ApiError` (`status`, `rateLimited`); mock when `NEXT_PUBLIC_FRISKET_MOCK=1` (`@/lib/mock-api`).
- `@/lib/format`: `tari()` (µT → TARI), `tariFixed()`, `pct()`, `short()`, `shortAddr()`,
  `STATUS_LABEL`, `isRefused()`, `epochsToWords()`.
- `@/lib/site`: template/publish ids and explorer URLs.

`landing/` holds the landing hero (auto-walking sample, `hero-fixture.ts`); `try/TryBench.tsx` is the
live bench and the reference for wiring screens to real transactions.
