import { createHash } from 'node:crypto'
import type { Page, Route } from '@playwright/test'

const GCODE_TEXT = 'G28\nG1 X10 Y10 F3000\nM84\n'
export const GCODE_BYTES = Buffer.from(GCODE_TEXT, 'utf8')
export const GCODE_SHA256 = createHash('sha256').update(GCODE_BYTES).digest('hex')

function makeFakeSlicerHtml (): string {
  const bytesJson = JSON.stringify([...GCODE_BYTES])
  return `<!doctype html>
<html>
<head>
  <meta name="muon3d-embed-hosts" content="'self'">
  <title>Fake Muon3D Slicer</title>
</head>
<body style="margin:0;padding:16px;background:#16191d;color:#fff;font-family:sans-serif">
  <div id="status">connecting</div>
  <div id="capabilities"></div>
  <button id="send-print" type="button">Send print</button>
  <button id="send-queue" type="button">Send queue</button>
  <button id="send-upload" type="button">Send upload</button>
  <pre id="progress">[]</pre>
  <pre id="result"></pre>
  <script>
    const GCODE = new Uint8Array(${bytesJson});
    const CHECKSUM = ${JSON.stringify(GCODE_SHA256)};
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    let port = null;
    let welcomed = false;
    let nextId = 1;
    const progressLog = [];

    window.addEventListener('message', (e) => {
      if (welcomed || e.source !== parent || !e.data || e.data.type !== 'welcome' || e.data.nonce !== nonce || !e.ports[0]) return;
      welcomed = true;
      port = e.ports[0];
      document.getElementById('status').textContent = 'ready';
      document.getElementById('capabilities').textContent = JSON.stringify(e.data.capabilities || []);
      port.onmessage = (m) => {
        const msg = m.data;
        if (!msg) return;
        if ('progress' in msg) {
          progressLog.push(msg.progress);
          document.getElementById('progress').textContent = JSON.stringify(progressLog);
          return;
        }
        if ('result' in msg) {
          document.getElementById('result').textContent = JSON.stringify({ ok: true, result: msg.result });
          return;
        }
        if ('error' in msg) {
          document.getElementById('result').textContent = JSON.stringify({ ok: false, error: msg.error });
        }
      };
    });

    const helloTimer = setInterval(() => {
      if (welcomed) { clearInterval(helloTimer); return; }
      parent.postMessage({
        protocol: 'printer-bridge',
        type: 'hello',
        versions: [1],
        app: 'e2e-slicer',
        appVersion: '0.6.0',
        nonce,
        features: ['ui.look', 'print.many']
      }, location.origin);
    }, 50);

    function sendMany(intent) {
      if (!port) return;
      document.getElementById('result').textContent = '';
      const copy = GCODE.slice();
      port.postMessage({
        v: 1,
        id: nextId++,
        op: 'print.many',
        params: {
          printer: null,
          name: 'benchy.gcode',
          body: copy.buffer,
          checksum: CHECKSUM,
          intent,
          summary: {
            printerModel: 'Muon3D M1',
            nozzleMm: 0.4,
            material: 'PLA',
            seconds: 2640
          }
        }
      }, [copy.buffer]);
    }

    document.getElementById('send-print').addEventListener('click', () => sendMany('print'));
    document.getElementById('send-queue').addEventListener('click', () => sendMany('queue'));
    document.getElementById('send-upload').addEventListener('click', () => sendMany('upload'));
  </script>
</body>
</html>`
}

export async function serveFakeSlicer (page: Page) {
  const html = makeFakeSlicerHtml()
  await page.route('**/slicer/embed.html*', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html })
  )
}
