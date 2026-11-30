// The sample commission the landing hero replays. The amounts match the /try sandbox
// (0.10 TARI, 30% sketch), and `tx` holds the ids of a real mainnet sandbox run
// (desk component_a09d0c…4c1af5, commission 0, Nov 30) so each step links to the explorer.
// A null id shows the call name only: the hero never links an invented tx.

export const HERO_FIXTURE = {
  order: "Sample",
  tier: "Bust, flat colour",
  price: "0.10",
  unit: "TARI",
  sketchPct: "30%",
  sketchAmt: "0.03",
  rest: "0.07",
  quoteDue: "7 days",
  due: "due in 6d 20h",
  review: "auto-approves in 23h 41m",
  tx: {
    fund: "f836a0c29a7009beb1fd58aa84af55d5c0970bf82d624e8464486b094140ddee" as string | null,
    approve_sketch: "bfbe5011ca7ffdcf43ca8e730ce54d96768d7ae61b72e249bb11c67695645880" as string | null,
    claim: "d2acf392373e74ee1d4f7a5b307f409fe48ac53dc1d7b0ec497f85060a53709d" as string | null,
  },
  keyHash: "31c9…ba28",
  art: {
    construction: "/art/construction.svg",
    sketch: "/art/sketch.svg",
    preview: "/art/preview.png",
    final: "/art/final.png",
  },
};
