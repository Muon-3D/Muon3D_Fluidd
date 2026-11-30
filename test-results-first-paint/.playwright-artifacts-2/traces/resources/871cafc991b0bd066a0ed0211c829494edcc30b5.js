import { loaderGone, LOADER_ID } from "/src/services/startup/loader.ts";
import { reducedMotion } from "/src/util/motion.ts";
import { drawFrame, PALETTES, SIZE } from "/src/services/startup/first-paint/draw.ts";
import { rasterWordmark } from "/src/services/startup/first-paint/logo.ts";
import { FirstPaint, LEAD, LOGO_S } from "/src/services/startup/first-paint/progress.ts";
const CSS = `
#${LOADER_ID}.muon-loader--first-paint .muon-loader__bar,
#${LOADER_ID}.muon-loader--first-paint .muon-loader__word,
#${LOADER_ID}.muon-loader--first-paint .muon-loader__cached { display: none !important; }
.muon-first-paint { position: relative; width: var(--muon-first-paint-size, 320px); height: var(--muon-first-paint-size, 320px); }
.muon-first-paint canvas { display: block; width: 100%; height: 100%; }
.muon-first-paint__label {
  position: absolute; left: 0; right: 0; top: 60.8%; margin: 0; transform: translateY(-50%);
  text-align: center; white-space: nowrap; text-transform: uppercase; letter-spacing: 0.14em;
  font: 500 12px/1 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--muon-loader-muted);
}
.muon-first-paint__label[data-state=ready] { color: inherit; }
`;
const FONT = '17px "Krona One"';
const FONT_WAIT_MS = 300;
const now = () => performance.now() / 1e3;
function theme() {
  return document.documentElement.dataset.muonTheme === "light" ? "light" : "dark";
}
function readMark(loader) {
  const v = parseFloat(loader.style.getPropertyValue("--muon-loader-progress"));
  return Number.isFinite(v) ? v : 0;
}
export function mountFirstPaint({ follow, release }) {
  const loader = document.getElementById(LOADER_ID);
  if (!loader) {
    release();
    return;
  }
  const reduced = reducedMotion();
  const style = document.createElement("style");
  style.dataset.firstPaint = "";
  style.textContent = CSS;
  document.head.appendChild(style);
  const box = document.createElement("div");
  box.className = "muon-first-paint";
  box.dataset.tid = "first-paint";
  box.dataset.animating = String(!reduced);
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const label = document.createElement("p");
  label.className = "muon-first-paint__label";
  label.dataset.tid = "first-paint-label";
  box.append(canvas, label);
  loader.classList.add("muon-loader--first-paint");
  loader.appendChild(box);
  const app = document.getElementById("app");
  app?.setAttribute("aria-busy", "true");
  loader.setAttribute("aria-valuemin", "0");
  loader.setAttribute("aria-valuemax", "100");
  const ctx = canvas.getContext("2d");
  const model = new FirstPaint(now(), { reduced, loaderMark: readMark(loader) });
  let logo = null;
  let raf = 0;
  let giveUp = 0;
  let finished = false;
  let last = null;
  const size = () => Math.round(Math.min(460, Math.max(240, Math.min(window.innerWidth, window.innerHeight) - 32)));
  const fit = () => {
    const css = size();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    box.style.setProperty("--muon-first-paint-size", `${css}px`);
    canvas.width = Math.round(css * dpr);
    canvas.height = Math.round(css * dpr);
  };
  const publish = (frame) => {
    if (!last || last.label !== frame.label) {
      label.textContent = frame.label;
      label.dataset.state = frame.label === "Ready" ? "ready" : "busy";
      loader.setAttribute("aria-valuetext", frame.label);
    }
    if (!last || last.target !== frame.target || last.stage !== frame.stage || last.outcome !== frame.outcome) {
      box.dataset.stage = String(frame.stage);
      box.dataset.target = frame.target.toFixed(2);
      box.dataset.outcome = frame.outcome;
      loader.setAttribute("aria-valuenow", String(Math.round(frame.target * 100)));
    }
    if (logo) box.dataset.logo = reduced || frame.logoT >= LEAD + LOGO_S ? "done" : "printing";
    last = frame;
  };
  const paint = (frame) => {
    if (!ctx) return;
    ctx.setTransform(canvas.width / SIZE, 0, 0, canvas.height / SIZE, 0, 0);
    drawFrame(ctx, PALETTES[theme()], logo, frame, reduced);
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    clearInterval(giveUp);
    window.removeEventListener("resize", onResize);
    box.dataset.animating = "false";
    box.dataset.done = "true";
    app?.removeAttribute("aria-busy");
    release();
    loaderGone.then(() => style.remove());
  };
  const step = () => {
    const frame = model.frame(now());
    publish(frame);
    paint(frame);
    if (frame.done) finish();
    else if (!reduced) raf = requestAnimationFrame(step);
  };
  const onResize = () => {
    fit();
    if (last) paint(last);
  };
  fit();
  window.addEventListener("resize", onResize);
  follow((facts) => {
    if (finished) return;
    model.update(facts, now());
    if (reduced) step();
  });
  if (reduced) giveUp = window.setInterval(step, 1e3);
  step();
  const typeface = document.fonts?.load ? Promise.race([document.fonts.load(FONT), new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS))]) : Promise.resolve();
  typeface.catch(() => {
  }).then(() => {
    if (finished) return;
    logo = rasterWordmark();
    model.startLogo(now());
    if (reduced) step();
  });
}

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbInZpZXcudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHsgbG9hZGVyR29uZSwgTE9BREVSX0lEIH0gZnJvbSAnLi4vbG9hZGVyJ1xuaW1wb3J0IHsgcmVkdWNlZE1vdGlvbiB9IGZyb20gJ0AvdXRpbC9tb3Rpb24nXG5pbXBvcnQgeyBkcmF3RnJhbWUsIFBBTEVUVEVTLCBTSVpFIH0gZnJvbSAnLi9kcmF3J1xuaW1wb3J0IHsgcmFzdGVyV29yZG1hcmssIHR5cGUgTG9nb0RhdGEgfSBmcm9tICcuL2xvZ28nXG5pbXBvcnQgeyBGaXJzdFBhaW50LCBMRUFELCBMT0dPX1MsIHR5cGUgRnJhbWUsIHR5cGUgU3RhcnR1cEZhY3RzIH0gZnJvbSAnLi9wcm9ncmVzcydcblxuLyoqXG4gKiBGaXJzdCBwYWludCwgb24gc2NyZWVuIChLQU4tNTkyOSk6IHRoZSByaW0gYW5kIHRoZSBwcmludGVkIHdvcmRtYXJrIGluXG4gKiAjbXVvbi1sb2FkZXIsIGluIHBsYWNlIG9mIGl0cyBiYXIgYW5kIHdvcmRtYXJrLiBJdCBkcmF3cyBvbiBvbmUgY2FudmFzLCB3aXRoXG4gKiBubyBsaWJyYXJ5OyBldmVyeSBhbmltYXRpb24gZnJhbWUgc3RvcHMgd2hlbiBpdCBpcyBkb25lLCBhbmQgdW5kZXIgcmVkdWNlZFxuICogbW90aW9uIG5vdGhpbmcgYW5pbWF0ZXMgYXQgYWxsIChhIHN0aWxsIHJpbSwgdGhlIGZpbmlzaGVkIHdvcmRtYXJrKS5cbiAqL1xuXG5jb25zdCBDU1MgPSBgXG4jJHtMT0FERVJfSUR9Lm11b24tbG9hZGVyLS1maXJzdC1wYWludCAubXVvbi1sb2FkZXJfX2JhcixcbiMke0xPQURFUl9JRH0ubXVvbi1sb2FkZXItLWZpcnN0LXBhaW50IC5tdW9uLWxvYWRlcl9fd29yZCxcbiMke0xPQURFUl9JRH0ubXVvbi1sb2FkZXItLWZpcnN0LXBhaW50IC5tdW9uLWxvYWRlcl9fY2FjaGVkIHsgZGlzcGxheTogbm9uZSAhaW1wb3J0YW50OyB9XG4ubXVvbi1maXJzdC1wYWludCB7IHBvc2l0aW9uOiByZWxhdGl2ZTsgd2lkdGg6IHZhcigtLW11b24tZmlyc3QtcGFpbnQtc2l6ZSwgMzIwcHgpOyBoZWlnaHQ6IHZhcigtLW11b24tZmlyc3QtcGFpbnQtc2l6ZSwgMzIwcHgpOyB9XG4ubXVvbi1maXJzdC1wYWludCBjYW52YXMgeyBkaXNwbGF5OiBibG9jazsgd2lkdGg6IDEwMCU7IGhlaWdodDogMTAwJTsgfVxuLm11b24tZmlyc3QtcGFpbnRfX2xhYmVsIHtcbiAgcG9zaXRpb246IGFic29sdXRlOyBsZWZ0OiAwOyByaWdodDogMDsgdG9wOiA2MC44JTsgbWFyZ2luOiAwOyB0cmFuc2Zvcm06IHRyYW5zbGF0ZVkoLTUwJSk7XG4gIHRleHQtYWxpZ246IGNlbnRlcjsgd2hpdGUtc3BhY2U6IG5vd3JhcDsgdGV4dC10cmFuc2Zvcm06IHVwcGVyY2FzZTsgbGV0dGVyLXNwYWNpbmc6IDAuMTRlbTtcbiAgZm9udDogNTAwIDEycHgvMSAnSUJNIFBsZXggTW9ubycsIHVpLW1vbm9zcGFjZSwgU0ZNb25vLVJlZ3VsYXIsIE1lbmxvLCBtb25vc3BhY2U7XG4gIGNvbG9yOiB2YXIoLS1tdW9uLWxvYWRlci1tdXRlZCk7XG59XG4ubXVvbi1maXJzdC1wYWludF9fbGFiZWxbZGF0YS1zdGF0ZT1yZWFkeV0geyBjb2xvcjogaW5oZXJpdDsgfVxuYFxuXG5jb25zdCBGT05UID0gJzE3cHggXCJLcm9uYSBPbmVcIidcbi8qKiBIb3cgbG9uZyB0aGUgd29yZG1hcmsgd2FpdHMgZm9yIGl0cyB0eXBlZmFjZSBiZWZvcmUgaXQgcHJpbnRzIGluIHRoZSBmYWxsYmFjay4gKi9cbmNvbnN0IEZPTlRfV0FJVF9NUyA9IDMwMFxuXG5jb25zdCBub3cgPSAoKSA9PiBwZXJmb3JtYW5jZS5ub3coKSAvIDEwMDBcblxuZnVuY3Rpb24gdGhlbWUgKCk6ICdkYXJrJyB8ICdsaWdodCcge1xuICByZXR1cm4gZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50LmRhdGFzZXQubXVvblRoZW1lID09PSAnbGlnaHQnID8gJ2xpZ2h0JyA6ICdkYXJrJ1xufVxuXG5mdW5jdGlvbiByZWFkTWFyayAobG9hZGVyOiBIVE1MRWxlbWVudCk6IG51bWJlciB7XG4gIGNvbnN0IHYgPSBwYXJzZUZsb2F0KGxvYWRlci5zdHlsZS5nZXRQcm9wZXJ0eVZhbHVlKCctLW11b24tbG9hZGVyLXByb2dyZXNzJykpXG4gIHJldHVybiBOdW1iZXIuaXNGaW5pdGUodikgPyB2IDogMFxufVxuXG4vKiogV2hhdCB0aGUgdmlldyBuZWVkcyBmcm9tIHN0YXRlLnRzLCBwYXNzZWQgaW4gc28gdGhlIHR3byBuZXZlciBpbXBvcnQgZWFjaCBvdGhlci4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgSG9va3Mge1xuICBmb2xsb3c6IChjYjogKGZhY3RzOiBTdGFydHVwRmFjdHMpID0+IHZvaWQpID0+IHZvaWQ7XG4gIHJlbGVhc2U6ICgpID0+IHZvaWQ7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBtb3VudEZpcnN0UGFpbnQgKHsgZm9sbG93LCByZWxlYXNlIH06IEhvb2tzKTogdm9pZCB7XG4gIGNvbnN0IGxvYWRlciA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKExPQURFUl9JRClcbiAgaWYgKCFsb2FkZXIpIHtcbiAgICByZWxlYXNlKClcbiAgICByZXR1cm5cbiAgfVxuICBjb25zdCByZWR1Y2VkID0gcmVkdWNlZE1vdGlvbigpXG4gIGNvbnN0IHN0eWxlID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnc3R5bGUnKVxuICBzdHlsZS5kYXRhc2V0LmZpcnN0UGFpbnQgPSAnJ1xuICBzdHlsZS50ZXh0Q29udGVudCA9IENTU1xuICBkb2N1bWVudC5oZWFkLmFwcGVuZENoaWxkKHN0eWxlKVxuXG4gIGNvbnN0IGJveCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpXG4gIGJveC5jbGFzc05hbWUgPSAnbXVvbi1maXJzdC1wYWludCdcbiAgYm94LmRhdGFzZXQudGlkID0gJ2ZpcnN0LXBhaW50J1xuICBib3guZGF0YXNldC5hbmltYXRpbmcgPSBTdHJpbmcoIXJlZHVjZWQpXG4gIGNvbnN0IGNhbnZhcyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpXG4gIGNhbnZhcy5zZXRBdHRyaWJ1dGUoJ2FyaWEtaGlkZGVuJywgJ3RydWUnKVxuICBjb25zdCBsYWJlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ3AnKVxuICBsYWJlbC5jbGFzc05hbWUgPSAnbXVvbi1maXJzdC1wYWludF9fbGFiZWwnXG4gIGxhYmVsLmRhdGFzZXQudGlkID0gJ2ZpcnN0LXBhaW50LWxhYmVsJ1xuICBib3guYXBwZW5kKGNhbnZhcywgbGFiZWwpXG4gIGxvYWRlci5jbGFzc0xpc3QuYWRkKCdtdW9uLWxvYWRlci0tZmlyc3QtcGFpbnQnKVxuICBsb2FkZXIuYXBwZW5kQ2hpbGQoYm94KVxuICAvLyBUaGUgcGFnZSB1bmRlciB0aGUgc3BsYXNoIGlzIG5vdCByZWFkeSB0byBiZSByZWFkIHVudGlsIGl0IGdvZXMuXG4gIGNvbnN0IGFwcCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhcHAnKVxuICBhcHA/LnNldEF0dHJpYnV0ZSgnYXJpYS1idXN5JywgJ3RydWUnKVxuICBsb2FkZXIuc2V0QXR0cmlidXRlKCdhcmlhLXZhbHVlbWluJywgJzAnKVxuICBsb2FkZXIuc2V0QXR0cmlidXRlKCdhcmlhLXZhbHVlbWF4JywgJzEwMCcpXG5cbiAgY29uc3QgY3R4ID0gY2FudmFzLmdldENvbnRleHQoJzJkJylcbiAgY29uc3QgbW9kZWwgPSBuZXcgRmlyc3RQYWludChub3coKSwgeyByZWR1Y2VkLCBsb2FkZXJNYXJrOiByZWFkTWFyayhsb2FkZXIpIH0pXG4gIGxldCBsb2dvOiBMb2dvRGF0YSB8IG51bGwgPSBudWxsXG4gIGxldCByYWYgPSAwXG4gIGxldCBnaXZlVXAgPSAwXG4gIGxldCBmaW5pc2hlZCA9IGZhbHNlXG4gIGxldCBsYXN0OiBGcmFtZSB8IG51bGwgPSBudWxsXG5cbiAgY29uc3Qgc2l6ZSA9ICgpID0+IE1hdGgucm91bmQoTWF0aC5taW4oNDYwLCBNYXRoLm1heCgyNDAsIE1hdGgubWluKHdpbmRvdy5pbm5lcldpZHRoLCB3aW5kb3cuaW5uZXJIZWlnaHQpIC0gMzIpKSlcbiAgY29uc3QgZml0ID0gKCkgPT4ge1xuICAgIGNvbnN0IGNzcyA9IHNpemUoKVxuICAgIGNvbnN0IGRwciA9IE1hdGgubWluKDIsIHdpbmRvdy5kZXZpY2VQaXhlbFJhdGlvIHx8IDEpXG4gICAgYm94LnN0eWxlLnNldFByb3BlcnR5KCctLW11b24tZmlyc3QtcGFpbnQtc2l6ZScsIGAke2Nzc31weGApXG4gICAgY2FudmFzLndpZHRoID0gTWF0aC5yb3VuZChjc3MgKiBkcHIpXG4gICAgY2FudmFzLmhlaWdodCA9IE1hdGgucm91bmQoY3NzICogZHByKVxuICB9XG5cbiAgY29uc3QgcHVibGlzaCA9IChmcmFtZTogRnJhbWUpID0+IHtcbiAgICBpZiAoIWxhc3QgfHwgbGFzdC5sYWJlbCAhPT0gZnJhbWUubGFiZWwpIHtcbiAgICAgIGxhYmVsLnRleHRDb250ZW50ID0gZnJhbWUubGFiZWxcbiAgICAgIGxhYmVsLmRhdGFzZXQuc3RhdGUgPSBmcmFtZS5sYWJlbCA9PT0gJ1JlYWR5JyA/ICdyZWFkeScgOiAnYnVzeSdcbiAgICAgIGxvYWRlci5zZXRBdHRyaWJ1dGUoJ2FyaWEtdmFsdWV0ZXh0JywgZnJhbWUubGFiZWwpXG4gICAgfVxuICAgIGlmICghbGFzdCB8fCBsYXN0LnRhcmdldCAhPT0gZnJhbWUudGFyZ2V0IHx8IGxhc3Quc3RhZ2UgIT09IGZyYW1lLnN0YWdlIHx8IGxhc3Qub3V0Y29tZSAhPT0gZnJhbWUub3V0Y29tZSkge1xuICAgICAgYm94LmRhdGFzZXQuc3RhZ2UgPSBTdHJpbmcoZnJhbWUuc3RhZ2UpXG4gICAgICBib3guZGF0YXNldC50YXJnZXQgPSBmcmFtZS50YXJnZXQudG9GaXhlZCgyKVxuICAgICAgYm94LmRhdGFzZXQub3V0Y29tZSA9IGZyYW1lLm91dGNvbWVcbiAgICAgIGxvYWRlci5zZXRBdHRyaWJ1dGUoJ2FyaWEtdmFsdWVub3cnLCBTdHJpbmcoTWF0aC5yb3VuZChmcmFtZS50YXJnZXQgKiAxMDApKSlcbiAgICB9XG4gICAgaWYgKGxvZ28pIGJveC5kYXRhc2V0LmxvZ28gPSByZWR1Y2VkIHx8IGZyYW1lLmxvZ29UID49IExFQUQgKyBMT0dPX1MgPyAnZG9uZScgOiAncHJpbnRpbmcnXG4gICAgbGFzdCA9IGZyYW1lXG4gIH1cblxuICBjb25zdCBwYWludCA9IChmcmFtZTogRnJhbWUpID0+IHtcbiAgICBpZiAoIWN0eCkgcmV0dXJuXG4gICAgY3R4LnNldFRyYW5zZm9ybShjYW52YXMud2lkdGggLyBTSVpFLCAwLCAwLCBjYW52YXMuaGVpZ2h0IC8gU0laRSwgMCwgMClcbiAgICBkcmF3RnJhbWUoY3R4LCBQQUxFVFRFU1t0aGVtZSgpXSwgbG9nbywgZnJhbWUsIHJlZHVjZWQpXG4gIH1cblxuICBjb25zdCBmaW5pc2ggPSAoKSA9PiB7XG4gICAgaWYgKGZpbmlzaGVkKSByZXR1cm5cbiAgICBmaW5pc2hlZCA9IHRydWVcbiAgICBjYW5jZWxBbmltYXRpb25GcmFtZShyYWYpXG4gICAgY2xlYXJJbnRlcnZhbChnaXZlVXApXG4gICAgd2luZG93LnJlbW92ZUV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScsIG9uUmVzaXplKVxuICAgIGJveC5kYXRhc2V0LmFuaW1hdGluZyA9ICdmYWxzZSdcbiAgICBib3guZGF0YXNldC5kb25lID0gJ3RydWUnXG4gICAgYXBwPy5yZW1vdmVBdHRyaWJ1dGUoJ2FyaWEtYnVzeScpXG4gICAgLy8gVGhlIGxvYWRlciBsZWF2ZXM7IGl0cyBmYWRlIGlzIEFwcCdzIChyZW1vdmVMb2FkZXIpLCB3aGljaCBub3cgaXNuJ3QgaGVsZC5cbiAgICByZWxlYXNlKClcbiAgICBsb2FkZXJHb25lLnRoZW4oKCkgPT4gc3R5bGUucmVtb3ZlKCkpXG4gIH1cblxuICBjb25zdCBzdGVwID0gKCkgPT4ge1xuICAgIGNvbnN0IGZyYW1lID0gbW9kZWwuZnJhbWUobm93KCkpXG4gICAgcHVibGlzaChmcmFtZSlcbiAgICBwYWludChmcmFtZSlcbiAgICBpZiAoZnJhbWUuZG9uZSkgZmluaXNoKClcbiAgICBlbHNlIGlmICghcmVkdWNlZCkgcmFmID0gcmVxdWVzdEFuaW1hdGlvbkZyYW1lKHN0ZXApXG4gIH1cbiAgY29uc3Qgb25SZXNpemUgPSAoKSA9PiB7XG4gICAgZml0KClcbiAgICBpZiAobGFzdCkgcGFpbnQobGFzdClcbiAgfVxuXG4gIGZpdCgpXG4gIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCBvblJlc2l6ZSlcbiAgZm9sbG93KGZhY3RzID0+IHtcbiAgICBpZiAoZmluaXNoZWQpIHJldHVyblxuICAgIG1vZGVsLnVwZGF0ZShmYWN0cywgbm93KCkpXG4gICAgLy8gV2l0aG91dCBhbmltYXRpb24gbm90aGluZyBydW5zIGEgbG9vcDogYSBjaGFuZ2Ugb2Ygc3RhdGUgaXMgdGhlIG9ubHkgbW9tZW50IHRvIGxvb2sgYWdhaW4uXG4gICAgaWYgKHJlZHVjZWQpIHN0ZXAoKVxuICB9KVxuICAvLyBVbmRlciByZWR1Y2VkIG1vdGlvbiBubyBsb29wIHJ1bnMsIHNvIGEgcHJpbnRlciB0aGF0IG5ldmVyIGFuc3dlcnMgaXMgbG9va2VkIGF0IG9uY2UgYSBzZWNvbmQuXG4gIGlmIChyZWR1Y2VkKSBnaXZlVXAgPSB3aW5kb3cuc2V0SW50ZXJ2YWwoc3RlcCwgMTAwMClcbiAgc3RlcCgpXG5cbiAgLy8gVGhlIHdvcmRtYXJrIHByaW50cyBpbiBLcm9uYSBPbmUgb25jZSB0aGUgZmFjZSBpcyB0aGVyZTsgaXRzIGNsb2NrIHN0YXJ0cyB3aGVuIGl0IGNhbiBiZSBkcmF3bi5cbiAgY29uc3QgdHlwZWZhY2UgPSBkb2N1bWVudC5mb250cz8ubG9hZCA/IFByb21pc2UucmFjZShbZG9jdW1lbnQuZm9udHMubG9hZChGT05UKSwgbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIEZPTlRfV0FJVF9NUykpXSkgOiBQcm9taXNlLnJlc29sdmUoKVxuICB0eXBlZmFjZS5jYXRjaCgoKSA9PiB7fSkudGhlbigoKSA9PiB7XG4gICAgaWYgKGZpbmlzaGVkKSByZXR1cm5cbiAgICBsb2dvID0gcmFzdGVyV29yZG1hcmsoKVxuICAgIG1vZGVsLnN0YXJ0TG9nbyhub3coKSlcbiAgICBpZiAocmVkdWNlZCkgc3RlcCgpXG4gIH0pXG59XG4iXSwibWFwcGluZ3MiOiJBQUFBLFNBQVMsWUFBWSxpQkFBaUI7QUFDdEMsU0FBUyxxQkFBcUI7QUFDOUIsU0FBUyxXQUFXLFVBQVUsWUFBWTtBQUMxQyxTQUFTLHNCQUFxQztBQUM5QyxTQUFTLFlBQVksTUFBTSxjQUE2QztBQVN4RSxNQUFNLE1BQU07QUFBQSxHQUNULFNBQVM7QUFBQSxHQUNULFNBQVM7QUFBQSxHQUNULFNBQVM7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQVlaLE1BQU0sT0FBTztBQUViLE1BQU0sZUFBZTtBQUVyQixNQUFNLE1BQU0sTUFBTSxZQUFZLElBQUksSUFBSTtBQUV0QyxTQUFTLFFBQTJCO0FBQ2xDLFNBQU8sU0FBUyxnQkFBZ0IsUUFBUSxjQUFjLFVBQVUsVUFBVTtBQUM1RTtBQUVBLFNBQVMsU0FBVSxRQUE2QjtBQUM5QyxRQUFNLElBQUksV0FBVyxPQUFPLE1BQU0saUJBQWlCLHdCQUF3QixDQUFDO0FBQzVFLFNBQU8sT0FBTyxTQUFTLENBQUMsSUFBSSxJQUFJO0FBQ2xDO0FBUU8sZ0JBQVMsZ0JBQWlCLEVBQUUsUUFBUSxRQUFRLEdBQWdCO0FBQ2pFLFFBQU0sU0FBUyxTQUFTLGVBQWUsU0FBUztBQUNoRCxNQUFJLENBQUMsUUFBUTtBQUNYLFlBQVE7QUFDUjtBQUFBLEVBQ0Y7QUFDQSxRQUFNLFVBQVUsY0FBYztBQUM5QixRQUFNLFFBQVEsU0FBUyxjQUFjLE9BQU87QUFDNUMsUUFBTSxRQUFRLGFBQWE7QUFDM0IsUUFBTSxjQUFjO0FBQ3BCLFdBQVMsS0FBSyxZQUFZLEtBQUs7QUFFL0IsUUFBTSxNQUFNLFNBQVMsY0FBYyxLQUFLO0FBQ3hDLE1BQUksWUFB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