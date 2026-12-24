/** A printer screen that says it takes presses only on what is aimed at (KAN-13515), so Control lets input reach it. */
export const UPDATED_SCREEN = '<!doctype html><body style="background:#111">screen<script>window.parent.postMessage({ type: \'muon-panel-hello\', version: 1, pressNeedsTarget: true }, \'*\')</script></body>'
