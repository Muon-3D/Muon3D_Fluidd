# Source of muon-link-web

Source: https://github.com/Muon-3D/muon-link, crate `crates/muon-link-web`, commit `2c5e3b144b92600ed72222145cf80f585127aeac`
(muon-link main; contains #187 `PrinterSession.connectWebTransport` and #209, which constructs the browser's `WebTransport`).
Built by muon-link's CI (the "Browser client (wasm32-unknown-unknown)" job, run 51206321251,
https://github.com/Muon-3D/muon-link/actions/runs/51206321251) and published as the prerelease `web-2c5e3b14`, asset
`muon-link-web-2c5e3b14.tar.gz` (https://github.com/Muon-3D/muon-link/releases/tag/web-2c5e3b14, tarball SHA-256
`772bbc2b03711f4347c1d378f5b2cd9148046a66a39d94030cabc4a887b1b0bf`). The glue and WASM here are that tarball's bytes;
its `SHA256SUMS` and `BUILD-INFO.json` match the lockfile. CI does not remap build paths, so panic locations in the WASM name
`/home/runner/.cargo/registry/...`.

SHA-256 of the CI-built files:
- `muon_link_web.js` `92843aac0d730006e9c00768250f1db0f089485d1a4bf332cc27e87f987b1958`
- `muon_link_web_bg.wasm` `bae9050b6ae7bcbd371535718e8803a4743f80a5957758709f7b74beda74d134`

Since 6f4aab9: one change in `crates/muon-link-web/src/wt.rs`, so the glue calls `new WebTransport(...)`. No crate,
export or class member changed, so the licence notices are the same apart from the commit they name.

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
Vite emits the licence notices under `/licenses/muon-link-web/2c5e3b1/`.
