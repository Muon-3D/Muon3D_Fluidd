# ci/

`classify.mjs` is the advisory CI lane classifier (KAN-10047). It maps the files
changed in a PR or push to a lane: L0 (style, copy, assets, docs), L1 (UI
component and view logic) or L2 (everything else, the full suite). Rules are
allow-lists; unknown paths, errors, an empty diff, more than 300 files and the
`ci:full` label all give L2. The highest lane wins.

    node ci/classify.mjs --base <sha> [--head HEAD] [--labels "a,b"] [--json]
    npx vitest run ci/

Advisory only: `.github/workflows/ci-lane.yml` reports the lane and gates
nothing. Before lanes become binding, run the classifier from the base ref, not
from the PR (a PR can edit it); ci/** and .github/** are always L2.
