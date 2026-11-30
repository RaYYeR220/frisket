import { ButtonLink } from "@/components/ButtonLink";
import { ArtImg } from "@/components/ArtImg";
import { Chip, GroundChip } from "@/components/Chip";
import { Refused } from "@/components/Refused";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteNav } from "@/components/SiteNav";
import { Hero } from "@/components/landing/Hero";
import { CONTRACT_TESTS, GITHUB_URL, PUBLISH_TX, PUBLISH_TX_URL, TEMPLATE_ADDRESS, TEMPLATE_URL } from "@/lib/site";

export default function Home() {
  return (
    <>
      <SiteNav current="home" />
      <main id="main">
        <Hero />

        {/* How it works: three sequenced verbs, each a real call */}
        <section className="sect wrap" id="how" aria-labelledby="how-h">
          <p className="sect-k">How it works</p>
          <h2 className="h2" id="how-h">
            Three calls on one desk. The last one pays and unmasks.
          </h2>
          <ol className="steps">
            <li className="step">
              <div className="step-card">
                <div className="step-vis step-vis--desk" aria-hidden="true">
                  <div className="desk-l">
                    <span>Held in the artist&apos;s desk</span>
                  </div>
                  <div className="amt">
                    <span className="num">0.10</span>
                    <span className="unit">TARI</span>
                  </div>
                  <div className="meter">
                    <span className="m-held" style={{ flexBasis: "100%", opacity: 0.55 }} />
                  </div>
                  <div className="held">
                    <span>Paid out</span>
                    <b>0.00</b>
                  </div>
                </div>
                <h3 className="step-h">Fund</h3>
                <div className="step-call">
                  <Chip mono>fund(id, client, client_account, payment)</Chip>
                </div>
                <p className="step-p">
                  The client pays the quoted price into the artist&apos;s desk before a line is drawn. It is held there, not paid out, and the desk checks the amount and the token.
                </p>
              </div>
            </li>
            <li className="step">
              <div className="step-card">
                <div className="step-vis">
                  <ArtImg className="a-preview" src="/art/preview.png" alt="The watermarked preview a client sees before payment" />
                  <div className="film" aria-hidden="true" />
                  <span className="tag" style={{ opacity: 1 }}>
                    Preview only · encrypted
                  </span>
                </div>
                <h3 className="step-h">Submit the final, masked</h3>
                <div className="step-call">
                  <Chip mono>submit_final(preview_hash, cipher_hash, key_hash)</Chip>
                </div>
                <p className="step-p">
                  The full-res file is encrypted in the artist&apos;s browser. The chain stores three hashes; the client gets a watermarked preview and nothing they can keep.
                </p>
              </div>
            </li>
            <li className="step">
              <div className="step-card">
                <div className="step-vis">
                  <ArtImg src="/art/final.png" alt="The finished commission, unmasked" />
                  <span className="tag open" style={{ opacity: 1 }}>
                    Unmasked · paid
                  </span>
                </div>
                <h3 className="step-h">Claim: paid and unmasked</h3>
                <div className="step-call">
                  <Chip mono>claim(id, key_half)</Chip>
                </div>
                <p className="step-p">
                  The artist claims with the key half. The desk checks <code>sha256(key_half)</code> against <code>key_hash</code>, pays the artist and reveals the key in the same transaction.
                </p>
              </div>
            </li>
          </ol>

          <div className="sides">
            <div className="side" id="artists">
              <h3>For artists</h3>
              <p>
                Clients pay into your desk before you draw a line. The sketch releases part of it. The final arrives masked, and its key opens in the same transaction that pays you.
              </p>
              <div className="calls">
                <GroundChip>quote</GroundChip>
                <GroundChip>submit_sketch</GroundChip>
                <GroundChip>submit_final</GroundChip>
                <GroundChip>claim</GroundChip>
              </div>
            </div>
            <div className="side" id="clients">
              <h3>For clients</h3>
              <p>
                Fund the commission up front and watch the sketch come in. The final arrives masked; accepting it pays the artist and unmasks your file in one transaction. If the deadline passes, your refund opens.
              </p>
              <div className="calls">
                <GroundChip>fund</GroundChip>
                <GroundChip>approve_sketch</GroundChip>
                <GroundChip>request_revision</GroundChip>
                <GroundChip>accept</GroundChip>
                <GroundChip>refund</GroundChip>
              </div>
            </div>
          </div>
        </section>

        {/* 180 days */}
        <section className="sect wrap" aria-labelledby="cb-h">
          <div className="chargeback">
            <h2 className="cb-big" id="cb-h">
              Card and PayPal payments can be pulled back up to 180 days after delivery.{" "}
              <span>Once a Frisket final unmasks, the payment is settled on chain.</span>
            </h2>
            <div className="lanes" role="img" aria-label="A card payment stays reversible for up to 180 days after delivery. A Frisket claim settles at delivery.">
              <div>
                <div className="lane-l">
                  <b>Card or PayPal</b>
                  <span>reversible after delivery</span>
                </div>
                <div className="lane-t">
                  <span className="lane-card" />
                </div>
              </div>
              <div>
                <div className="lane-l">
                  <b>Frisket claim</b>
                  <span>settled at delivery</span>
                </div>
                <div className="lane-t">
                  <span className="lane-solid" />
                  <span className="lane-dot" />
                </div>
              </div>
              <div className="axis">
                <span>delivery</span>
                <span>day 180</span>
              </div>
            </div>
          </div>
        </section>

        {/* Proof */}
        <section className="sect wrap" id="proof" aria-labelledby="proof-h">
          <p className="sect-k">Proof</p>
          <h2 className="h2" id="proof-h">
            Check it on the explorer, not on our word.
          </h2>
          <ul className="proof-list">
            <li>
              <span className="k">Network</span>
              <span className="v">
                <span className="live" aria-hidden="true" />
                Live on Tari Ootle mainnet · works with the Sapient wallet
              </span>
            </li>
            <li>
              <span className="k">Template</span>
              <span className="v">
                <a className="v-link" href={TEMPLATE_URL} target="_blank" rel="noopener">
                  <code>{TEMPLATE_ADDRESS}</code> ↗
                </a>
              </span>
            </li>
            <li>
              <span className="k">Published in</span>
              <span className="v">
                <a className="v-link" href={PUBLISH_TX_URL} target="_blank" rel="noopener">
                  <code>{PUBLISH_TX}</code> ↗
                </a>
              </span>
            </li>
            <li>
              <span className="k">Tests</span>
              <span className="v">
                <a className="v-link" href={GITHUB_URL} target="_blank" rel="noopener">
                  {CONTRACT_TESTS} contract tests, in the repo ↗
                </a>
              </span>
            </li>
            <li>
              <span className="k">Try it</span>
              <span className="v">
                <a className="v-link" href="/try">
                  Every button on the demo is a real mainnet transaction →
                </a>
              </span>
            </li>
          </ul>
        </section>

        {/* For platforms */}
        <section className="sect wrap" id="platforms" aria-labelledby="pf-h">
          <div className="platforms">
            <div>
              <p className="sect-k">For platforms</p>
              <h2 className="h2" id="pf-h">
                Open desks for your artists.
              </h2>
              <p className="lede">
                Any commission site can open Frisket desks with its own arbiter for disputes and its own fee on artist payouts. The template caps that fee at 10%; a desk that asks for more is refused when it opens.
              </p>
            </div>
            <div>
              <pre className="code" aria-label="Opening a desk with a platform arbiter and fee">
                <code>
                  <span className="c">{"// signed by the artist; the platform supplies the rest"}</span>
                  {"\n"}
                  <span className="k">FrisketDesk</span>
                  {"::new(\n    payout,            "}
                  <span className="c">{"// the artist's account"}</span>
                  {"\n    TARI,              "}
                  <span className="c">{"// what commissions are priced in"}</span>
                  {"\n    Some(arbiter),     "}
                  <span className="c">{"// the key that resolves disputes"}</span>
                  {"\n    Some(platform),    "}
                  <span className="c">{"// where the platform fee goes"}</span>
                  {"\n    500,               "}
                  <span className="c">{"// platform_bps: 5%"}</span>
                  {"\n    sheet,             "}
                  <span className="c">{"// hash of the artist's price sheet"}</span>
                  {"\n)"}
                </code>
              </pre>
              <div className="code-refused on-panel">
                <Refused>
                  <code>platform_bps = 1500</code> → <q>platform fee above 10%</q>
                </Refused>
              </div>
            </div>
          </div>
        </section>

        {/* Honest limits */}
        <section className="sect wrap" id="limits" aria-labelledby="limits-h">
          <p className="sect-k">Honest limits</p>
          <h2 className="h2" id="limits-h">
            What Frisket does not hide.
          </h2>
          <div className="faq">
            <details>
              <summary>Can people see what a commission costs?</summary>
              <p className="ans">
                Yes. The escrow holds revealed TARI, so prices and payouts are visible on chain to anyone who looks. The brief is stored only as a hash, and the final only as ciphertext.
              </p>
            </details>
            <details>
              <summary>Who decides a dispute?</summary>
              <p className="ans">
                The arbiter is a key the desk names when it opens, usually the platform hosting it. Frisket holds no master key. A desk without an arbiter can&apos;t be disputed. If an arbiter stays silent for 2,160 epochs (about four weeks), anyone can settle the dispute 50/50, so funds are never locked.
              </p>
            </details>
            <details>
              <summary>What if I lose the order link?</summary>
              <p className="ans">
                The file key is made from two halves: the one the claim reveals on chain, and a secret that travels in the order link&apos;s <code>#fragment</code> and never reaches the chain or our server. Lose the link and nobody can decrypt the file, including us. Keep it.
              </p>
            </details>
            <details>
              <summary>The claim publishes the key half. Can anyone open the art?</summary>
              <p className="ans">
                No. The key half alone opens nothing; it has to be combined with the order link&apos;s secret. The final opens for the client, not for the public.
              </p>
            </details>
            <details>
              <summary>What if the artist never delivers?</summary>
              <p className="ans">
                A missed deadline opens a refund. <code>refund</code> sends what is left in escrow back to the client&apos;s account and nowhere else; until the deadline passes, the chain refuses it with <q>the artist still has time</q>.
              </p>
            </details>
          </div>
        </section>

        <section className="sect wrap" aria-label="Get started">
          <div className="closing">
            <h2 className="h2">Paid on delivery. Delivered on payment.</h2>
            <div className="ctas" style={{ marginTop: 0 }}>
              <ButtonLink href="/studio" prefetch={false} arrow>
                Open your desk
              </ButtonLink>
              <ButtonLink href="/try" variant="ghost">
                Try both sides
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
