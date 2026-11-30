// Browser-side access to the Frisket API. Real `fetch` by default; the in-memory mock when
// NEXT_PUBLIC_FRISKET_MOCK=1 (inlined at build time, so the mock never ships otherwise).

import type {
  DeskView,
  SandboxStartResponse,
  SandboxStepRequest,
  SandboxStepResponse,
  UploadResponse,
} from "./api-types";

export interface FrisketApi {
  desk(address: string): Promise<DeskView>;
  sandboxStart(): Promise<SandboxStartResponse>;
  sandboxStep(req: SandboxStepRequest): Promise<SandboxStepResponse>;
  upload(bytes: Uint8Array, filename: string, owner: UploadOwner): Promise<UploadResponse>;
}

/** Which commission a sealed final belongs to (the server checks it before storing anything). */
export interface UploadOwner {
  desk: string;
  commissionId: number;
  token?: string;
}

export const MOCK = process.env.NEXT_PUBLIC_FRISKET_MOCK === "1";

export class ApiError extends Error {
  readonly status: number;
  readonly retryAfter?: number;
  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
  get rateLimited() {
    return this.status === 429;
  }
}

/** A mainnet step can take ~30 s to finalize; give it room before calling it lost. */
const STEP_TIMEOUT_MS = 120_000;

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, { ...init, cache: "no-store", signal: ctl.signal });
  } catch (e) {
    if (ctl.signal.aborted) {
      throw new ApiError(
        408,
        "No answer from the chain yet. The transaction may still land: refresh the state before you try again.",
      );
    }
    throw new ApiError(0, "Can't reach Frisket's server. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      detail = body.error || body.message || "";
    } catch {
      /* body was not JSON */
    }
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(ra) && ra > 0 ? ra : undefined;
      throw new ApiError(
        429,
        wait
          ? `The demo wallets are busy with other visitors. Try again in ${wait < 90 ? `${Math.ceil(wait)} s` : `${Math.ceil(wait / 60)} min`}.`
          : "The demo wallets are busy with other visitors. Try again in a minute.",
        wait,
      );
    }
    throw new ApiError(res.status, detail || `The server answered ${res.status}.`);
  }
  return (await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const realApi: FrisketApi = {
  desk: (address) => call<DeskView>(`/api/desk/${encodeURIComponent(address)}`),
  sandboxStart: () => call<SandboxStartResponse>("/api/sandbox/start", json({}), STEP_TIMEOUT_MS),
  sandboxStep: (req) => call<SandboxStepResponse>("/api/sandbox/step", json(req), STEP_TIMEOUT_MS),
  upload: (bytes, filename, owner) =>
    call<UploadResponse>(
      "/api/files",
      {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-filename": filename,
          "x-frisket-desk": owner.desk,
          "x-frisket-commission": String(owner.commissionId),
          ...(owner.token ? { "x-frisket-token": owner.token } : {}),
        },
        body: bytes as BodyInit,
      },
      STEP_TIMEOUT_MS,
    ),
};

async function impl(): Promise<FrisketApi> {
  if (MOCK) return (await import("./mock-api")).mockApi;
  return realApi;
}

export const api: FrisketApi = {
  desk: async (address) => (await impl()).desk(address),
  sandboxStart: async () => (await impl()).sandboxStart(),
  sandboxStep: async (req) => (await impl()).sandboxStep(req),
  upload: async (bytes, filename, owner) => (await impl()).upload(bytes, filename, owner),
};

/** Fetches a file as bytes (art from the API, or the sealed final). */
export async function fetchBytes(url: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch {
    throw new ApiError(0, `Couldn't download ${url.split("/").pop() || "the file"}.`);
  }
  if (!res.ok) throw new ApiError(res.status, `Couldn't download ${url.split("/").pop() || "the file"} (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
