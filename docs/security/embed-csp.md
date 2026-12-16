# Design note: a Content-Security-Policy per embed in Control

Status: proposed (KAN-11303, design only). Follows KAN-9890. The page-wide hash policy tried in #873 was removed by cos ruling (a) on 16 Dec 2026. Reads so far: ctl-ui and muonui (both CHANGES, folded in here).

**Ship first, alone: KAN-11324.** Today a Diagnostics collector expression runs same-origin and unsandboxed (see Diagnostics below). The cloud access and refresh tokens sit in `localStorage` (`muon.cloud.token`, `muon.cloud.refresh`; see `session-token-storage.md`). Collectors come from the Diagnostics layout in the printer's Moonraker database. So anyone who can write that database (a shared or guest user, or a compromised printer) can take over the account of anyone who opens Diagnostics. That fix is migration step 1. It needs no policy change and must not wait for the rest of this design.

## Why one page-wide policy fails

A `srcdoc` frame inherits the policy of the page that made it, and so do an `about:blank` frame, a `blob:` frame and a `blob:` worker. A document or worker loaded from a URL uses its own response header instead. `document.open()` keeps the policy of the document it is called in. Control's hashes can only allow Control's own inline code, so two embeds broke under #873:

- **Diagnostics.** `sandboxedEval` runs `new Function` in a blank frame. That needs `'unsafe-eval'`.
- **The M1 screen.** MuonUI's inline scripts run in a `srcdoc` frame. Pinning a hash of MuonUI would break the screen on every MuonUI release, which cos calls a standing outage.

The iframe `csp` attribute cannot fix this: it works only in Chromium, and it can only tighten an inherited policy.

The rule: an embed that needs a looser policy than Control's is a document on its own URL, on Control's origin, and that URL's header carries the embed's own policy. Control's page policy then needs only `frame-src 'self'` for them.

## Which deployments get which policy

- **Hosted Control** (`https://control.muon3d.com`, from `muon-ops` `muon3d-control-https.conf`) gets the page policy below.
- **Printer-served Control** (MuonOS `fluidd.nginx.template` and its `muon-tls` copy) gets no page policy, as today (the rest of KAN-136). It does get the `/embed/*` locations and their headers, because the embeds are part of the same build.
- If printer-served Control ever gets a page policy, it also needs `http:` and `ws:` in `connect-src`, and `http:` in `img-src` and `media-src`, for LAN cameras and Moonraker. That is out of scope here.

## The embeds

| Embed | What it loads, and from where | Today |
|---|---|---|
| M1 screen (`components/m1/M1Screen.vue:66-76`) | One self-contained MuonUI embed build: inline JS and CSS, data: images. Control fetches it from the printer over the active route and keeps it in memory. It has no network of its own; one MessagePort goes to `services/panel-embed/bridge.ts`, behind an allowlist. | `srcdoc`, `sandbox="allow-scripts"`, `referrerpolicy="no-referrer"` |
| Diagnostics collectors (`plugins/sandboxedEval.ts:11,17-23`; callers `store/printer/actions.ts:298`, `MetricsCollectorConfig.vue:96`) | Collector expressions from the Diagnostics layout (Moonraker DB), string-built into code and `eval`'d over a copy of the printer status | A same-origin `about:blank` frame with **no sandbox** (KAN-11324) |
| Slicer (`views/Slice.vue:16-24,142,226`) | `embed.html`, its JS, WASM and blob: workers. By default `/slicer/embed.html` on Control's origin. `VUE_MUON_SLICER_URL` (build time) or the user's slicer address (`slicer-address.spec.ts`, runtime) can name another origin. | A URL frame with its own enforced header (`muon3d-control-https.conf:105`; MuonOS `/slicer/` map). No sandbox on the same origin; `CROSS_ORIGIN_SANDBOX` on another origin. |
| Library (`components/library/v2`, `services/library`) | In-page `fetch` to `library.muon3d.com` and `models.muon3d.com`, plus thumbnails from those hosts and from import sources (for example `media.printables.com`) | Not a frame |
| Iframe camera (`widgets/camera/services/IframeCamera.vue`) | The user's `stream_url`, which can be any host | A URL frame with no sandbox |
| Other cameras (`widgets/camera/services/*`) | MJPEG `<img>`, IP stream `<video src>`, HLS through hls.js (it fetches the playlist and segments, plays through MSE `blob:`, and runs a blob: worker), WebRTC (camera-streamer, go2rtc, MediaMTX) with http or ws signalling | In the page |
| Relay and Bluetooth transport (`services/muon-cloud/iroh.ts:23`) | `muon_link_web_bg.wasm` (vendored), plus relays over https and wss | In the page |
| File editor (`filesystem/setupMonaco.ts`) | Monaco workers (`vite-plugin-monaco-editor`), `onigasm.wasm`, injected `<style>` | In the page |
| 3D model, G-code preview | Draco decoder (`m1-3d/accurate/gltf-load.ts:28`; three's `DRACOLoader` runs WASM in blob: workers), `parseGcode.worker.ts` (a Vite URL worker) | In the page |

## The page policy (hosted Control)

The full policy is below; nothing is left to #873. Values in `<…>` are filled in at build or deploy time, never by hand:

- `<index-hash>` is the `sha256-` hash of the one inline `<script>` in `index.html` (line 7). The build writes it into the nginx include.
- `<slicer-origin>` is the origin of `VUE_MUON_SLICER_URL`, when that is set and differs from Control's.

```
Content-Security-Policy:
  default-src 'self';
  script-src 'self' '<index-hash>' 'wasm-unsafe-eval';
  worker-src 'self' blob:;
  style-src 'self' 'unsafe-inline';
  font-src 'self' data:;
  img-src 'self' data: blob: https:;
  media-src 'self' blob: mediastream: https:;
  connect-src 'self' wss://control.muon3d.com
    https://app.muon3d.com https://accounts.muon3d.com https://control.muon3d.com
    https://library.muon3d.com https://models.muon3d.com
    https: wss:;
  frame-src 'self' https://slicer.muon3d.com <slicer-origin>;
  object-src 'none';
  base-uri 'none';
  form-action 'self' https://app.muon3d.com https://accounts.muon3d.com;
  frame-ancestors 'none';
  report-uri https://observe.muon3d.com/csp;
  report-to csp
Reporting-Endpoints: csp="https://observe.muon3d.com/csp"
X-Frame-Options: DENY
```

`/auth/logout.html` is the one exception to `frame-ancestors 'none'` and `X-Frame-Options: DENY`: the console frames it for front-channel logout. It gets `frame-ancestors https://app.muon3d.com https://accounts.muon3d.com` and no `X-Frame-Options`, and it keeps its current no-inline-script form (`public/auth/logout.html:11`).

Why each source is there:

- **`script-src`**
  - `'self'` plus one hash, so no inline script runs except the reviewed one.
  - `'wasm-unsafe-eval'` is needed by three WebAssembly users: muon-link-web (`iroh.ts:23`), the Draco decoder (`gltf-load.ts:28`) and onigasm (`setupMonaco.ts:3-4`).
  - CSP cannot grant `'wasm-unsafe-eval'` to one file, only to a document or a worker. It allows compiling WebAssembly, not JS `eval`. Because `script-src` allows only Control's own files, only Control's code can use it.
  - Moving each module into a URL worker with its own header, so that the page could drop it, is optional step 7.
- **`worker-src 'self' blob:`**
  - `'self'` covers the Monaco workers and the G-code parser.
  - `blob:` covers three's `DRACOLoader` and hls.js (`enableWorker: true`, `HlsstreamCamera.vue:32`). Blob workers inherit this policy, so they gain nothing.
  - The slicer's blob workers run under the slicer's own header, so they don't affect this policy.
- **`style-src 'unsafe-inline'`:** Vuetify and Monaco inject `<style>`. Style injection cannot run script.
- **`connect-src`**
  - `'self'` plus the explicit `wss://control.muon3d.com`, because old WebKit does not let `'self'` match ws or wss.
  - The console API at `app.muon3d.com`, `accounts.muon3d.com` and `cloudBaseUrl()` (`muon-cloud/api.ts:194`). That address is the page's own origin, or a saved or configured console that must sit in that list. The list covers the `session-events` EventSource (`muon-cloud/session-events.ts`), the Library and the model service.
  - Then `https:` and `wss:`, for hosts that are only known at runtime:
    - the relay the console names in the session (`relayUrl`, `managed-transport/types.ts:60`; today `relay.muon3d.com`, `relay2` and `relay3`, but it is set at runtime);
    - the printers' secure names (`*.muon3d.com`);
    - user-added printers on https;
    - Spoolman (`store/spoolman/actions.ts:143`);
    - camera playlists, segments and WebRTC signalling (go2rtc's ws socket, `WebrtcGo2RtcCamera.vue:55`).
  - From an https page the browser already blocks `http:` and `ws:` as mixed content, so LAN http printers and cameras aren't reachable from hosted Control whatever the policy says. That is today's behaviour.
  - **Trade-off:** scheme sources mean the policy does not stop script that runs in the page from sending data out. The protection comes from `script-src` stopping injection in the first place, from `object-src 'none'`, and from `frame-src`. A narrower `connect-src` would need a header built per request, which is a separate decision.
- **`img-src https:`:** MJPEG cameras and import-source thumbnails. Not minimal. A later tightening would proxy thumbnails through `models.muon3d.com`.
- **`media-src`:** `blob:` for hls.js through MSE, `https:` for native HLS on Safari and IP-stream `<video src>`, and `mediastream:` for WebRTC. `srcObject` and getUserMedia are not covered by CSP.
- **`frame-src`:**
  - `'self'` covers `/slicer/` and the `/embed/*` shells, including the camera shell, which is what stops the iframe camera needing a broad entry on the page.
  - A slicer address the user sets at runtime on another origin can't be listed. The slicer view must say "this slicer address isn't allowed here" when it is refused.
- **`form-action`:** hosted sign-out POSTs a form to the console's `/logout` (`muon-cloud/state.ts:953-961`), so `'none'` would break it.
- **Reporting**
  - `report-uri` is the fallback for Firefox and WebKit; `report-to` is for Chromium.
  - The collector, `https://observe.muon3d.com/csp`, does not exist yet. Building it is a muon-observe ticket and a precondition of step 4.

**Minimum browsers:** Chrome and Edge 97, Firefox 102, Safari 16 (for `'wasm-unsafe-eval'`). Older browsers would need `'unsafe-eval'`, which is not offered: they are unsupported.

## Rules that apply to every `/embed/*` shell

- **The `sandbox` attribute is mandatory and never includes `allow-same-origin`** (the camera shell is the one reasoned exception below). The bridge already refuses `allow-same-origin` (`bridge.ts:96`). The attribute alone gives an opaque origin, so an old printer template without the `/embed/*` headers is equal to today's `srcdoc`, not a regression. Without the attribute and without the header, the embed would run with Control's origin and could reach the tokens.
- **No `'self'` in the shell headers.** Sandboxed documents have an opaque origin, and Gecko and WebKit have historically matched `'self'` against that origin rather than the URL's. So scripts are inline and allowed by `sha256-` hash (except the M1 shell, below), and `frame-ancestors` names Control's origins explicitly. On the printer that list is built by nginx from `$scheme://$http_host`, as the `/slicer/` map does.
- **The frame is created again on a second `load`.** A sandboxed frame can still navigate itself (CSP has no `navigate-to`), for example to a phishing page inside the bezel. The bridge's `origin === 'null'` check keeps the port safe. Control also watches each embed's frame, and a second `load` event tears it down and makes a new one.
- **nginx:** an `add_header` in a `location` drops the server-level headers. Each `/embed/*` location therefore includes a shared snippet that repeats HSTS, `nosniff` and `Referrer-Policy: no-referrer`. `scripts/check-nginx-templates.sh` is extended to accept that pattern.

## M1 screen: `/embed/m1-screen.html`

The frame changes from `srcdoc` to `src="/embed/m1-screen.html"`, with `sandbox="allow-scripts"` and no other flag (no same-origin, top-navigation, popups, forms or modals). The header is the printer's own `/panel` lock (`fluidd.nginx.template`, `location = /panel/index.html`), with the frame ancestors named explicitly:

```
Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
  img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';
  frame-ancestors https://control.muon3d.com <printer: $scheme://$http_host>; sandbox allow-scripts
```

**`'unsafe-inline'` with no hash or nonce, on purpose.** When a hash or nonce is present, browsers ignore `'unsafe-inline'`. That would block every MuonUI inline script that `document.write` adds. The shell's own few lines are inline too, and are allowed the same way. Nobody may "harden" this header with a hash. A comment in the nginx config says so, and the M1 test fails if it happens. This allows no more than today's `srcdoc` frame, which runs under no policy at all. It allows less, because `connect-src 'none'` is new. No MuonUI content is pinned, so a MuonUI release needs no Control change.

The handshake:

1. The shell posts `ready` to `parent`.
2. Control checks `event.source === frame.contentWindow` and `event.origin === 'null'`, then posts the HTML once, in reply to the first `ready` only. A frame that says `ready` again is torn down, not answered.
3. The shell accepts only a message whose `event.source === parent` and whose `event.origin === location.origin`. In a sandboxed document `location.origin` is still the URL's origin, while `self.origin` is "null". It then calls `document.open(); document.write(html); document.close()`, so the written document keeps the shell's policy.
4. MuonUI posts its hello to `parent` from the same window, origin "null". `bridge.ts` is unchanged.

The whole handshake must fit inside `HELLO_WAIT_MS` (8 s) and work with the `frameKey` re-creation in `M1Screen.vue`.

The fallback, if `document.write` proves fragile in a browser: the shell makes a nested `srcdoc` frame. That frame inherits the shell's policy, but `bridge.ts` must then accept the grandchild window, which is a security change to the bridge with its own read.

## Diagnostics: `/embed/eval.html` (KAN-11324, then KAN-11330)

**What shipped first, and why it differs (KAN-11324).**
- **The frame:** KAN-11324 ships the sandbox as a `srcdoc` frame (`src/plugins/sandboxedEval.ts`), with `sandbox="allow-scripts"` and its own `<meta>` policy: a hash-only script plus `'unsafe-eval'`, `connect-src 'none'`.
- **Why not `/embed/eval.html`:** a printer's nginx sends `X-Frame-Options: DENY` outside `/slicer/`, so a URL frame would break Diagnostics on every printer-served Control until a MuonOS release.
- **Where collectors run:** in a dedicated `blob:` worker inside that frame (the frame's policy adds `worker-src blob:`, and the worker inherits the rest, so it has no network). The frame's own script only relays. A worker has no DOM, so a collector can't navigate the frame (`location`, a meta refresh, a link or a form). The frame terminates the worker after 800 ms, and a hung collector no longer blocks Control's page.
- **The protocol:** Control names the frame with its own origin. The frame says ready to that origin only, and takes a `MessageChannel` port only from its parent at that origin. Everything after that goes over the port.
- **The catch:** a `srcdoc` frame **inherits Control's page policy** as well as its own. Once a page policy on hosted Control leaves out `'unsafe-eval'` (steps 4 and 5, KAN-11332), the evaluator would never start.
- **The gate:** steps 4 and 5 are therefore gated on **KAN-11330**, the move to `/embed/eval.html` with its own header as described below, landing first.

The same-origin frame is replaced by `/embed/eval.html`, framed with `sandbox="allow-scripts"` and never `allow-same-origin`. Only an opaque-origin frame closes the escape. A Worker from a URL on Control's origin would not: it keeps Control's origin, so it can reach IndexedDB, the Cache API, BroadcastChannel and credentialed fetch.

The header:

```
Content-Security-Policy: default-src 'none'; script-src '<eval-hash>' 'unsafe-eval'; connect-src 'none';
  form-action 'none'; base-uri 'none'; frame-ancestors https://control.muon3d.com <printer: $scheme://$http_host>;
  sandbox allow-scripts
```

The evaluator is one inline script, and the build writes its `<eval-hash>` into the header. There is no external file, so there is no `'self'` to break in Gecko or WebKit.

The protocol:

- **(a) Control's side:** Control applies a reply only if `e.source === frame.contentWindow` and `e.origin === 'null'`.
- **(b) The evaluator's side:** it accepts a request only if `e.source === parent`, and it refuses to run at all if `parent === window`.
- **(c) Ids:** every request carries an id, and only a reply carrying the latest id is applied. Older replies are dropped.
- **(d) One in flight per feature:** a new status tick replaces the pending input rather than queueing it. Each tick carries a full clone of the printer status, so a queue would pile up.
- **(e) Timeout:** after 1 s with no reply, Control marks those collectors as errored, then removes and recreates the frame.
- **(f) Data, never code:** only `{printer status, collectors}` crosses, as structured data. Control no longer string-builds code (`actions.ts:298` does that today); the evaluator runs each collector with `new Function('printer', 'return (' + collector + ')')`. No token, config or store crosses.
- **(g) Validation:** Control reads the reply into a `Map`, keeps only the collector keys it asked for, and accepts only `number | string | boolean | null` values.
- **(h) Never as HTML:** results are never rendered as HTML.

**Hangs.** On Firefox and WebKit, and on Chromium without process isolation for sandboxed frames, the sandboxed frame shares Control's main thread. So a `while (true)` collector still freezes Control (no worse than today), and the timeout cannot stop it. The timeout recovers from collectors that are slow or throw, not from a hard hang. A later option is a collector budget enforced when the collector is saved.

`sandboxedEval` becomes async, and both callers change: the status tick in `store/printer/actions.ts`, and the test button in `MetricsCollectorConfig.vue`.

## Slicer

No change to the slicer's own policy, because both of its hosts already send one. Its sandbox flags stay as they are (none on the same origin, `CROSS_ORIGIN_SANDBOX` on a foreign one, which is safe because that origin is foreign). Control's page lists it in `frame-src`, as above.

## Iframe camera: `/embed/camera.html`

The page's `frame-src` stays `'self'` plus the slicer. An iframe camera frames `/embed/camera.html#<encoded stream URL>`. The shell checks the URL (http or https only, no credentials, the same rules as `slicerUrl.ts`) and puts it in one nested iframe. Its header:

```
Content-Security-Policy: default-src 'none'; script-src '<camera-hash>'; style-src 'unsafe-inline';
  frame-src https: <printer copy: http:>; base-uri 'none'; form-action 'none';
  frame-ancestors https://control.muon3d.com <printer: $scheme://$http_host>
```

Sandbox flags:

- **The outer frame:** `sandbox="allow-scripts"`. The nested frame inherits that sandbox, so a camera page runs with an opaque origin. Most camera pages (go2rtc, MediaMTX, camera-streamer UIs) need no storage.
- **A same-origin `stream_url`:** for example `/webcam/` on the printer copy. It is refused, never framed with `allow-same-origin`, because that combination voids the sandbox.
- **A cross-origin camera that needs its own cookies:** the user can turn on an "allow this camera its own storage" setting for that camera only. This adds `allow-same-origin` to the outer frame, and only when the camera URL's origin differs from Control's. It is safe then because the shell runs only its hashed script, and the camera is on another origin.

On hosted Control an http camera is mixed content and stays blocked. The shell says so in words.

## Migration order

Each step ships on its own.

1. **KAN-11324:** the collector sandbox (a `srcdoc` frame for now, see Diagnostics), the protocol above, and async `sandboxedEval`. No policy change. Rolled back by a code revert. **KAN-11330** then moves it to `/embed/eval.html` with its own header, once the servers send one for `/embed/`.
2. **`/embed/m1-screen.html` and `/embed/camera.html`.** Headers go in `muon-ops`, and in the MuonOS template plus its `muon-tls` copy. Control switches the M1 frame from `srcdoc` to the shell and the iframe camera to its shell. Rolled back by a code revert (the old frames come back).
3. **The reporting collector** at `observe.muon3d.com/csp` (a muon-observe ticket).
4. **The page policy in report-only mode on hosted Control**, behind the switch below. **Gated on KAN-11330:** until then the srcdoc evaluator inherits this policy, which has no `'unsafe-eval'`. It runs until a full release shows zero violations from first-party embeds (M1, Diagnostics, slicer, Library, every camera type, transport, editor, 3D) on the CI route crawl and in the collected reports.
5. **Enforce** by flipping the switch. Cameras already moved in step 2, so enforcing breaks no first-party embed.
6. **Later, optional:** Trusted Types (`require-trusted-types-for 'script'`, Chromium only), report-only first.
7. **Later, optional:** move WebAssembly into URL workers so the page can drop `'wasm-unsafe-eval'`.

**The switch and rollback.** `muon-ops` gets an include, `control-csp-mode.conf`, which sets one nginx variable to `enforce` or `report-only`. A `map` turns that into either a `Content-Security-Policy` header or a `Content-Security-Policy-Report-Only` header, carrying the same value. Changing it is a one-line change, a reload, and no Control build.

- cos makes the change through the usual muon-ops route on the production VPS, which needs Jack's go. It takes minutes.
- The default after step 4 is `report-only`.
- Any production breakage traced to the policy is rolled back by flipping to `report-only`, not by editing sources live.

Printer-served Control has no page policy, so there is no switch to add to MuonOS.

## Tests

These are Playwright e2e tests run in CI, never locally, in the **Chromium, Firefox and WebKit** projects. Each serves the real headers from a test nginx config that `muon-ops` `nginx/tests` also checks. A positive test fails on any `securitypolicyviolation` event.

**Positive tests**

- **M1 screen:** the current MuonUI embed build loads through the shell, the home screen shows, and a status round trip completes over the bridge.
- **MuonUI's own CI:** it runs the same M1 test against its built `index.html` and the shell's header. This catches a MuonUI build that breaks the single-file, no-network contract before it ships.
- **Diagnostics:** a collector returns its value; a stale reply (an old id) is dropped.
- **Slicer:** loads and reports ready, on the same origin and on a foreign one.
- **Library:** the browse page, its thumbnails and one model fetch.
- **Cameras:** one each of MJPEG, HLS (with the hls.js worker), IP stream, go2rtc WebRTC, and iframe-through-the-shell.
- **Transport and editor:** a managed session connects through the relay (muon-link-web WebAssembly), and the file editor opens with highlighting (Monaco workers, onigasm).
- **3D:** the accurate M1 model loads (the Draco blob worker).
- **Route crawl:** every route, with the page policy in report-only mode, fails on any report.

**Negative tests**

- **Diagnostics:**
  - `localStorage`, `parent.document` and `parent.localStorage` all throw from a collector;
  - a `fetch` from the evaluator is blocked;
  - a collector that only times out leaves the collectors errored and the frame recreated.
- **M1 screen:**
  - a `fetch` from inside the embed is blocked;
  - the bridge refuses a frame that carries `allow-same-origin`;
  - a second `load` on the frame tears it down;
  - a second `ready` gets no HTML;
  - a hash or nonce added to the shell's header makes the test fail.
- **Camera:** a same-origin `stream_url` is refused, and an http camera on hosted Control shows the mixed-content message.
- **Control:** a foreign origin's attempt to frame a Control page is refused, while the console origin can frame `/auth/logout.html`.

## Risks

- **`document.write`:** the Firefox and WebKit runs of the M1 tests must pass before step 2 ships. If they don't, use the nested-frame fallback, which needs its own bridge read.
- **Size:** a 1 to 2 MB MuonUI build is copied once by `postMessage`, which is about the cost of `srcdoc` today. If needed it can be sent as a transferable `ArrayBuffer`.
- **Hangs:** a collector that loops forever still freezes Control on most browsers (see Diagnostics).
- **Settings that change at runtime:** a user-set slicer address on a foreign origin is refused with a message. Cameras and printers are covered by scheme sources or the camera shell.
- **Sending data out:** accepted, as explained under `connect-src`.
