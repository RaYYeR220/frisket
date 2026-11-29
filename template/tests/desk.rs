//! Lifecycle tests for the FrisketDesk template.

use tari_template_lib::prelude::{Amount, ComponentAddress, Hash32, NonFungibleAddress, RistrettoPublicKeyBytes, TARI_TOKEN};
use tari_template_test_tooling::{
    byte_type::ToByteType,
    crypto::RistrettoSecretKey,
    engine_types::virtual_substate::{VirtualSubstate, VirtualSubstateId},
    transaction::{args, builder::named_args::NamedArg, Transaction},
    TemplateTest,
};

const TARI: u64 = 1_000_000;
const PRICE: u64 = 100 * TARI;

struct Party {
    account: ComponentAddress,
    proof: NonFungibleAddress,
    key: RistrettoSecretKey,
    pk: RistrettoPublicKeyBytes,
}

struct Env {
    test: TemplateTest,
    desk: ComponentAddress,
    artist: Party,
    client: Party,
    arbiter: Party,
    platform: Party,
    stranger: Party,
}

fn party(test: &mut TemplateTest) -> Party {
    let (account, proof, key, pk) = test.create_funded_account_with_keypair();
    Party { account, proof, key, pk: pk.to_byte_type() }
}

fn h(byte: u8) -> Hash32 {
    Hash32::from_array([byte; 32])
}

fn sha256(data: &[u8]) -> Hash32 {
    use sha2::{Digest, Sha256};
    Hash32::from_array(Sha256::digest(data).into())
}

/// Desk with an arbiter and a 5% platform fee.
fn setup() -> Env {
    setup_with(true, 500)
}

fn setup_with(with_arbiter: bool, platform_bps: u16) -> Env {
    let mut test = TemplateTest::my_crate();
    let artist = party(&mut test);
    let client = party(&mut test);
    let arbiter = party(&mut test);
    let platform = party(&mut test);
    let stranger = party(&mut test);
    let tpl = test.get_template_address("FrisketDesk");
    let arbiter_pk = if with_arbiter { Some(arbiter.pk) } else { None };
    let platform_acc = if platform_bps > 0 { Some(platform.account) } else { None };
    test.execute_expect_success(
        test.transaction()
            .call_function(tpl, "new", args![artist.account, TARI_TOKEN, arbiter_pk, platform_acc, platform_bps, h(9)])
            .build_and_seal(&artist.key),
        vec![artist.proof.clone()],
    );
    let desk: ComponentAddress = test.expect_return(0);
    Env { test, desk, artist, client, arbiter, platform, stranger }
}

impl Env {
    fn set_epoch(&mut self, epoch: u64) {
        self.test
            .set_virtual_substate(VirtualSubstateId::CurrentEpoch, VirtualSubstate::CurrentEpoch(epoch));
    }

    fn tx(&self, who: &Party, method: &str, args: Vec<NamedArg>) -> Transaction {
        self.test.transaction().call_method(self.desk, method, args).build_and_seal(&who.key)
    }

    fn ok(&mut self, who_idx: Who, method: &str, args: Vec<NamedArg>) {
        let (tx, proof) = {
            let who = self.who(who_idx);
            (self.tx(who, method, args), who.proof.clone())
        };
        self.test.execute_expect_success(tx, vec![proof]);
    }

    fn fails(&mut self, who_idx: Who, method: &str, args: Vec<NamedArg>, needle: &str) {
        let (tx, proof) = {
            let who = self.who(who_idx);
            (self.tx(who, method, args), who.proof.clone())
        };
        let reason = self.test.execute_expect_failure(tx, vec![proof]);
        let text = format!("{reason:?}");
        assert!(text.contains(needle), "expected failure containing {needle:?}, got {text}");
    }

    fn who(&self, w: Who) -> &Party {
        match w {
            Who::Artist => &self.artist,
            Who::Client => &self.client,
            Who::Arbiter => &self.arbiter,
            Who::Platform => &self.platform,
            Who::Stranger => &self.stranger,
        }
    }

    fn balance(&mut self, w: Who) -> u64 {
        let account = self.who(w).account;
        let amount: Amount = self.test.call_method(account, "balance", args![TARI_TOKEN], vec![]);
        amount.to_u64_checked().unwrap()
    }

    /// Artist quotes; returns the new commission id.
    fn quote(&mut self, client: Option<RistrettoPublicKeyBytes>, price: u64, sketch_bps: u16, deliver: u64, review: u64, revisions: u8) -> u64 {
        let tx = self.tx(&self.artist, "quote", args![client, Amount::from(price), sketch_bps, deliver, review, revisions, h(1)]);
        let proof = self.artist.proof.clone();
        self.test.execute_expect_success(tx, vec![proof]);
        self.test.expect_return(0)
    }

    fn fund_tx(&self, who: &Party, id: u64, amount: u64) -> Transaction {
        self.test
            .transaction()
            .call_method(who.account, "withdraw", args![TARI_TOKEN, Amount::from(amount)])
            .put_last_instruction_output_on_workspace("pay")
            .call_method(self.desk, "fund", args![id, who.pk, who.account, Workspace("pay")])
            .build_and_seal(&who.key)
    }

    fn fund(&mut self, w: Who, id: u64, amount: u64) {
        let (tx, proof) = {
            let who = self.who(w);
            (self.fund_tx(who, id, amount), who.proof.clone())
        };
        self.test.execute_expect_success(tx, vec![proof]);
    }

    fn fund_fails(&mut self, w: Who, id: u64, amount: u64, needle: &str) {
        let (tx, proof) = {
            let who = self.who(w);
            (self.fund_tx(who, id, amount), who.proof.clone())
        };
        let reason = self.test.execute_expect_failure(tx, vec![proof]);
        let text = format!("{reason:?}");
        assert!(text.contains(needle), "expected failure containing {needle:?}, got {text}");
    }

    /// Desk.stats (field 10) by position: quoted, funded, completed, refunded, cancelled, disputed, resolved, revisions.
    fn stat(&self, index: usize) -> u64 {
        self.test.extract_component_value(self.desk, &format!("$.10.{index}"))
    }

    /// Commission.key_half (field 17) via the get_commission view.
    fn revealed_key(&mut self, id: u64) -> Option<Hash32> {
        let tx = self.tx(&self.stranger, "get_commission", args![id]);
        let proof = self.stranger.proof.clone();
        self.test.execute_expect_success(tx, vec![proof]);
        self.test.return_values()[0].get_value::<Option<Hash32>>("$.17").unwrap().unwrap()
    }
}

#[derive(Clone, Copy)]
enum Who {
    Artist,
    Client,
    Arbiter,
    Platform,
    Stranger,
}
use Who::*;

const KEY: [u8; 32] = [7u8; 32];

fn key_half() -> Hash32 {
    Hash32::from_array(KEY)
}

fn key_hash() -> Hash32 {
    sha256(&KEY)
}

// ---------------------------------------------------------------------------
// Happy paths
// ---------------------------------------------------------------------------

#[test]
fn full_commission_pays_artist_and_platform_and_reveals_key() {
    let mut env = setup();
    let artist0 = env.balance(Artist);
    let client0 = env.balance(Client);
    let platform0 = env.balance(Platform);

    let id = env.quote(Some(env.client.pk), PRICE, 3_000, 100, 10, 2);
    env.fund(Client, id, PRICE);
    assert_eq!(env.balance(Client), client0 - PRICE);

    env.ok(Artist, "submit_sketch", args![id, h(2)]);
    env.ok(Client, "approve_sketch", args![id]);
    // 30% released, 5% of that to the platform.
    assert_eq!(env.balance(Artist), artist0 + 30 * TARI * 95 / 100);
    assert_eq!(env.balance(Platform), platform0 + 30 * TARI * 5 / 100);

    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "accept", args![id]);
    env.ok(Artist, "claim", args![id, key_half()]);

    assert_eq!(env.balance(Artist), artist0 + PRICE * 95 / 100);
    assert_eq!(env.balance(Platform), platform0 + PRICE * 5 / 100);
    assert_eq!(env.stat(2), 1, "completed");
    assert_eq!(env.revealed_key(id), Some(key_half()));
}

#[test]
fn commission_without_sketch_stage_goes_straight_to_final() {
    let mut env = setup_with(true, 0);
    let artist0 = env.balance(Artist);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 0);
    env.fund(Client, id, PRICE);
    env.fails(Artist, "submit_sketch", args![id, h(2)], "no sketch stage");
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "accept", args![id]);
    env.ok(Artist, "claim", args![id, key_half()]);
    assert_eq!(env.balance(Artist), artist0 + PRICE);
}

#[test]
fn open_slot_is_taken_by_the_first_funder() {
    let mut env = setup();
    let id = env.quote(None, PRICE, 0, 100, 10, 0);
    env.fund(Stranger, id, PRICE);
    env.fund_fails(Client, id, PRICE, "not awaiting payment");
    // The stranger is now the client of record.
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.fails(Client, "accept", args![id], "only the client");
    env.ok(Stranger, "accept", args![id]);
}

#[test]
fn tip_goes_straight_to_the_artist() {
    let mut env = setup();
    let artist0 = env.balance(Artist);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 0);
    let tx = env
        .test
        .transaction()
        .call_method(env.client.account, "withdraw", args![TARI_TOKEN, Amount::from(5 * TARI)])
        .put_last_instruction_output_on_workspace("tip")
        .call_method(env.desk, "tip", args![id, Workspace("tip")])
        .build_and_seal(&env.client.key);
    let proof = env.client.proof.clone();
    env.test.execute_expect_success(tx, vec![proof]);
    assert_eq!(env.balance(Artist), artist0 + 5 * TARI);
}

// ---------------------------------------------------------------------------
// Key-for-payment
// ---------------------------------------------------------------------------

#[test]
fn claim_needs_the_committed_key() {
    let mut env = setup();
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "accept", args![id]);
    env.fails(Artist, "claim", args![id, h(8)], "key does not match");
}

#[test]
fn claim_waits_for_acceptance_or_the_review_window() {
    let mut env = setup();
    let artist0 = env.balance(Artist);
    env.set_epoch(10);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.fails(Artist, "claim", args![id, key_half()], "not accepted yet");
    env.set_epoch(20); // submitted at 10, review 10 → open at 20
    // Anyone holding the key may trigger it; the money still goes to the artist.
    env.ok(Stranger, "claim", args![id, key_half()]);
    assert_eq!(env.balance(Artist), artist0 + PRICE * 95 / 100);
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

#[test]
fn only_the_artist_quotes_and_submits() {
    let mut env = setup();
    env.fails(Client, "quote", args![Option::<RistrettoPublicKeyBytes>::None, Amount::from(PRICE), 0u16, 100u64, 10u64, 0u8, h(1)], "only the artist");
    let id = env.quote(Some(env.client.pk), PRICE, 3_000, 100, 10, 1);
    env.fund(Client, id, PRICE);
    env.fails(Client, "submit_sketch", args![id, h(2)], "only the artist");
    env.fails(Stranger, "set_open", args![false], "only the artist");
}

#[test]
fn a_targeted_quote_rejects_other_clients_and_wrong_amounts() {
    let mut env = setup();
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 0);
    env.fund_fails(Stranger, id, PRICE, "another client");
    env.fund_fails(Client, id, PRICE - 1, "must equal");
    env.fund(Client, id, PRICE);
}

#[test]
fn anyone_may_pay_for_a_named_client_who_keeps_control() {
    let mut env = setup();
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 0);
    // A friend pays the client's quote; the commission stays under the client's key.
    let tx = env
        .test
        .transaction()
        .call_method(env.stranger.account, "withdraw", args![TARI_TOKEN, Amount::from(PRICE)])
        .put_last_instruction_output_on_workspace("pay")
        .call_method(env.desk, "fund", args![id, env.client.pk, env.client.account, Workspace("pay")])
        .build_and_seal(&env.stranger.key);
    let proof = env.stranger.proof.clone();
    env.test.execute_expect_success(tx, vec![proof]);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.fails(Stranger, "accept", args![id], "only the client");
    env.ok(Client, "accept", args![id]);
}

#[test]
fn only_the_client_approves_before_the_window_closes() {
    let mut env = setup();
    let artist0 = env.balance(Artist);
    env.set_epoch(5);
    let id = env.quote(Some(env.client.pk), PRICE, 5_000, 100, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_sketch", args![id, h(2)]);
    env.fails(Stranger, "approve_sketch", args![id], "only the client");
    env.set_epoch(15);
    env.ok(Stranger, "approve_sketch", args![id]);
    assert_eq!(env.balance(Artist), artist0 + 50 * TARI * 95 / 100);
}

#[test]
fn closed_desk_takes_no_quotes() {
    let mut env = setup();
    env.ok(Artist, "set_open", args![false]);
    env.fails(Artist, "quote", args![Option::<RistrettoPublicKeyBytes>::None, Amount::from(PRICE), 0u16, 100u64, 10u64, 0u8, h(1)], "closed");
}

// ---------------------------------------------------------------------------
// Revisions
// ---------------------------------------------------------------------------

#[test]
fn revisions_are_counted_and_bounded() {
    let mut env = setup();
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 3_000, 100, 10, 1);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_sketch", args![id, h(2)]);
    env.ok(Client, "request_revision", args![id, h(5)]);
    env.ok(Artist, "submit_sketch", args![id, h(6)]);
    env.fails(Client, "request_revision", args![id, h(5)], "no revisions left");
    env.ok(Client, "approve_sketch", args![id]);
    assert_eq!(env.stat(7), 1, "revisions");
}

#[test]
fn revision_after_the_window_is_refused() {
    let mut env = setup();
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 100, 10, 3);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.set_epoch(11);
    env.fails(Client, "request_revision", args![id, h(5)], "review window has closed");
}

#[test]
fn final_revision_returns_to_work_and_clears_the_commitment() {
    let mut env = setup();
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 3_000, 100, 10, 1);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_sketch", args![id, h(2)]);
    env.ok(Client, "approve_sketch", args![id]);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "request_revision", args![id, h(5)]);
    env.fails(Artist, "claim", args![id, key_half()], "not accepted yet");
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "accept", args![id]);
    env.ok(Artist, "claim", args![id, key_half()]);
}

// ---------------------------------------------------------------------------
// Refunds and cancellation
// ---------------------------------------------------------------------------

#[test]
fn missed_deadline_refunds_the_client_in_full() {
    let mut env = setup();
    let client0 = env.balance(Client);
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 3_000, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.set_epoch(51);
    env.fails(Stranger, "refund", args![id], "still has time");
    env.set_epoch(52);
    env.ok(Stranger, "refund", args![id]);
    assert_eq!(env.balance(Client), client0);
    assert_eq!(env.stat(3), 1, "refunded");
}

#[test]
fn refund_after_an_approved_sketch_returns_only_the_rest() {
    let mut env = setup();
    let client0 = env.balance(Client);
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 3_000, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_sketch", args![id, h(2)]);
    env.ok(Client, "approve_sketch", args![id]);
    env.set_epoch(60);
    env.ok(Client, "refund", args![id]);
    assert_eq!(env.balance(Client), client0 - 30 * TARI);
}

#[test]
fn an_unclaimed_final_eventually_refunds() {
    let mut env = setup();
    let client0 = env.balance(Client);
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.set_epoch(40);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    // submitted 40 + review 10 + deliver_within 50 = 100
    env.set_epoch(100);
    env.fails(Client, "refund", args![id], "still has time");
    env.set_epoch(101);
    env.ok(Client, "refund", args![id]);
    assert_eq!(env.balance(Client), client0);
}

#[test]
fn artist_cancel_returns_escrow_and_client_can_only_drop_unpaid_quotes() {
    let mut env = setup();
    let client0 = env.balance(Client);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.fails(Client, "cancel", args![id], "not allowed");
    env.ok(Artist, "cancel", args![id]);
    assert_eq!(env.balance(Client), client0);
    env.fails(Artist, "cancel", args![id], "no longer be cancelled");

    let id2 = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.ok(Client, "cancel", args![id2]);
}

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

#[test]
fn arbiter_splits_a_dispute_and_can_release_the_key() {
    let mut env = setup();
    let artist0 = env.balance(Artist);
    let client0 = env.balance(Client);
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "dispute", args![id, h(6)]);
    env.fails(Artist, "claim", args![id, key_half()], "not accepted yet");
    env.fails(Client, "resolve", args![id, 7_000u16, Option::<Hash32>::None], "only the arbiter");
    env.fails(Arbiter, "resolve", args![id, 7_000u16, Some(h(8))], "key does not match");
    env.ok(Arbiter, "resolve", args![id, 7_000u16, Some(key_half())]);
    assert_eq!(env.balance(Artist), artist0 + 70 * TARI * 95 / 100);
    assert_eq!(env.balance(Client), client0 - 70 * TARI);
    assert_eq!(env.revealed_key(id), Some(key_half()));
}

#[test]
fn dispute_needs_an_arbiter_and_an_open_window() {
    let mut env = setup_with(false, 0);
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.fails(Client, "dispute", args![id, h(6)], "no arbiter");

    let mut env = setup();
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.set_epoch(11);
    env.fails(Client, "dispute", args![id, h(6)], "review window has closed");
}

#[test]
fn a_silent_arbiter_cannot_lock_funds() {
    let mut env = setup_with(true, 0);
    let artist0 = env.balance(Artist);
    let client0 = env.balance(Client);
    env.set_epoch(1);
    let id = env.quote(Some(env.client.pk), PRICE, 0, 50, 10, 0);
    env.fund(Client, id, PRICE);
    env.ok(Artist, "submit_final", args![id, h(3), h(4), key_hash()]);
    env.ok(Client, "dispute", args![id, h(6)]);
    env.set_epoch(2_160);
    env.fails(Stranger, "settle_stale_dispute", args![id], "arbiter still has time");
    env.set_epoch(2_161);
    env.ok(Stranger, "settle_stale_dispute", args![id]);
    assert_eq!(env.balance(Artist), artist0 + PRICE / 2);
    assert_eq!(env.balance(Client), client0 - PRICE / 2);
}

// ---------------------------------------------------------------------------
// Desk configuration
// ---------------------------------------------------------------------------

#[test]
fn platform_fee_is_capped() {
    let mut test = TemplateTest::my_crate();
    let artist = party(&mut test);
    let tpl = test.get_template_address("FrisketDesk");
    let reason = test.execute_expect_failure(
        test.transaction()
            .call_function(tpl, "new", args![artist.account, TARI_TOKEN, Option::<RistrettoPublicKeyBytes>::None, Some(artist.account), 1_001u16, h(9)])
            .build_and_seal(&artist.key),
        vec![artist.proof.clone()],
    );
    assert!(format!("{reason:?}").contains("above 10%"));
    let reason = test.execute_expect_failure(
        test.transaction()
            .call_function(tpl, "new", args![artist.account, TARI_TOKEN, Option::<RistrettoPublicKeyBytes>::None, Option::<ComponentAddress>::None, 100u16, h(9)])
            .build_and_seal(&artist.key),
        vec![artist.proof.clone()],
    );
    assert!(format!("{reason:?}").contains("without a platform"));
}
