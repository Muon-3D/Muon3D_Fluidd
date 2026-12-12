# ci/

`classify.mjs` is the advisory CI lane classifier (KAN-10047). It maps the files
changed in a PR or push to a lane. Rules are allow-lists; unknown paths, errors,
an empty diff, more than 300 files and the `ci:full` label all give L2. The
highest lane wins. Allow-list rules match the exact-case path; always-L2 rules
match the lower-cased path (so `SRC/Components/x.vue` is L2, not L1).

    node ci/classify.mjs --base <sha> [--head HEAD] [--labels "a,b"] [--json]
    npx vitest run ci/

## Lanes (D-328)

| Lane | Files |
|---|---|
| L0 | stylesheets (css/scss/sass under src, docs, public); raster images and woff2 fonts under src/assets, src/scss, public/img, public/fonts; markdown; docs/** text, style and raster media |
| L1 | `src/components/**` and `src/views/**` (.vue/.ts) unless the path names a sensitive area (auth, account, session, socket, network, cloud, ...); locale copy `src/locales/**`; SVG under src/assets, src/scss, public, docs; **test-only**: unit specs (`src/**/*.spec.ts`, `*.test.ts`, incl. `__tests__/`) and e2e specs (`e2e/**/*.spec.ts`) |
| L2 | everything else, always including: `.github/**`, `ci/**`, package manifests and lockfiles, env files, any build/vite/vitest/playwright/eslint/ts config, `src/api`, `src/aux_api`, `src/store`, `src/router`, `src/workers`, service worker, `tests/**`, and test harness: fixtures, mocks, fakes, snapshots, setup files, non-spec files under `__tests__/`, non-spec files under `e2e/` (helpers, mock server, screenshots) |

Why locale and SVG are L1, not L0: locale strings can break text-asserting e2e
and are rendered through `v-html` in places; SVG can carry `<script>` and event
handlers. Raster images, fonts, CSS and docs cannot, so they stay L0.

Test-only rules run before the directory rules, so a spec under `src/store/` or
`src/api/` is L1 on its own. A spec next to a real `src` change takes that
change's lane (highest wins).

Advisory only: `.github/workflows/ci-lane.yml` reports the lane and gates
nothing. Before lanes become binding, run the classifier from the base ref, not
from the PR (a PR can edit it); ci/** and .github/** are always L2.
