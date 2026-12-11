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

Identity and access paths, policy and guard specs, and test infrastructure are
always L2. Production source lint rejects imports of test modules.

Other test-only rules run before the directory rules, so a spec under `src/store/` or
`src/api/` is L1 on its own. A spec next to a real `src` change takes that
change's lane (highest wins).

The lane report is informational. The E2E workflow uses the separate
change-to-spec allow-list in [e2e-selection.mjs](e2e-selection.mjs).

## Playwright coverage

Every PR, including drafts, gets a Playwright plan for its diff. Edit the
source globs and matching **existing** Playwright spec globs in
[e2e-selection.mjs](e2e-selection.mjs) when moving or adding coverage. A file
can match multiple areas. A changed browser spec selects itself under its
normal Playwright configuration. Access-related changes also select the
auth, accounts, sharing and role coverage when they match a source area.
Standalone changes to recognized Markdown docs are covered by BUILD without
dispatching Playwright.

For changed source modules the planner follows transitive importers in the base
and head snapshots. An importer outside a matched area's source globs triggers
full coverage.

An unmapped path, removed spec, broken mapping, harness, dependency, router,
shared store or CI change runs all CI suites. Label a PR with the existing
`ci:full` override to run all suites on demand. Develop pushes, nightly at
03:37 UTC and manual runs always run the full suite. Full coverage includes
main desktop/phone, accounts (Control and accounts host), help, year grid,
first paint and offline precache. The connection UI specs are part of main.
The production config runs the same main specs against an alternate build,
and the real-slicer config uses local-only tests.

The **Select Playwright specs** job summary shows why files matched and
lists the selected and omitted specs. **Playwright (desktop + phone)** is
the single required E2E check and reports the run outcome on its commit.

On PRs, the plan fails when the latest completed E2E run on develop from a
push or schedule failed. The `ci:full` label overrides this gate and still
requests full coverage.
