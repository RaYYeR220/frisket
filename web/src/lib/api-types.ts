// Shared types between the Frisket API routes and the UI.
// Amounts are strings of micro-TARI (1 TARI = 1_000_000 µT). Hashes and keys are lowercase hex.

export type Status =
  | "Quoted"
  | "Funded"
  | "SketchSubmitted"
  | "SketchApproved"
  | "FinalSubmitted"
  | "Accepted"
  | "Completed"
  | "Refunded"
  | "Cancelled"
  | "Disputed"
  | "Resolved";

export interface CommissionView {
  id: number;
  client: string | null; // owner public key hex
  clientAccount: string | null; // component_…
  price: string; // µT
  sketchBps: number;
  deliverWithin: number; // epochs
  reviewEpochs: number;
  revisionsLeft: number;
  brief: string; // hash hex
  status: Status;
  escrow: { vault: string; balance: string };
  fundedAt: number;
  deliverBy: number;
  submittedAt: number;
  sketchPreview: string | null;
  finalPreview: string | null;
  finalCipher: string | null;
  keyHash: string | null;
  keyHalf: string | null; // revealed by claim
  paidToArtist: string;
  returnedToClient: string;
  disputeReason: string | null;
  disputedAt: number;
}

export interface DeskStats {
  quoted: number;
  funded: number;
  completed: number;
  refunded: number;
  cancelled: number;
  disputed: number;
  resolved: number;
  revisions: number;
  paidToArtist: string;
  returnedToClients: string;
  tips: string;
}

export interface DeskView {
  address: string; // component_…
  template: string; // template_…
  network: "mainnet" | "esmeralda";
  artist: string; // owner public key hex
  payout: string; // component_…
  resource: string;
  arbiter: string | null;
  platform: string | null;
  platformBps: number;
  sheet: string;
  open: boolean;
  nextId: number;
  commissions: CommissionView[];
  stats: DeskStats;
  epoch: number;
}

export interface TxView {
  method: string; // e.g. "fund", "claim"
  txId: string;
  outcome: "Commit" | "Reject" | "FeeIntentCommit" | "DryRunAccept" | "DryRunReject";
  reason?: string; // engine rejection text, e.g. "key does not match the committed hash"
  fee: string; // µT charged
  explorer: string; // https://explorer.tari.mw/tx/<id>
  at: string; // ISO time
  signer: "artist" | "client" | "arbiter" | "anyone";
}

// ---- Sandbox ("Try both sides"): every step is a real mainnet transaction signed by our server ----

export type SandboxAction =
  | "fund"
  | "submit_sketch"
  | "approve_sketch"
  | "request_revision"
  | "submit_final"
  | "accept"
  | "wrong_key" // claim with a wrong key: the chain refuses it (outcome Reject)
  | "claim";

export interface SandboxRun {
  runId: string;
  token: string; // signed run token: send it back with every step and upload
  desk: string;
  commissionId: number;
  price: string; // µT, e.g. "100000"
  artist: { account: string; publicKey: string };
  client: { account: string; publicKey: string };
  art: { sketch: string; preview: string; final: string }; // URLs of the demo art (final is plaintext; the browser encrypts it)
  txs: TxView[];
  commission: CommissionView;
}

export interface SandboxStartResponse extends SandboxRun {}

export interface SandboxStepRequest {
  runId: string;
  token: string;
  desk: string;
  commissionId: number;
  action: SandboxAction;
  // submit_sketch / submit_final: hashes computed in the browser
  previewHash?: string;
  cipherHash?: string;
  keyHash?: string;
  // claim: the key half the browser generated; wrong_key: ignored (server sends a wrong one)
  keyHalf?: string;
}

export interface SandboxStepResponse {
  tx: TxView;
  commission: CommissionView;
  balances: { artist: string; client: string; escrow: string };
}

// ---- Files: ciphertext only ----
export interface UploadResponse {
  url: string;
  sha256: string;
  bytes: number;
}

// ---- Sapient (real wallets): the server returns params for window.tari.request({ method: "tari_createTransactionRequest", params }) ----
export interface SapientBuildRequest {
  desk?: string; // component_… (omit for "open_desk")
  method:
    | "open_desk"
    | "quote"
    | "fund"
    | "submit_sketch"
    | "approve_sketch"
    | "request_revision"
    | "submit_final"
    | "accept"
    | "claim"
    | "dispute"
    | "refund"
    | "cancel"
    | "tip"
    | "set_open";
  args: Record<string, string | number | boolean | null>;
}
export interface SapientBuildResponse {
  params: Record<string, unknown>;
}
