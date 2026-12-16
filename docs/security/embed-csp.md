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
| Other cameras (`widgets/camera/services/*`) | MJPEG `<img>` and HLS (hls.js with a blob: worker) from the camera's URL, often an http LAN address. go2rtc, camera-streamer and MediaMTX use WebRTC with ws or http signalling. | Not frames: they are covered by `img-src`, `media-src` and `connect-src` |
| Relay and Bluetooth transport (`muon-cloud/iroh.ts:23`) | The muon-link-web WebAssembly module (vendored), plus the session's relay over https and wss | In the page |
| File editor (`filesystem/setupMonaco.ts`) | Monaco's workers (`vite-plugin-monaco-editor`), the onigasm WebAssembly module and injected `<style>` | Workers from `'self'`, in the page |
| G-code preview, 3D model | `parseGcode.worker.ts` (a Vite worker from Control's origin). The accurate M1 model (`m1-3d/accurate/gltf-load.ts`) uses the Draco decoder in `public/draco`, which needs WASM. | A worker. The decoder runs in-page or as a worker. |

## The policy for each embed

### Control's page

`script-src` stays the #873 hash policy (KAN-9890), and it is the part that stops injected script. Control is served from two kinds of host, so the header is written per host, not per session:

- **Cloud Control:** `muon-ops` `muon3d-control-https.conf`, served over https.
- **Printer copy:** the MuonOS `fluidd.nginx.template` and its `muon-tls` copy. It is served over http on the LAN, or over https through the printer's https name.

The page HTML is a static, cached file on both kinds of host, so a header made per session is not possible.

```
default-src 'self';
script-src 'self' <#873 hashes> 'wasm-unsafe-eval';
worker-src 'self' blob:;
style-src 'self' 'unsafe-inline';           (Monaco and Vuetify inject <style>)
frame-src 'self' https://slicer.muon3d.com <VUE_MUON_SLICER_URL origin>;
connect-src 'self' https: wss: <printer copy only: http: ws:>;
img-src 'self' data: blob: https: <printer copy only: http:>;
media-src 'self' blob: mediastream: https: <printer copy only: http:>;
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'
```

#### Hosts known only at runtime

`connect-src`, `img-src` and `media-src` use scheme sources, not host lists. Every host below is either chosen by the user or given by a session, so no header written ahead of time can list it.

| Host | Used by | How it is handled |
|---|---|---|
| Session `relayUrl` (`managed-transport/types.ts:60`) and `relay_url` (`muon-cloud/relay.ts`) | Managed transport, Bluetooth pairing | `https:` and `wss:`. A relay outside Muon's own domains is already refused by the transport. CSP adds nothing on top of that check. |
| Printers the user adds (`store/config/actions.ts:34-50`: apiUrl and socketUrl, often a bare LAN IP) | The REST API and the Moonraker socket | On the cloud: `https:` and `wss:` only. The browser already blocks http and ws from an https page as mixed content, so naming them would allow nothing more. On the printer copy: `http:` and `ws:` as well. CSP cannot name private-network ranges, so a scheme is the narrowest source that works. |
| Spoolman (`store/spoolman/actions.ts:143`, Moonraker's `spoolman.server`) | REST, plus a ws feed | The same scheme sources as for printers |
| go2rtc and other WebRTC signalling (`WebrtcGo2RtcCamera.vue:55`, a ws or wss socket) | Cameras | The same scheme sources as for printers. The media itself arrives through a `srcObject` stream, which `media-src` does not govern; `mediastream:` covers the stream. |
| MJPEG cameras (`Mjpegstreamer*Camera.vue`, an `<img>` pointed at an http LAN address) | Cameras | `img-src http:` on the printer copy only. On the cloud such a camera is mixed content and is blocked whatever the policy says. That is today's behaviour, and the camera widget should say so. |
| HLS cameras (`HlsstreamCamera.vue`) | hls.js, or native HLS on Safari | hls.js fetches the segments (`connect-src`) and plays them from a `blob:` source through Media Source Extensions (`media-src blob:`). Native Safari HLS sets the `<video>` source to the camera URL itself, which needs `media-src` with the camera's scheme. |

**What this gives up.** Scheme sources in `connect-src` mean the policy does not stop script that runs in the page from sending data out. That is accepted: on the LAN copy, no policy written ahead of time could list the hosts anyway. The protection comes from `script-src`, which with hashes only stops script being injected in the first place, from `object-src 'none'`, and from frames that stay limited to `'self'` and the slicer. If a narrower `connect-src` is wanted later, it needs Control's HTML to be served dynamically with a header built per request. That is a separate decision and is not part of this design.

#### WebAssembly and workers

`'wasm-unsafe-eval'` cannot be limited to one file. CSP grants it to the whole document, or to one worker. It lets the page compile WebAssembly; it does not allow `eval` or `new Function` in JS. Because `script-src` lets only Control's own hashed files run, only Control's code can compile WebAssembly. The page uses three WebAssembly modules:

- **muon-link-web** (`muon-cloud/iroh.ts:23`, `vendor/muon-link-web/8d40fca/muon_link_web_bg.wasm`): the relay and Bluetooth transport. It runs on the page.
- **onigasm** (`filesystem/setupMonaco.ts:3-4`): the Monaco grammar engine.
- **The Draco decoder** (`public/draco`, `m1-3d/accurate/gltf-load.ts`).

To take `'wasm-unsafe-eval'` off the page altogether, each module would have to move into its own worker, served from its own URL with its own header. That is not worth the cost for muon-link-web, which drives WebTransport and Web Bluetooth from the page. It is listed below as a later step.

The page's workers all come from `'self'`: Monaco's editor and language workers (`vite-plugin-monaco-editor`), the G-code parser, and hls.js. hls.js makes its worker from a `blob:` URL when `enableWorker` is true, which `HlsstreamCamera.vue:32` sets. The slicer also uses blob: workers. Hence `worker-src 'self' blob:`.

A worker made from a `blob:` URL inherits the page's policy, so it gains nothing that the page doesn't already have.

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

The evaluator's own code is a same-origin file, `/embed/eval.js`. In the deployed header, `'self'` is written as that file's absolute URL (see "'self' in a sandboxed document" below). It receives `{printer, collectors}` by `postMessage` and posts back the results.

The cost is that `sandboxedEval` becomes asynchronous. Its two callers have to `await` it. The status-tick collector in `store/printer/actions.ts` should drop any result that arrives after the next tick. This change also fixes the existing escape: today a collector expression runs with Control's privileges.

### Slicer

The slicer needs no change to its own policy, because both of its hosts already send one. Control's page needs `frame-src` entries for `'self'` (`/slicer/`), for `https://slicer.muon3d.com`, and for whatever origin `VUE_MUON_SLICER_URL` gives. That last value is known at build time, so the build should write it into the header, not a hand-kept list. The cross-origin sandbox flags stay as they are.

### Library

The Library has no frame, so it gets no embed policy. The scheme sources above already cover `library.muon3d.com`, `models.muon3d.com` and thumbnails from import sources.

### Iframe camera: a camera shell on Control's own origin

A static `frame-src` on Control's page cannot cover a camera page on a LAN address that the user typed. A frame on Control's page pointing at such an address would be blocked. Instead, serve `/embed/camera.html` from Control and frame it with:

- `sandbox="allow-scripts allow-same-origin"`;
- `src="/embed/camera.html#<url-encoded stream URL>"`.

The shell checks the URL (http or https only, no credentials, the same rules as `slicerUrl.ts`), then puts it in one nested iframe. Its header carries the broad frame rule, so Control's page does not have to:

```
Content-Security-Policy: default-src 'none'; script-src <absolute origin>/embed/camera.js;
  style-src 'unsafe-inline'; frame-src http: https:; frame-ancestors 'self'
```

The shell has `allow-same-origin` so that the nested camera page keeps its own origin, which some camera pages need for their cookies and storage. That is safe here because the shell runs nothing but its own file and takes no input except a checked URL. The nested camera page sits on another origin, so it can't reach Control. One case is unchanged from today: a camera served from Control's own origin (`/webcam/` on the printer copy) is still same-origin with Control.

On the cloud, an http camera stays mixed content and is blocked. The shell should say so in words rather than leave a blank frame.

### 'self' in a sandboxed document

In a sandboxed document with an opaque origin, current browsers match `'self'` against the URL the document was served from. Older Firefox and Safari matched it against the opaque origin, so they blocked the document's own script.

So each `/embed/*` header names its own script by absolute URL, for example `script-src https://control.muon3d.com/embed/eval.js`. On the printer, nginx builds it from `$scheme://$http_host`, which is the pattern the `/slicer/` map already uses (`fluidd.nginx.template`, the `/slicer/` map near line 814).

## Risks

- **`document.write` behaviour.** It is deprecated for cross-site parser-inserted scripts, but this content is inline and the document is a single file, so that rule does not apply. Still, the Firefox and Safari tests below must pass before rollout. Otherwise use the nested-frame fallback.
- **Size.** A MuonUI build is about 1 to 2 MB. Sending it with `postMessage` copies it once (a structured clone), which is about the cost of `srcdoc` today. If needed it can be sent as a transferable `ArrayBuffer`.
- **Camera frames.** The shell's `frame-src http: https:` is broad on purpose. It is limited to one sandboxed document that runs only its own file, and it keeps Control's page at `'self'` plus the slicer.
- **Settings that change at runtime.** A header can't follow a value the user edits. The slicer origin is fixed at build time. Cameras, Spoolman and added printers are covered by scheme sources (see "Hosts known only at runtime"). Anything still refused should show "this address isn't allowed here" instead of failing silently.
- **Scheme sources in `connect-src`.** They mean the policy does not stop data being sent out, which is accepted above. Narrowing it needs HTML served dynamically, which is a separate decision.
- **Async evaluation in Diagnostics.** Charts lag by one message round trip. Results that arrive late must not overwrite newer ones.
- **Printer-served Control.** The MuonOS `fluidd.nginx.template` sends no policy for Control on purpose (the rest of KAN-136). The `/embed/*` headers must be added to that template and to the `muon-tls` copy too, or the printer copy will regress, since the shell would then run with no lock at all.

## Migration order

Each step ships on its own, and Control's page policy stays report-only until the last step.

1. **`/embed/eval.html` and async `sandboxedEval`** (KAN-11324, which should not wait for the rest of this design). This closes the same-origin escape and needs no policy change.
2. **`/embed/m1-screen.html` and the switch from `srcdoc` to the shell.** The headers go in `muon-ops` (cloud) and in the MuonOS template plus its `muon-tls` copy (printer).
3. **Control's page policy in report-only mode**, with the frame and connect lists above. Collect reports for one release.
4. **Enforce the page policy** (the #873 hashes plus these lists).
5. **`/embed/camera.html` shell** for iframe cameras, plus the "blocked here" messages.
6. **Later, optional:** move WebAssembly modules into workers served from their own URLs, so that `'wasm-unsafe-eval'` can come off the page.

## Tests: load each embed under the policy

These are Playwright e2e tests run in CI, never locally. Each one serves the real headers from a test nginx config that is also checked by `muon-ops` `nginx/tests`. Each test fails on any `securitypolicyviolation` event.

- **M1 screen:** load the current MuonUI embed build through the shell, see the home screen, complete one bridge round trip (status), and check that a `fetch` from inside the embed is blocked.
- **MuonUI release check:** run the same test in MuonUI's CI against its built `index.html` and the shell's policy. This catches a MuonUI build that breaks the single-file, no-network contract before it ships.
- **Diagnostics:** a collector expression returns a value, and reaching `parent.document` from the evaluator throws.
- **Slicer:** load the frame on the same origin and on a cross-origin host with the page policy enforced, and check that the frame reports ready.
- **Library:** the browse page loads, and the thumbnails and one model fetch succeed.
- **Camera:** through the shell, an iframe camera on a LAN http address loads on the printer copy, and on the cloud it shows the mixed-content message. MJPEG, HLS (using the hls.js worker) and go2rtc streams play under the page policy on the printer copy.
- **Transport and editor:** a managed session connects through the relay (muon-link-web WebAssembly), and the file editor opens with syntax highlighting (Monaco workers and onigasm).
- **Route crawl:** visit every route with the page policy in report-only mode, and fail on any report. This catches the embed that this list missed.

Run every test in the Chromium, Firefox and WebKit Playwright projects. The `'self'` difference in sandboxed documents, and the `document.write` path, are both browser-specific.
