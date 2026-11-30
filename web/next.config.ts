import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // The Ootle SDK ships wasm-bindgen ESM modules; load them natively in Node instead of bundling.
  serverExternalPackages: [
    "@tari-project/ootle",
    "@tari-project/ootle-indexer",
    "@tari-project/ootle-secret-key-wallet",
    "@tari-project/ootle-wasm",
    "@tari-project/ootle-wasm-bor",
  ],
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
