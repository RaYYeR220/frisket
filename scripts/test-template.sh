#!/bin/sh
# Runs the template test-suite in a Linux container (the engine JIT used by
# tari_template_test_tooling does not build on Windows).
set -e
cd "$(dirname "$0")/../template"
docker run --rm \
  -v "$(pwd -W 2>/dev/null || pwd):/src:ro" \
  -v frisket-cargo-registry:/usr/local/cargo/registry \
  -v frisket-work:/work \
  -w /work \
  rust:1-bookworm \
  sh -c 'rustup target add wasm32-unknown-unknown >/dev/null 2>&1; \
         mkdir -p /work/template && cd /work/template && \
         cp -r /src/Cargo.toml /src/src /src/tests . && \
         cp /src/Cargo.lock . 2>/dev/null || true; \
         cargo test '"$*"
