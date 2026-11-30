// Browser-side crypto for Frisket deliveries (WebCrypto only).
//
// The final file is encrypted with AES-256-GCM under a key derived from two halves:
//   key = HKDF-SHA256(ikm = key_half ‖ shared_secret, salt = "frisket/v1", info = <desk>/<id>)
// key_half is revealed on chain by `claim` (the payment transaction). shared_secret never touches
// the chain or our servers: it travels in the order link's #fragment between artist and client.
// The chain commits to sha256(key_half) when the final is submitted.

const enc = new TextEncoder();

export function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function fromHex(h: string): Uint8Array {
  const s = h.replace(/^0x/, "");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function randomBytes(n = 32): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

export async function sha256(data: Uint8Array | ArrayBuffer): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource)));
}

async function fileKey(keyHalf: Uint8Array, shared: Uint8Array, info: string): Promise<CryptoKey> {
  const ikm = new Uint8Array(keyHalf.length + shared.length);
  ikm.set(keyHalf);
  ikm.set(shared, keyHalf.length);
  const base = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("frisket/v1"), info: enc.encode(info) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Encrypts `plain`; output = 12-byte IV ‖ ciphertext+tag. */
export async function sealFile(plain: ArrayBuffer, keyHalf: Uint8Array, shared: Uint8Array, info: string): Promise<Uint8Array> {
  const key = await fileKey(keyHalf, shared, info);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, plain));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return out;
}

/** Decrypts a sealed file; throws if the key halves are wrong or the file was altered. */
export async function openFile(sealed: Uint8Array, keyHalf: Uint8Array, shared: Uint8Array, info: string): Promise<ArrayBuffer> {
  const key = await fileKey(keyHalf, shared, info);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(0, 12) as BufferSource }, key, sealed.slice(12) as BufferSource);
}

/** Everything an artist needs to submit a final: the sealed bytes and the three commitments. */
export async function prepareFinal(plain: ArrayBuffer, preview: ArrayBuffer, shared: Uint8Array, info: string) {
  const keyHalf = randomBytes(32);
  const sealed = await sealFile(plain, keyHalf, shared, info);
  return {
    keyHalf: toHex(keyHalf),
    keyHash: await sha256(keyHalf),
    sealed,
    cipherHash: await sha256(sealed),
    previewHash: await sha256(preview),
  };
}

// ---- Previews and sketches: sealed with the shared secret alone (no key half), so the client can
// open them as soon as they are delivered, while outsiders holding the URL cannot.
export async function sealPreview(plain: ArrayBuffer, shared: Uint8Array, info: string): Promise<Uint8Array> {
  return sealFile(plain, new Uint8Array(0), shared, `${info}/preview`);
}

export async function openPreview(sealed: Uint8Array, shared: Uint8Array, info: string): Promise<ArrayBuffer> {
  return openFile(sealed, new Uint8Array(0), shared, `${info}/preview`);
}

/** Sealed files are content-addressed by the hash the chain already holds. */
export const BLOB_BASE = process.env.NEXT_PUBLIC_BLOB_BASE ?? "https://thghvps4m1yokizr.public.blob.vercel-storage.com";
export function sealedUrl(desk: string, id: number, sha256hex: string): string {
  return `${BLOB_BASE}/sealed/${desk.slice(10, 26)}/${id}/${sha256hex}.bin`;
}

/** The order link carries the shared secret in its #fragment, which browsers never send to a server. */
export function readSecretFromHash(): Uint8Array | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/s=([0-9a-f]{64})/);
  return m ? fromHex(m[1]) : null;
}
