# Design note: a Content-Security-Policy per embed in Control

Status: proposed (KAN-11303, design only). Follows KAN-9890. The page-wide hash policy tried in #873 was removed by cos ruling (a) on 16 Dec 2026.

## Why one page-wide policy fails

A `srcdoc` frame and an `about:blank` frame inherit the policy of the page that made them. So does a `blob:` frame. Control's hashes can only allow Control's own inline code. Two embeds broke under #873:

- **Diagnostics.** `sandboxedEval` runs `new Function` in a blank frame. That needs `'unsafe-eval'`, which a strict page policy refuses.
- **The M1 screen.** The printer's MuonUI page runs inline scripts in a `srcdoc` frame. Pinning a hash of MuonUI would break the screen on every MuonUI release, which cos calls a standing outage.

The iframe `csp` attribute cannot fix this. It works only in Chromium, and it can only tighten an inherited policy, never loosen it.

The rule this note proposes is simple. An embed that needs a looser policy than Control's must be a document loaded from its own URL, and that URL's response header carries the embed's own policy. Control's page policy then needs only `frame-src` (or `worker-src`) entries for those URLs.

## The embeds

| Embed | What it loads, and from where | How it is framed today |
|---|---|---|
| M1 screen (`src/components/m1/M1Screen.vue:66-76`) | One self-contained HTML file (MuonUI's embed build) with inline JS, CSS and data: images. Control fetches it from the printer over the active route (LAN or relay) and keeps it in memory. It has no network of its own: all traffic goes over one MessagePort to `services/panel-embed/bridge.ts`, behind an allowlist. | `srcdoc` with `sandbox="allow-scripts"` (opaque origin "null") and `referrerpolicy="no-referrer"` |
| Diagnostics collectors (`src/plugins/sandboxedEval.ts`, called from `store/printer/actions.ts:298` and `MetricsCollectorConfig.vue:96`) | Collector expressions from the user's Diagnostics layout, run with `eval` and `new Function` over a JSON copy of the printer status | A hidden same-origin `about:blank` frame. **This frame is not sandboxed**: the code runs with Control's origin and can reach `parent` (filed as KAN-11324). |
| Slicer (`src/views/Slice.vue:16-24`) | `embed.html`, its JS and WASM, plus a blob: worker. By default it comes from Control's own origin at `/slicer/embed.html`. A build can set `VUE_MUON_SLICER_URL` to another origin. | A URL frame. On the same origin there is no sandbox; on another origin it gets `CROSS_ORIGIN_SANDBOX`. It already has its own enforced policy header: `muon-ops` `muon3d-control-https.conf:105` on the cloud, and the MuonOS `fluidd.nginx.template` `/slicer/` map on printers. |
| Library (`components/library/v2`, `services/library`) | Not a frame. It is in-page Vue that uses `fetch` against `library.muon3d.com` and `models.muon3d.com`. Thumbnails come from those hosts and from import sources (for example `media.printables.com`). Cards open in a new tab with `noopener`. | None |
| Camera, iframe type (`widgets/camera/services/IframeCamera.vue`) | The user's `stream_url`, which can be any host | A URL frame with no sandbox |
| G-code preview, 3D model | `parseGcode.worker.ts` (a Vite worker from Control's origin). The accurate M1 model (`m1-3d/accurate/gltf-load.ts`) uses the Draco decoder in `public/draco`, which needs WASM. | A worker. The decoder runs in-page or as a worker. |

## The policy for each embed

### Control's page

It stays the #873 hash policy (KAN-9890). It needs these additions and nothing looser:

```
frame-src 'self' https://slicer.muon3d.com <configured slicer origin> <camera hosts, see risks>;
worker-src 'self' blob:;
script-src ... 'wasm-unsafe-eval';   (Draco)
connect-src 'self' https://library.muon3d.com https://models.muon3d.com <printer routes>;
img-src 'self' data: blob: https:;   (Library thumbnails from import sources)
```

### M1 screen: a shell page on Control's own origin

Serve a small static page from Control, for example `/embed/m1-screen.html`, built with Control's assets. It gets its own header, which is the same lock the printer already puts on its own copy (`fluidd.nginx.template`, `location = /panel/index.html`):

```
Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
  img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';
  frame-ancestors 'self'; sandbox allow-scripts
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
```

The frame changes from `srcdoc` to `src="/embed/m1-screen.html"`. Keep `sandbox="allow-scripts"` and nothing more: no `allow-same-origin`, no `allow-top-navigation`, no `allow-popups`, no `allow-forms`, no `allow-modals`. The CSP `sandbox` directive repeats this in case a framer forgets the attribute.

How the shell runs:

1. On load, the shell posts `ready` to its parent.
2. Control posts the MuonUI HTML to that frame's window only, checking `event.source`. It cannot name the opaque origin as a target, which is the same as the bridge does today.
3. The shell checks that the message came from `parent`, then runs `document.open(); document.write(html); document.close()`. A document written this way keeps the shell's policy, not Control's.
4. MuonUI then sends its hello to `parent` from the same window, with origin "null". `bridge.ts` stays unchanged.

The shell's own few lines of script are allowed by `'unsafe-inline'` in its own header. They could equally be a hash; hosting them in an external file instead is not possible, because `default-src 'none'` blocks external scripts.

**MuonUI releases.** No MuonUI content is pinned anywhere, so a new MuonUI build needs no change to Control. What MuonUI must keep is the contract its embed build already has: a single file, inline-only, and no network. The shell policy enforces that, so a MuonUI build that broke it would fail at once in the release test below rather than in the field. `'unsafe-inline'` here allows no more than the current setup (a `srcdoc` frame under no policy at all) does today, and less, because `connect-src 'none'` is new.

The fallback, if `document.write` proves fragile: the shell makes a nested `srcdoc` frame, which inherits the shell's policy and not Control's. In that case `bridge.ts` must accept the grandchild window (`frame.contentWindow.frames[0]`) as `event.source`. That is a security-relevant change to the bridge and needs its own review.

### Diagnostics: a sandboxed evaluator on its own URL

Replace the same-origin frame with `/embed/eval.html` in a frame with `sandbox="allow-scripts"`. A dedicated Worker from its own URL would also work, because a worker loaded from a URL takes the policy in its own response header. The page's header:

```
Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none';
  frame-ancestors 'self'; sandbox allow-scripts
```

The evaluator's own code is a same-origin file, `/embed/eval.js`. It receives `{printer, collectors}` by `postMessage` and posts back the results.

The cost is that `sandboxedEval` becomes asynchronous. Its two callers have to `await` it. The status-tick collector in `store/printer/actions.ts` should drop any result that arrives after the next tick. This change also fixes the existing escape: today a collector expression runs with Control's privileges.

### Slicer

The slicer needs no change to its own policy, because both of its hosts already send one. Control's page needs `frame-src` entries for `'self'` (`/slicer/`), for `https://slicer.muon3d.com`, and for whatever origin `VUE_MUON_SLICER_URL` gives. That last value is known at build time, so the build should write it into the header, not a hand-kept list. The cross-origin sandbox flags stay as they are.

### Library

The Library has no frame, so it gets no embed policy. It needs only the `connect-src` and `img-src` entries listed above.

## Risks

- **`document.write` behaviour.** It is deprecated for cross-site parser-inserted scripts, but this content is inline and the document is a single file, so that rule does not apply. Still, the Firefox and Safari tests below must pass before rollout. Otherwise use the nested-frame fallback.
- **Size.** A MuonUI build is about 1 to 2 MB. Sending it with `postMessage` copies it once (a structured clone), which is about the cost of `srcdoc` today. If needed it can be sent as a transferable `ArrayBuffer`.
- **Camera frames.** The iframe camera points at whatever host the user configured, so no static `frame-src` covers it. The options are `frame-src https: http:` (which defeats the point) or a build-time list plus a clear "blocked by policy" message in the widget. The recommendation is the list, with the printer's own routes as the default.
- **Settings for the slicer and camera that change at runtime.** A header can't follow a value the user edits. Where that happens, the frame should show "this address isn't allowed here" instead of failing silently.
- **Async evaluation in Diagnostics.** Charts lag by one message round trip. Results that arrive late must not overwrite newer ones.
- **Printer-served Control.** The MuonOS `fluidd.nginx.template` sends no policy for Control on purpose (the rest of KAN-136). The `/embed/*` headers must be added to that template and to the `muon-tls` copy too, or the printer copy will regress, since the shell would then run with no lock at all.

## Migration order

Each step ships on its own, and Control's page policy stays report-only until the last step.

1. **`/embed/eval.html` and async `sandboxedEval`** (KAN-11324, which should not wait for the rest of this design). This closes the same-origin escape and needs no policy change.
2. **`/embed/m1-screen.html` and the switch from `srcdoc` to the shell.** The headers go in `muon-ops` (cloud) and in the MuonOS template plus its `muon-tls` copy (printer).
3. **Control's page policy in report-only mode**, with the frame and connect lists above. Collect reports for one release.
4. **Enforce the page policy** (the #873 hashes plus these lists).
5. **Camera allowlist** and the "blocked here" messages.

## Tests: load each embed under the policy

These are Playwright e2e tests run in CI, never locally. Each one serves the real headers from a test nginx config that is also checked by `muon-ops` `nginx/tests`. Each test fails on any `securitypolicyviolation` event.

- **M1 screen:** load the current MuonUI embed build through the shell, see the home screen, complete one bridge round trip (status), and check that a `fetch` from inside the embed is blocked.
- **MuonUI release check:** run the same test in MuonUI's CI against its built `index.html` and the shell's policy. This catches a MuonUI build that breaks the single-file, no-network contract before it ships.
- **Diagnostics:** a collector expression returns a value, and reaching `parent.document` from the evaluator throws.
- **Slicer:** load the frame on the same origin and on a cross-origin host with the page policy enforced, and check that the frame reports ready.
- **Library:** the browse page loads, and the thumbnails and one model fetch succeed.
- **Camera:** a configured stream on an allowed host loads, and one on a host that is not allowed shows the message.
