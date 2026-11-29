//! Frisket: escrow desks for art commissions on Tari Ootle.
//!
//! Each artist opens one `Desk`. A commission on the desk moves through
//! quote -> fund -> sketch -> final -> unmask. The client's payment sits in a
//! vault owned by the desk. The final file is delivered encrypted; the artist
//! is paid only by the transaction that reveals the key half that decrypts it
//! (`claim`), so payment and delivery happen in the same transaction.
//!
//! Invariant: every funded commission has a terminal path that can be
//! triggered without the other party's cooperation once a deadline passes
//! (refund, auto-approval, auto-acceptance, or stale-dispute settlement).

use std::collections::BTreeMap;

use tari_template_lib::prelude::*;

/// Basis-point denominator.
const BPS: u64 = 10_000;
/// Highest platform fee a desk may carry (10%).
const MAX_PLATFORM_BPS: u16 = 1_000;
/// The sketch milestone may release at most 90% of the price.
const MAX_SKETCH_BPS: u16 = 9_000;
/// Upper bound for any duration argument, in epochs (~1 year on mainnet).
const MAX_EPOCHS: u64 = 30_000;
/// Epochs an arbiter has to resolve a dispute before anyone may settle it 50/50.
const DISPUTE_TIMEOUT: u64 = 2_160;

#[template]
mod frisket {
    use super::*;

    pub struct FrisketDesk {
        artist: RistrettoPublicKeyBytes,
        payout: ComponentAddress,
        resource: ResourceAddress,
        arbiter: Option<RistrettoPublicKeyBytes>,
        platform: Option<ComponentAddress>,
        platform_bps: u16,
        /// Hash of the artist's published commission sheet.
        sheet: Hash32,
        open: bool,
        next_id: u64,
        commissions: BTreeMap<u64, Commission>,
        stats: Stats,
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    pub enum Status {
        /// Artist offered terms; nothing paid yet.
        Quoted,
        /// Client paid the full price into escrow; work in progress.
        Funded,
        /// Artist submitted the sketch preview; review window open.
        SketchSubmitted,
        /// Sketch accepted (or auto-accepted); its share is paid out.
        SketchApproved,
        /// Encrypted final submitted with a preview; review window open.
        FinalSubmitted,
        /// Client accepted the final; the artist may claim by revealing the key.
        Accepted,
        /// Key revealed and the artist paid. Terminal.
        Completed,
        /// Remaining escrow returned to the client after the deadline. Terminal.
        Refunded,
        /// Withdrawn before completion; any escrow returned to the client. Terminal.
        Cancelled,
        /// Client raised a dispute; waiting for the arbiter.
        Disputed,
        /// Arbiter (or the stale-dispute timeout) split the escrow. Terminal.
        Resolved,
    }

    #[derive(Clone, Default)]
    pub struct Stats {
        pub quoted: u64,
        pub funded: u64,
        pub completed: u64,
        pub refunded: u64,
        pub cancelled: u64,
        pub disputed: u64,
        pub resolved: u64,
        pub revisions: u64,
        pub paid_to_artist: Amount,
        pub returned_to_clients: Amount,
        pub tips: Amount,
    }

    #[derive(Clone)]
    pub struct Commission {
        /// `None` = open slot: the first client to fund it takes it.
        pub client: Option<RistrettoPublicKeyBytes>,
        pub client_account: Option<ComponentAddress>,
        pub price: Amount,
        /// Share of the price released when the sketch is approved (0 = no sketch stage).
        pub sketch_bps: u16,
        /// Epochs the artist has to deliver, counted from funding.
        pub deliver_within: u64,
        /// Epochs the client has to review each submission.
        pub review_epochs: u64,
        pub revisions_left: u8,
        /// Hash of the brief (kept off-chain, end-to-end encrypted).
        pub brief: Hash32,
        pub status: Status,
        pub escrow: Vault,
        pub funded_at: u64,
        pub deliver_by: u64,
        /// Epoch of the latest submission; anchors the review window.
        pub submitted_at: u64,
        pub sketch_preview: Option<Hash32>,
        pub final_preview: Option<Hash32>,
        /// Hash of the encrypted final file.
        pub final_cipher: Option<Hash32>,
        /// sha256(key_half), committed with the final.
        pub key_hash: Option<Hash32>,
        /// Revealed by `claim` (or by the arbiter). Combined off-chain with a
        /// secret shared by artist and client to derive the file key.
        pub key_half: Option<Hash32>,
        pub paid_to_artist: Amount,
        pub returned_to_client: Amount,
        pub dispute_reason: Option<Hash32>,
        pub disputed_at: u64,
    }

    impl FrisketDesk {
        /// Opens a desk for the signing artist.
        ///
        /// `resource` is the token commissions are priced in (TARI today; any
        /// fungible resource works). `platform`/`platform_bps` let a hosting
        /// platform take a capped fee from artist payouts.
        pub fn new(
            payout: ComponentAddress,
            resource: ResourceAddress,
            arbiter: Option<RistrettoPublicKeyBytes>,
            platform: Option<ComponentAddress>,
            platform_bps: u16,
            sheet: Hash32,
        ) -> Component<Self> {
            assert!(platform_bps <= MAX_PLATFORM_BPS, "platform fee above 10%");
            assert!(platform.is_some() || platform_bps == 0, "platform fee without a platform account");
            let artist = signer();
            emit_event("Frisket.DeskOpened", metadata!["artist" => artist.to_string()]);
            Component::new(Self {
                artist,
                payout,
                resource,
                arbiter,
                platform,
                platform_bps,
                sheet,
                open: true,
                next_id: 0,
                commissions: BTreeMap::new(),
                stats: Stats::default(),
            })
            .with_access_rules(AccessRules::allow_all())
            .with_owner_rule(OwnerRule::OwnedBySigner)
            .create()
        }

        // ------------------------------------------------------------------
        // Artist: desk settings
        // ------------------------------------------------------------------

        pub fn set_open(&mut self, open: bool) {
            self.only_artist();
            self.open = open;
        }

        pub fn set_sheet(&mut self, sheet: Hash32) {
            self.only_artist();
            self.sheet = sheet;
            emit_event("Frisket.SheetUpdated", metadata!["sheet" => sheet.to_string()]);
        }

        pub fn set_payout(&mut self, payout: ComponentAddress) {
            self.only_artist();
            self.payout = payout;
        }

        // ------------------------------------------------------------------
        // Lifecycle
        // ------------------------------------------------------------------

        /// Artist offers terms. `client = None` opens a slot anyone may take.
        pub fn quote(
            &mut self,
            client: Option<RistrettoPublicKeyBytes>,
            price: Amount,
            sketch_bps: u16,
            deliver_within: u64,
            review_epochs: u64,
            revisions: u8,
            brief: Hash32,
        ) -> u64 {
            self.only_artist();
            assert!(self.open, "desk is closed for commissions");
            assert!(price.is_positive(), "price must be positive");
            assert!(sketch_bps <= MAX_SKETCH_BPS, "sketch share above 90%");
            assert!(deliver_within >= 1 && deliver_within <= MAX_EPOCHS, "delivery window out of range");
            assert!(review_epochs <= MAX_EPOCHS, "review window out of range");

            let id = self.next_id;
            self.next_id += 1;
            self.commissions.insert(id, Commission {
                client,
                client_account: None,
                price,
                sketch_bps,
                deliver_within,
                review_epochs,
                revisions_left: revisions,
                brief,
                status: Status::Quoted,
                escrow: Vault::new_empty(self.resource),
                funded_at: 0,
                deliver_by: 0,
                submitted_at: 0,
                sketch_preview: None,
                final_preview: None,
                final_cipher: None,
                key_hash: None,
                key_half: None,
                paid_to_artist: Amount::ZERO,
                returned_to_client: Amount::ZERO,
                dispute_reason: None,
                disputed_at: 0,
            });
            self.stats.quoted += 1;
            emit_event("Frisket.Quoted", metadata![
                "id" => id.to_string(),
                "price" => price.to_string()
            ]);
            id
        }

        /// Pays the full price into escrow for `client`. Refunds go to `client_account`.
        ///
        /// No signer is required: wallets that pay from private (stealth) funds
        /// submit this without a main signer. Anyone may pay on a client's
        /// behalf; control of the commission goes to the named `client` key.
        /// A quote addressed to a specific client only accepts that key; an
        /// open slot is taken by the first payment.
        pub fn fund(&mut self, id: u64, client: RistrettoPublicKeyBytes, client_account: ComponentAddress, payment: Bucket) {
            let resource = self.resource;
            let now = now();
            let c = self.get_mut(id);
            assert!(c.status == Status::Quoted, "commission is not awaiting payment");
            match c.client {
                Some(quoted) => assert!(quoted == client, "this quote is for another client"),
                None => c.client = Some(client),
            }
            assert!(payment.resource_address() == resource, "wrong payment token");
            assert!(payment.amount() == c.price, "payment must equal the quoted price");
            c.escrow.deposit(payment);
            c.client_account = Some(client_account);
            c.funded_at = now;
            c.deliver_by = now + c.deliver_within;
            c.status = Status::Funded;
            self.stats.funded += 1;
            emit_event("Frisket.Funded", metadata!["id" => id.to_string()]);
        }

        /// Artist submits the sketch preview (hash of the watermarked image).
        pub fn submit_sketch(&mut self, id: u64, preview: Hash32) {
            self.only_artist();
            let now = now();
            let c = self.get_mut(id);
            assert!(c.status == Status::Funded, "sketch can only follow funding");
            assert!(c.sketch_bps > 0, "this commission has no sketch stage");
            c.sketch_preview = Some(preview);
            c.submitted_at = now;
            c.status = Status::SketchSubmitted;
            emit_event("Frisket.SketchSubmitted", metadata!["id" => id.to_string()]);
        }

        /// Client approves the sketch, or anyone does once the review window has passed.
        /// Releases the sketch share to the artist.
        pub fn approve_sketch(&mut self, id: u64) {
            let now = now();
            let c = self.get(id);
            assert!(c.status == Status::SketchSubmitted, "no sketch awaiting approval");
            if now < c.submitted_at + c.review_epochs {
                assert!(c.client == Some(signer()), "only the client can approve before the review window ends");
            }
            let share = c.price * c.sketch_bps as u64 / BPS;
            self.pay_artist(id, share);
            self.get_mut(id).status = Status::SketchApproved;
            emit_event("Frisket.SketchApproved", metadata![
                "id" => id.to_string(),
                "released" => share.to_string()
            ]);
        }

        /// Client asks for changes during a review window. Uses one revision and
        /// gives the artist a fresh half delivery window if the deadline is near.
        pub fn request_revision(&mut self, id: u64, note: Hash32) {
            let now = now();
            self.only_client(id);
            let c = self.get_mut(id);
            assert!(
                c.status == Status::SketchSubmitted || c.status == Status::FinalSubmitted,
                "nothing to revise"
            );
            assert!(now < c.submitted_at + c.review_epochs, "review window has closed");
            assert!(c.revisions_left > 0, "no revisions left");
            c.revisions_left -= 1;
            c.status = if c.status == Status::SketchSubmitted || c.sketch_bps == 0 {
                Status::Funded
            } else {
                Status::SketchApproved
            };
            if c.status == Status::Funded {
                c.sketch_preview = None;
            }
            c.final_preview = None;
            c.final_cipher = None;
            c.key_hash = None;
            let grace = now + (c.deliver_within + 1) / 2;
            if c.deliver_by < grace {
                c.deliver_by = grace;
            }
            self.stats.revisions += 1;
            emit_event("Frisket.RevisionRequested", metadata![
                "id" => id.to_string(),
                "note" => note.to_string()
            ]);
        }

        /// Artist submits the final: a preview hash, the hash of the encrypted
        /// file, and sha256 of the key half that `claim` will reveal.
        pub fn submit_final(&mut self, id: u64, preview: Hash32, cipher: Hash32, key_hash: Hash32) {
            self.only_artist();
            let now = now();
            let c = self.get_mut(id);
            let ready = if c.sketch_bps > 0 {
                c.status == Status::SketchApproved
            } else {
                c.status == Status::Funded
            };
            assert!(ready, "final can only follow funding (or an approved sketch)");
            c.final_preview = Some(preview);
            c.final_cipher = Some(cipher);
            c.key_hash = Some(key_hash);
            c.submitted_at = now;
            c.status = Status::FinalSubmitted;
            emit_event("Frisket.FinalSubmitted", metadata![
                "id" => id.to_string(),
                "cipher" => cipher.to_string()
            ]);
        }

        /// Client accepts the final before the review window ends.
        pub fn accept(&mut self, id: u64) {
            self.only_client(id);
            let c = self.get_mut(id);
            assert!(c.status == Status::FinalSubmitted, "no final awaiting acceptance");
            c.status = Status::Accepted;
            emit_event("Frisket.Accepted", metadata!["id" => id.to_string()]);
        }

        /// Reveals the key half and pays the artist everything left in escrow,
        /// in one transaction. Allowed once the client accepted, or once the
        /// review window passed without a revision request or dispute.
        pub fn claim(&mut self, id: u64, key_half: Hash32) {
            let now = now();
            let c = self.get(id);
            let claimable = c.status == Status::Accepted ||
                (c.status == Status::FinalSubmitted && now >= c.submitted_at + c.review_epochs);
            assert!(claimable, "final is not accepted yet");
            let expected = c.key_hash.expect("no key committed");
            assert!(
                intrinsics::hash_sha256(key_half.as_ref()) == expected,
                "key does not match the committed hash"
            );
            let remaining = c.escrow.balance();
            self.pay_artist(id, remaining);
            let c = self.get_mut(id);
            c.key_half = Some(key_half);
            c.status = Status::Completed;
            self.stats.completed += 1;
            emit_event("Frisket.Unmasked", metadata![
                "id" => id.to_string(),
                "key_half" => key_half.to_string(),
                "paid" => remaining.to_string()
            ]);
        }

        /// Client disputes a submission during its review window. Needs an arbiter.
        pub fn dispute(&mut self, id: u64, reason: Hash32) {
            let now = now();
            self.only_client(id);
            assert!(self.arbiter.is_some(), "this desk has no arbiter");
            let c = self.get_mut(id);
            assert!(
                c.status == Status::SketchSubmitted || c.status == Status::FinalSubmitted,
                "nothing to dispute"
            );
            assert!(now < c.submitted_at + c.review_epochs, "review window has closed");
            c.status = Status::Disputed;
            c.dispute_reason = Some(reason);
            c.disputed_at = now;
            self.stats.disputed += 1;
            emit_event("Frisket.Disputed", metadata!["id" => id.to_string()]);
        }

        /// Arbiter splits the remaining escrow. `artist_bps` goes to the artist,
        /// the rest back to the client. If the arbiter has the key half of a
        /// submitted final, publishing it lets the client decrypt the file.
        pub fn resolve(&mut self, id: u64, artist_bps: u16, key_half: Option<Hash32>) {
            let arbiter = self.arbiter.expect("this desk has no arbiter");
            assert!(signer() == arbiter, "only the arbiter can resolve");
            assert!(artist_bps as u64 <= BPS, "share above 100%");
            let c = self.get(id);
            assert!(c.status == Status::Disputed, "commission is not disputed");
            if let Some(key) = key_half {
                let expected = c.key_hash.expect("no key committed");
                assert!(
                    intrinsics::hash_sha256(key.as_ref()) == expected,
                    "key does not match the committed hash"
                );
            }
            self.split(id, artist_bps);
            let c = self.get_mut(id);
            c.key_half = key_half;
            c.status = Status::Resolved;
            self.stats.resolved += 1;
            emit_event("Frisket.Resolved", metadata![
                "id" => id.to_string(),
                "artist_bps" => artist_bps.to_string()
            ]);
        }

        /// If the arbiter stays silent past the timeout, anyone may settle the
        /// dispute 50/50 so funds are never locked.
        pub fn settle_stale_dispute(&mut self, id: u64) {
            let now = now();
            let c = self.get(id);
            assert!(c.status == Status::Disputed, "commission is not disputed");
            assert!(now >= c.disputed_at + DISPUTE_TIMEOUT, "arbiter still has time");
            self.split(id, 5_000);
            self.get_mut(id).status = Status::Resolved;
            self.stats.resolved += 1;
            emit_event("Frisket.Resolved", metadata![
                "id" => id.to_string(),
                "artist_bps" => "5000"
            ]);
        }

        /// Returns the remaining escrow to the client once the artist missed
        /// the deadline (or never claimed a submitted final). Anyone may call:
        /// the funds can only go to the client's account.
        pub fn refund(&mut self, id: u64) {
            let now = now();
            let c = self.get(id);
            let after = match c.status {
                Status::Funded | Status::SketchApproved => c.deliver_by,
                Status::FinalSubmitted | Status::Accepted => {
                    let unclaimed = c.submitted_at + c.review_epochs + c.deliver_within;
                    if unclaimed > c.deliver_by { unclaimed } else { c.deliver_by }
                },
                _ => panic!("commission is not refundable"),
            };
            assert!(now > after, "the artist still has time");
            let returned = self.return_to_client(id);
            self.get_mut(id).status = Status::Refunded;
            self.stats.refunded += 1;
            emit_event("Frisket.Refunded", metadata![
                "id" => id.to_string(),
                "returned" => returned.to_string()
            ]);
        }

        /// Artist withdraws from a commission; any escrow goes back to the client.
        /// A client may also withdraw a quote they have not paid.
        pub fn cancel(&mut self, id: u64) {
            let caller = signer();
            let artist = self.artist;
            let c = self.get(id);
            let by_artist = caller == artist;
            let by_client = c.status == Status::Quoted && c.client == Some(caller);
            assert!(by_artist || by_client, "not allowed to cancel");
            assert!(
                !matches!(
                    c.status,
                    Status::Completed | Status::Refunded | Status::Cancelled | Status::Disputed | Status::Resolved
                ),
                "commission can no longer be cancelled"
            );
            let returned = self.return_to_client(id);
            self.get_mut(id).status = Status::Cancelled;
            self.stats.cancelled += 1;
            emit_event("Frisket.Cancelled", metadata![
                "id" => id.to_string(),
                "returned" => returned.to_string()
            ]);
        }

        /// Anyone may tip the artist on a commission; tips skip escrow.
        pub fn tip(&mut self, id: u64, tip: Bucket) {
            assert!(self.commissions.contains_key(&id), "no such commission");
            assert!(tip.resource_address() == self.resource, "wrong tip token");
            let amount = tip.amount();
            assert!(amount.is_positive(), "empty tip");
            ComponentManager::get(self.payout).invoke("deposit", args![tip]);
            self.stats.tips += amount;
            emit_event("Frisket.Tipped", metadata![
                "id" => id.to_string(),
                "amount" => amount.to_string()
            ]);
        }

        // ------------------------------------------------------------------
        // Views
        // ------------------------------------------------------------------

        pub fn get_commission(&self, id: u64) -> Commission {
            self.get(id).clone()
        }

        pub fn get_stats(&self) -> Stats {
            self.stats.clone()
        }

        // ------------------------------------------------------------------
        // Internals
        // ------------------------------------------------------------------

        fn only_artist(&self) {
            assert!(signer() == self.artist, "only the artist can do this");
        }

        fn only_client(&self, id: u64) {
            let c = self.get(id);
            assert!(c.client.is_some() && c.client == Some(signer()), "only the client can do this");
        }

        fn get(&self, id: u64) -> &Commission {
            self.commissions.get(&id).expect("no such commission")
        }

        fn get_mut(&mut self, id: u64) -> &mut Commission {
            self.commissions.get_mut(&id).expect("no such commission")
        }

        /// Pays `amount` from the commission's escrow to the artist, less the platform fee.
        fn pay_artist(&mut self, id: u64, amount: Amount) {
            if amount.is_zero() {
                return;
            }
            let payout = self.payout;
            let platform = self.platform;
            let platform_bps = self.platform_bps;
            let c = self.get_mut(id);
            let mut bucket = c.escrow.withdraw(amount);
            c.paid_to_artist += amount;
            if let Some(platform) = platform {
                let fee = amount * platform_bps as u64 / BPS;
                if fee.is_positive() {
                    let fee_bucket = bucket.take(fee);
                    ComponentManager::get(platform).invoke("deposit", args![fee_bucket]);
                }
            }
            ComponentManager::get(payout).invoke("deposit", args![bucket]);
            self.stats.paid_to_artist += amount;
        }

        /// Sends whatever is left in escrow back to the client.
        fn return_to_client(&mut self, id: u64) -> Amount {
            let c = self.get_mut(id);
            let remaining = c.escrow.balance();
            if remaining.is_zero() {
                return remaining;
            }
            let account = c.client_account.expect("funded commission without a client account");
            let bucket = c.escrow.withdraw(remaining);
            c.returned_to_client += remaining;
            ComponentManager::get(account).invoke("deposit", args![bucket]);
            self.stats.returned_to_clients += remaining;
            remaining
        }

        /// Splits the remaining escrow: `artist_bps` to the artist, the rest to the client.
        fn split(&mut self, id: u64, artist_bps: u16) {
            let remaining = self.get(id).escrow.balance();
            let to_artist = remaining * artist_bps as u64 / BPS;
            self.pay_artist(id, to_artist);
            self.return_to_client(id);
        }
    }

    fn signer() -> RistrettoPublicKeyBytes {
        CallerContext::transaction_signer_public_key()
    }

    fn now() -> u64 {
        Consensus::current_epoch()
    }
}
