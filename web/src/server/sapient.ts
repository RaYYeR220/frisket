// Builds `tari_createTransactionRequest` params for the Sapient wallet (window.tari).
// Payments use `withdrawStealthAndExecute`: the wallet reveals the amount into a bucket, saved as
// workspace id 1, which our follow-up `fund`/`tip` call consumes.
import "server-only";
import type { SapientBuildRequest } from "@/lib/api-types";
import { encode, TARI, TEMPLATE } from "./desk";

type Args = SapientBuildRequest["args"];
const s = (a: Args, k: string) => (a[k] === null || a[k] === undefined || a[k] === "" ? undefined : String(a[k]));
const n = (a: Args, k: string) => Number(a[k] ?? 0);

export function buildSapientRequest(req: SapientBuildRequest): Record<string, unknown> {
  const a = req.args ?? {};
  const desk = req.desk;
  const callMethod = (method: string, args: unknown[]) => ({ CallMethod: { call: { Address: desk }, method, args } });
  if (req.method !== "open_desk" && !desk?.startsWith("component_")) throw new Error("desk address required");

  switch (req.method) {
    case "open_desk":
      return {
        kind: "instructions",
        maxFee: "200000",
        instructions: [
          {
            CallFunction: {
              address: TEMPLATE.replace(/^template_/, ""),
              function: "new",
              args: encode.open_desk({
                payout: s(a, "payout")!,
                arbiter: s(a, "arbiter") ?? null,
                platform: s(a, "platform") ?? null,
                platformBps: n(a, "platformBps"),
                sheet: s(a, "sheet"),
              }),
            },
          },
        ],
        relatedComponents: [s(a, "payout")],
      };
    case "fund":
    case "tip": {
      const amount = s(a, "amount");
      if (!amount) throw new Error("amount required");
      const head =
        req.method === "fund"
          ? encode.fund({ id: n(a, "id"), client: s(a, "client")!, clientAccount: s(a, "clientAccount")! })
          : encode.tip({ id: n(a, "id") });
      return {
        kind: "withdrawStealthAndExecute",
        resourceAddress: TARI,
        amount,
        workspaceVarName: "payment",
        followUpInstructions: [callMethod(req.method, [...head, { Workspace: { id: 1, offset: null } }])],
        relatedComponents: [desk, ...(s(a, "clientAccount") ? [s(a, "clientAccount")] : [])],
        maxFee: "100000",
      };
    }
    default: {
      const f = (encode as Record<string, (x: any) => unknown[]>)[req.method];
      if (!f) throw new Error(`unknown method ${req.method}`);
      const args = f({
        id: n(a, "id"),
        client: s(a, "client") ?? null,
        price: s(a, "price") ?? "0",
        sketchBps: n(a, "sketchBps"),
        deliverWithin: n(a, "deliverWithin"),
        reviewEpochs: n(a, "reviewEpochs"),
        revisions: n(a, "revisions"),
        brief: s(a, "brief"),
        preview: s(a, "preview"),
        cipher: s(a, "cipher"),
        keyHash: s(a, "keyHash"),
        keyHalf: s(a, "keyHalf"),
        reason: s(a, "reason"),
        note: s(a, "note"),
        artistBps: n(a, "artistBps"),
        sheet: s(a, "sheet"),
        open: Boolean(a.open),
      });
      return { kind: "instructions", maxFee: "100000", instructions: [callMethod(req.method, args)], relatedComponents: [desk] };
    }
  }
}
