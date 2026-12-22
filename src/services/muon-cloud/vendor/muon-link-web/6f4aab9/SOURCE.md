# Source of muon-link-web

Source: https://github.com/Muon-3D/muon-link, crate `crates/muon-link-web`, commit `6f4aab9b7aa6c4d62d6fc0e41cba152e01581821`
(muon-link main; contains #187 `b37d8a15`, `PrinterSession.connectWebTransport`).
Built by muon-link's CI (the "Browser client (wasm32-unknown-unknown)" job, run 48777371604,
https://github.com/Muon-3D/muon-link/actions/runs/48777371604) and published as the prerelease `web-6f4aab9b`, asset
`muon-link-web-6f4aab9b.tar.gz` (https://github.com/Muon-3D/muon-link/releases/tag/web-6f4aab9b, tarball SHA-256
`ead6d3c9882fd25696af0d94ab182fe879eb0363f3230437a3255c9fe7f6327f`). The glue and WASM here are that tarball's bytes;
its `SHA256SUMS` and `BUILD-INFO.json` match the lockfile. CI does not remap build paths, so panic locations in the WASM name
`/home/runner/.cargo/registry/...`.

SHA-256 of the CI-built files:
- `muon_link_web.js` `8034482675c38b93271f3e06c73fb2b79451b7ffbcbe2395bb2e3d7724994068`
- `muon_link_web_bg.wasm` `ccc46dc8cb30091df9d6720ca0e50d6f1556b760c6dc16581bb1edf11a7de508`

Since 8d40fca: `PrinterSession.connectWebTransport(url, certHashes, printerId)` is added, and the relay's request writer and
printer protocol types changed with it. No JavaScript export or class member used by Control was removed.

Toolchain (CI, x86_64-unknown-linux-gnu): rustc 1.97.1 (8bab26f4f 2026-07-14), from rust-toolchain.toml;
wasm-bindgen 0.2.127 (release binary, SHA-256 checked); zig 0.16.0 (ziglang, -target wasm32-freestanding).

```sh
rustup target add wasm32-unknown-unknown  # toolchain 1.97.1 (rust-toolchain.toml)
CC_wasm32_unknown_unknown="zig cc -target wasm32-freestanding, --target=* dropped"  AR_wasm32_unknown_unknown="zig ar"  # ziglang 0.16.0
cargo build --release --target wasm32-unknown-unknown -p muon-link-client -p muon-link-web --locked
wasm-bindgen --target web --out-dir pkg --out-name muon_link_web target/wasm32-unknown-unknown/release/muon_link_web.wasm
```

`LICENSE` is muon-link's at that commit (it has no `NOTICE` file, so that one is empty). `THIRD-PARTY-NOTICES.md` was
generated with the Muon3D Slicer's `scripts/build-muon-link-web.mjs` notices code (cargo tree and the crates' own licence
files) at that commit.

The build and Vitest verify every file against `muon-link-web.lock.json`. To update the pin, take a newer
`web-<sha8>` release (or build a clean source commit), copy the glue, WASM and licence notices, record their SHA-256
hashes, and update the two imports in `iroh.ts` and the module path in `bundled-client.spec.ts`.
Vite emits the licence notices under `/licenses/muon-link-web/6f4aab9/`.
