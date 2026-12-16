# Hosted Control CSP (KAN-9890)

The web deploy ships static files. The VPS owner installs the response
headers separately. The patch targets the app vhost in
`muon-link-cloud` (tested at `2a846c8`). Its Control vhost is generated
from that same block. The two includes cover the root, index and SPA
fallback. They leave the console API, slicer policy and printer images alone.
Both HTML locations repeat HSTS because nginx stops inheriting server
headers when a location adds its own.

## Verify before rollout

With Node, Playwright Chromium, nginx and a sibling checkout of
`muon-link-cloud` (or set `CLOUD_REPO` to its absolute path), run from Fluidd:

```sh
npm run build
bash server/control/test-csp.sh
```

The test applies the patch to a temporary copy, serves the production build
with those locations on loopback and checks the real HTTP responses. It
also boots Control in Chromium with external HTTP requests intercepted.
The policy permits local printer HTTP and WebSocket connections, remote
printers and camera URLs, blob workers, WebAssembly and Vue inline styles.
Only same-origin scripts and the three hashed inline scripts are permitted.
Those are Monaco's worker setup, the early theme/config loader and the
post-paint bootstrap. Asset filenames live in the script's data attribute.

The Chromium check also records numeric Diagnostics samples and runs the
collector preview. Both evaluate user-defined JavaScript in a separately
served worker under `/assets/`. Keep the HTML policy scoped to the two
document locations. Applying it to the worker response or inlining the
worker as a blob would block collector evaluation. The page itself still
disallows JavaScript eval.

## VPS owner rollout

1. Deploy the matching Fluidd build first. Older builds embed changing
   filenames in the script text and would fail the hash check.
2. Back up the active nginx configuration. Install `control-csp.conf` as
   `/etc/nginx/snippets/control-csp.conf`. Apply `muon-link-cloud.patch`
   using `git apply` at the root of the matching cloud checkout. Review the
   app vhost against the live file before updating it. Preserve unrelated
   live changes.
3. Validate with `nginx -t`, reload the app configuration and regenerate
   Control per `crates/muon-console/deploy/control/README.md` (serve, then
   check). Verify both hosts and check sign-in, printer connectivity,
   camera and editor on staging before production.
4. From Fluidd run `node server/control/check-csp.mjs` for the live
   `https://control.muon3d.com` response check. Keep its results with
   the deployment record.

Before reverting to an older build, restore the previous nginx configuration
for both hosts, validate and reload. For future changes to inline code,
review the built script bytes and update the SHA-256 values. Allow both
revisions during a rolling upgrade, then retire the previous hashes once
the new build is serving and repeat the response check.
