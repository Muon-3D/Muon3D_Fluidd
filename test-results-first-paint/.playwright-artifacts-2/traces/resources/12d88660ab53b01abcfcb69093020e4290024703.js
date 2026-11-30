import Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import { cloudApi } from "/src/services/muon-cloud/api.ts";
export const NOTICES_REFRESH_MS = 5 * 60 * 1e3;
export const noticeState = Vue.observable({ items: [], unread: 0, error: "" });
let timer = null;
let users = 0;
let inFlight = null;
export function resetNotices() {
  stopTimer();
  users = 0;
  inFlight = null;
  noticeState.items = [];
  noticeState.unread = 0;
  noticeState.error = "";
}
export function loadNotices() {
  if (inFlight) return inFlight;
  inFlight = cloudApi.notices().then((r) => {
    noticeState.items = r.notices;
    noticeState.unread = r.unread;
    noticeState.error = "";
  }).catch(() => {
    noticeState.error = "Notices could not be loaded.";
  }).finally(() => {
    inFlight = null;
  });
  return inFlight;
}
export async function markNoticeRead(id) {
  const n = noticeState.items.find((x) => x.id === id);
  if (!n || n.read_at !== null) return;
  try {
    const r = await cloudApi.readNotice(id);
    n.read_at = r.notice.read_at ?? Math.floor(Date.now() / 1e3);
    noticeState.unread = noticeState.items.filter((x) => x.read_at === null).length;
  } catch {
  }
}
function onFocus() {
  loadNotices();
}
function stopTimer() {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  window.removeEventListener("focus", onFocus);
}
export function watchNotices() {
  users++;
  if (users === 1) {
    window.addEventListener("focus", onFocus);
    timer = window.setInterval(() => {
      loadNotices();
    }, NOTICES_REFRESH_MS);
  }
  loadNotices();
  return () => {
    users = Math.max(0, users - 1);
    if (users === 0) stopTimer();
  };
}

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm5vdGljZXMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiLyoqXG4gKiBUaGUgc2lnbmVkLWluIGFjY291bnQncyBub3RpY2VzIChJLTE0NywgbXVvbi1saW5rLWNsb3VkICMxMTYpLiBGZXRjaGVkIG9uXG4gKiBzaWduLWluLCB3aGVuIHRoZSB3aW5kb3cgcmVnYWlucyBmb2N1cywgYW5kIGV2ZXJ5IGZpdmUgbWludXRlczsgbmV2ZXIgaW4gYVxuICogdGlnaHQgbG9vcC4gVGhlIGNvbnNvbGUgaXMgdGhlIGF1dGhvcml0eTogYSBub3RpY2UgY291bnRzIGFzIHJlYWQgb25seSBvbmNlXG4gKiB0aGUgY29uc29sZSBzYXlzIHNvLlxuICovXG5pbXBvcnQgVnVlIGZyb20gJ3Z1ZSdcbmltcG9ydCB7IGNsb3VkQXBpLCB0eXBlIE5vdGljZSB9IGZyb20gJy4vYXBpJ1xuXG5leHBvcnQgY29uc3QgTk9USUNFU19SRUZSRVNIX01TID0gNSAqIDYwICogMTAwMFxuXG5leHBvcnQgY29uc3Qgbm90aWNlU3RhdGUgPSBWdWUub2JzZXJ2YWJsZTx7IGl0ZW1zOiBOb3RpY2VbXSwgdW5yZWFkOiBudW1iZXIsIGVycm9yOiBzdHJpbmcgfT4oeyBpdGVtczogW10sIHVucmVhZDogMCwgZXJyb3I6ICcnIH0pXG5cbmxldCB0aW1lcjogbnVtYmVyIHwgbnVsbCA9IG51bGxcbmxldCB1c2VycyA9IDBcbmxldCBpbkZsaWdodDogUHJvbWlzZTx2b2lkPiB8IG51bGwgPSBudWxsXG5cbmV4cG9ydCBmdW5jdGlvbiByZXNldE5vdGljZXMgKCkge1xuICBzdG9wVGltZXIoKVxuICB1c2VycyA9IDBcbiAgaW5GbGlnaHQgPSBudWxsXG4gIG5vdGljZVN0YXRlLml0ZW1zID0gW11cbiAgbm90aWNlU3RhdGUudW5yZWFkID0gMFxuICBub3RpY2VTdGF0ZS5lcnJvciA9ICcnXG59XG5cbmV4cG9ydCBmdW5jdGlvbiBsb2FkTm90aWNlcyAoKTogUHJvbWlzZTx2b2lkPiB7XG4gIGlmIChpbkZsaWdodCkgcmV0dXJuIGluRmxpZ2h0XG4gIGluRmxpZ2h0ID0gY2xvdWRBcGkubm90aWNlcygpLnRoZW4ociA9PiB7XG4gICAgbm90aWNlU3RhdGUuaXRlbXMgPSByLm5vdGljZXNcbiAgICBub3RpY2VTdGF0ZS51bnJlYWQgPSByLnVucmVhZFxuICAgIG5vdGljZVN0YXRlLmVycm9yID0gJydcbiAgfSkuY2F0Y2goKCkgPT4ge1xuICAgIC8vIEtlZXAgd2hhdCB3ZSBoYXZlOyB0aGUgbmV4dCBmb2N1cyBvciB0aWNrIHRyaWVzIGFnYWluLlxuICAgIG5vdGljZVN0YXRlLmVycm9yID0gJ05vdGljZXMgY291bGQgbm90IGJlIGxvYWRlZC4nXG4gIH0pLmZpbmFsbHkoKCkgPT4geyBpbkZsaWdodCA9IG51bGwgfSlcbiAgcmV0dXJuIGluRmxpZ2h0XG59XG5cbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBtYXJrTm90aWNlUmVhZCAoaWQ6IHN0cmluZyk6IFByb21pc2U8dm9pZD4ge1xuICBjb25zdCBuID0gbm90aWNlU3RhdGUuaXRlbXMuZmluZCh4ID0+IHguaWQgPT09IGlkKVxuICBpZiAoIW4gfHwgbi5yZWFkX2F0ICE9PSBudWxsKSByZXR1cm5cbiAgdHJ5IHtcbiAgICBjb25zdCByID0gYXdhaXQgY2xvdWRBcGkucmVhZE5vdGljZShpZClcbiAgICBuLnJlYWRfYXQgPSByLm5vdGljZS5yZWFkX2F0ID8/IE1hdGguZmxvb3IoRGF0ZS5ub3coKSAvIDEwMDApXG4gICAgbm90aWNlU3RhdGUudW5yZWFkID0gbm90aWNlU3RhdGUuaXRlbXMuZmlsdGVyKHggPT4geC5yZWFkX2F0ID09PSBudWxsKS5sZW5ndGhcbiAgfSBjYXRjaCB7XG4gICAgLy8gU3RheXMgdW5yZWFkOyB0aGUgY29uc29sZSBkaWQgbm90IGNvbmZpcm0uXG4gIH1cbn1cblxuZnVuY3Rpb24gb25Gb2N1cyAoKSB7XG4gIGxvYWROb3RpY2VzKClcbn1cblxuZnVuY3Rpb24gc3RvcFRpbWVyICgpIHtcbiAgaWYgKHRpbWVyICE9PSBudWxsKSB3aW5kb3cuY2xlYXJJbnRlcnZhbCh0aW1lcilcbiAgdGltZXIgPSBudWxsXG4gIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdmb2N1cycsIG9uRm9jdXMpXG59XG5cbi8qKiBTdGFydHMgZmV0Y2hpbmcgZm9yIG9uZSBtb3VudGVkIGJlbGwuIFJldHVybnMgdGhlIHN0b3AgZnVuY3Rpb24uICovXG5leHBvcnQgZnVuY3Rpb24gd2F0Y2hOb3RpY2VzICgpOiAoKSA9PiB2b2lkIHtcbiAgdXNlcnMrK1xuICBpZiAodXNlcnMgPT09IDEpIHtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignZm9jdXMnLCBvbkZvY3VzKVxuICAgIHRpbWVyID0gd2luZG93LnNldEludGVydmFsKCgpID0+IHsgbG9hZE5vdGljZXMoKSB9LCBOT1RJQ0VTX1JFRlJFU0hfTVMpXG4gIH1cbiAgbG9hZE5vdGljZXMoKVxuICByZXR1cm4gKCkgPT4ge1xuICAgIHVzZXJzID0gTWF0aC5tYXgoMCwgdXNlcnMgLSAxKVxuICAgIGlmICh1c2VycyA9PT0gMCkgc3RvcFRpbWVyKClcbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiQUFNQSxPQUFPLFNBQVM7QUFDaEIsU0FBUyxnQkFBNkI7QUFFL0IsYUFBTSxxQkFBcUIsSUFBSSxLQUFLO0FBRXBDLGFBQU0sY0FBYyxJQUFJLFdBQStELEVBQUUsT0FBTyxDQUFDLEdBQUcsUUFBUSxHQUFHLE9BQU8sR0FBRyxDQUFDO0FBRWpJLElBQUksUUFBdUI7QUFDM0IsSUFBSSxRQUFRO0FBQ1osSUFBSSxXQUFpQztBQUU5QixnQkFBUyxlQUFnQjtBQUM5QixZQUFVO0FBQ1YsVUFBUTtBQUNSLGFBQVc7QUFDWCxjQUFZLFFBQVEsQ0FBQztBQUNyQixjQUFZLFNBQVM7QUFDckIsY0FBWSxRQUFRO0FBQ3RCO0FBRU8sZ0JBQVMsY0FBOEI7QUFDNUMsTUFBSSxTQUFVLFFBQU87QUFDckIsYUFBVyxTQUFTLFFBQVEsRUFBRSxLQUFLLE9BQUs7QUFDdEMsZ0JBQVksUUFBUSxFQUFFO0FBQ3RCLGdCQUFZLFNBQVMsRUFBRTtBQUN2QixnQkFBWSxRQUFRO0FBQUEsRUFDdEIsQ0FBQyxFQUFFLE1BQU0sTUFBTTtBQUViLGdCQUFZLFFBQVE7QUFBQSxFQUN0QixDQUFDLEVBQUUsUUFBUSxNQUFNO0FBQUUsZUFBVztBQUFBLEVBQUssQ0FBQztBQUNwQyxTQUFPO0FBQ1Q7QUFFQSxzQkFBc0IsZUFBZ0IsSUFBMkI7QUFDL0QsUUFBTSxJQUFJLFlBQVksTUFBTSxLQUFLLE9BQUssRUFBRSxPQUFPLEVBQUU7QUFDakQsTUFBSSxDQUFDLEtBQUssRUFBRSxZQUFZLEtBQU07QUFDOUIsTUFBSTtBQUNGLFVBQU0sSUFBSSxNQUFNLFNBQVMsV0FBVyxFQUFFO0FBQ3RDLE1BQUUsVUFBVSxFQUFFLE9BQU8sV0FBVyxLQUFLLE1BQU0sS0FBSyxJQUFJLElBQUksR0FBSTtBQUM1RCxnQkFBWSxTQUFTLFlBQVksTUFBTSxPQUFPLE9BQUssRUFBRSxZQUFZLElBQUksRUFBRTtBQUFBLEVBQ3pFLFFBQVE7QUFBQSxFQUVSO0FBQ0Y7QUFFQSxTQUFTLFVBQVc7QUFDbEIsY0FBWTtBQUNkO0FBRUEsU0FBUyxZQUFhO0FBQ3BCLE1BQUksVUFBVSxLQUFNLFFBQU8sY0FBYyxLQUFLO0FBQzlDLFVBQVE7QUFDUixTQUFPLG9CQUFvQixTQUFTLE9BQU87QUFDN0M7QUFHTyxnQkFBUyxlQUE0QjtBQUMxQztBQUNBLE1BQUksVUFBVSxHQUFHO0FBQ2YsV0FBTyxpQkFBaUIsU0FBUyxPQUFPO0FBQ3hDLFlBQVEsT0FBTyxZQUFZLE1BQU07QUFBRSxrQkFBWTtBQUFBLElBQUUsR0FBRyxrQkFBa0I7QUFBQSxFQUN4RTtBQUNBLGNBQVk7QUFDWixTQUFPLE1BQU07QUFDWCxZQUFRLEtBQUssSUFBSSxHQUFHLFFBQVEsQ0FBQztBQUM3QixRQUFJLFVBQVUsRUFBRyxXQUFVO0FBQUEsRUFDN0I7QUFDRjsiLCJuYW1lcyI6W119