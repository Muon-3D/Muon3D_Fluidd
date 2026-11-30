import { requestRefused } from "/src/services/managed-transport/refusal.ts";
const MAX_DIAL_DELAY_MS = 3e4;
const REAUTHORIZE_AFTER_FAILURES = 2;
export const REGRANT_WAIT_MS = 8e3;
export class ManagedIrohPrinterTransport {
  options;
  session;
  endpoint = null;
  relayPromise = null;
  dialled = /* @__PURE__ */ new WeakMap();
  selectionGeneration = 0;
  failedDials = 0;
  /** A relay has been up: the printer's grant for this key may since have lapsed or been forgotten. */
  hadRelay = false;
  nextDialAt = 0;
  sockets = /* @__PURE__ */ new Set();
  currentStatus = {
    contractVersion: "managed-iroh/v1",
    connection: "idle",
    usage: "IdleStatus"
  };
  constructor(options) {
    this.options = options;
    this.session = options.authorizedSession;
  }
  get status() {
    return { ...this.currentStatus };
  }
  fetch(path, init, progress) {
    return this.fetchWithUsage(path, init, "Http", progress);
  }
  async fetchWithUsage(path, init, usage, progress) {
    this.assertOpen();
    this.updateStatus("connecting", usage);
    const relay = this.relay();
    try {
      const response = await (await relay).fetch(path, init, progress);
      this.assertOpen();
      this.updateStatus("connected", "IdleStatus");
      return response;
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      if (requestRefused(error)) {
        this.updateStatus("connected", "IdleStatus");
        throw error;
      }
      if (isStreamLevelError(error)) throw error;
      this.dropRelay(relay);
      this.markUnavailableUnlessClosed();
      throw error;
    }
  }
  async openWebSocket(path) {
    this.assertOpen();
    this.updateStatus("connecting", "WebSocket");
    const relay = this.relay();
    try {
      const socket = await (await relay).openWebSocket(path);
      if (this.currentStatus.connection === "closed") {
        socket.close();
        throw new Error("Managed Iroh printer selection closed before socket was ready");
      }
      this.sockets.add(socket);
      this.updateStatus("connected", "WebSocket");
      socket.addEventListener("close", () => {
        this.sockets.delete(socket);
        if (this.currentStatus.connection !== "closed") {
          this.updateStatus("connected", "IdleStatus");
        }
      });
      return socket;
    } catch (error) {
      if (requestRefused(error)) {
        this.updateStatus("connected", "IdleStatus");
        throw error;
      }
      this.dropRelay(relay);
      this.markUnavailableUnlessClosed();
      throw error;
    }
  }
  close() {
    this.selectionGeneration += 1;
    const endpoint = this.endpoint;
    this.endpoint = null;
    for (const socket of this.sockets) socket.close();
    this.sockets.clear();
    this.relayPromise?.then((relay) => relay.close()).catch(() => {
    });
    endpoint?.close();
    this.relayPromise = null;
    this.updateStatus("closed", "IdleStatus");
  }
  relay() {
    if (this.relayPromise && this.dialled.get(this.relayPromise)?.closed) this.relayPromise = null;
    if (!this.relayPromise) {
      const dial = this.dial(this.selectionGeneration);
      this.relayPromise = dial;
      dial.then((relay) => {
        this.dialled.set(dial, relay);
      }, () => {
      });
      dial.catch(() => {
        if (this.relayPromise === dial) this.relayPromise = null;
      });
    }
    return this.relayPromise;
  }
  assertOpen() {
    if (this.currentStatus.connection === "closed") throw new Error("Managed Iroh printer selection is closed");
  }
  async dial(generation) {
    const closed = () => new Error("Managed Iroh printer selection closed before endpoint was ready");
    const wait = this.nextDialAt - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    if (generation !== this.selectionGeneration) throw closed();
    try {
      if (this.failedDials >= REAUTHORIZE_AFTER_FAILURES && this.options.reauthorize) {
        this.session = await this.options.reauthorize();
        if (generation !== this.selectionGeneration) throw closed();
      } else if (this.hadRelay && (this.options.regrant ?? this.options.reauthorize)) {
        const fresh = await this.regrant();
        if (generation !== this.selectionGeneration) throw closed();
        if (fresh) this.session = fresh;
      }
      let endpoint = this.endpoint;
      if (!endpoint) {
        endpoint = await this.options.createEndpoint();
        if (generation !== this.selectionGeneration) {
          endpoint.close();
          throw closed();
        }
        this.endpoint = endpoint;
      }
      const relay = await endpoint.openRelay(this.session);
      if (generation !== this.selectionGeneration) {
        relay.close();
        throw closed();
      }
      this.failedDials = 0;
      this.nextDialAt = 0;
      this.hadRelay = true;
      return relay;
    } catch (error) {
      if (generation === this.selectionGeneration) {
        this.failedDials += 1;
        this.nextDialAt = Date.now() + Math.min(MAX_DIAL_DELAY_MS, 1e3 * 2 ** (this.failedDials - 1));
      }
      throw error;
    }
  }
  async regrant() {
    let timer;
    try {
      return await Promise.race([
        (this.options.regrant ?? this.options.reauthorize)(),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), REGRANT_WAIT_MS);
        })
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  /** A request failed on `relay`: close it, so the next request dials a new one. */
  dropRelay(relay) {
    if (this.relayPromise !== relay) return;
    this.relayPromise = null;
    relay.then((r) => r.close()).catch(() => {
    });
  }
  markUnavailableUnlessClosed() {
    if (this.currentStatus.connection !== "closed") {
      this.updateStatus("unavailable", "IdleStatus");
    }
  }
  updateStatus(connection, usage) {
    this.currentStatus = {
      contractVersion: "managed-iroh/v1",
      connection,
      usage
    };
    this.options.onStatusChange?.(this.status);
  }
}
export function isStreamLevelError(error) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /\b(sending stopped|stream reset) by peer\b/.test(message);
}

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm1hbmFnZWRJcm9oVHJhbnNwb3J0LnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCB7IHJlcXVlc3RSZWZ1c2VkIH0gZnJvbSAnLi9yZWZ1c2FsJ1xuaW1wb3J0IHR5cGUge1xuICBBdXRob3JpemVkTWFuYWdlZFJlbGF5U2Vzc2lvbixcbiAgTWFuYWdlZElyb2hFbmRwb2ludCxcbiAgTWFuYWdlZElyb2hSZWxheSxcbiAgTWFuYWdlZElyb2hUcmFuc3BvcnRPcHRpb25zLFxuICBNYW5hZ2VkVHJhbnNwb3J0Q29ubmVjdGlvbixcbiAgTWFuYWdlZFRyYW5zcG9ydFJlcXVlc3RVc2FnZSxcbiAgTWFuYWdlZFRyYW5zcG9ydFN0YXR1cyxcbiAgTWFuYWdlZFRyYW5zcG9ydFVzYWdlLFxuICBQcmludGVyU29ja2V0LFxuICBQcmludGVyVHJhbnNwb3J0LFxuICBVcGxvYWRQcm9ncmVzc1xufSBmcm9tICcuL3R5cGVzJ1xuXG4vKiogVGhlIGxvbmdlc3Qgd2FpdCBiZXR3ZWVuIHR3byBkaWFscyBvZiB0aGUgc2FtZSBwcmludGVyLiAqL1xuY29uc3QgTUFYX0RJQUxfREVMQVlfTVMgPSAzMF8wMDBcblxuLyoqXG4gKiBEaWFscyB0aGF0IGZhaWwgaW4gYSByb3cgYmVmb3JlIGEgbmV3IGhhbmRvZmYgaXMgYXNrZWQgZm9yLiBUaGUgZ3JhbnQgbGFzdHNcbiAqIGhvdXJzLCBzbyBhIGZhaWxlZCBkaWFsIGlzIHVzdWFsbHkgdGhlIHBhdGgsIG5vdCB0aGUgZ3JhbnQ7IGJ1dCBhIHByaW50ZXJcbiAqIHRoYXQgcmVzdGFydGVkIGhhcyBmb3Jnb3R0ZW4gaXQsIGFuZCBvbmx5IGEgbmV3IGhhbmRvZmYgZ2V0cyBiYWNrIGluLlxuICovXG5jb25zdCBSRUFVVEhPUklaRV9BRlRFUl9GQUlMVVJFUyA9IDJcblxuLyoqXG4gKiBIb3cgbG9uZyBhIHJlZGlhbCB3YWl0cyBmb3IgYSBmcmVzaCBncmFudCBiZWZvcmUgZGlhbGxpbmcgd2l0aCB0aGUgb25lIGl0XG4gKiBoYXMuIFRoZSBjb25zb2xlIGFuc3dlcnMgb25seSBvbmNlIHRoZSBwcmludGVyIGhvbGRzIHRoZSBncmFudCwgc28gYSBwcmludGVyXG4gKiB0aGF0IGlzIHNsb3cgdG8gYW5zd2VyIG11c3Qgbm90IGhvbGQgYSBwYXRoIHRoYXQgY291bGQgYmUgb3BlbiAoc2FtZSBXaS1GaSkuXG4gKi9cbmV4cG9ydCBjb25zdCBSRUdSQU5UX1dBSVRfTVMgPSA4XzAwMFxuXG4vKipcbiAqIENvbnRyYWN0LW9ubHkgYnJvd3NlciBhZGFwdGVyIGZvciBhbiBhdXRob3JpemVkIG1hbmFnZWQgcmVsYXkgc2Vzc2lvbi5cbiAqIEVuZHBvaW50IGNyZWF0aW9uIGlzIGRlbGF5ZWQgdW50aWwgc2VsZWN0ZWQtcHJpbnRlciB0cmFmZmljIGJlZ2lucy4gSXQgb3duc1xuICogbm8gZGlzY292ZXJ5LCBhY2NvdW50LCBncmFudCwgbG9vcGJhY2ssIGVuY3J5cHRpb24sIG9yIGRldmljZS1zaWRlIGxvZ2ljLlxuICpcbiAqIEEgcmVsYXkgdGhhdCBmYWlscyBhIHJlcXVlc3QgaXMgYXNzdW1lZCBnb25lOiBpdCBpcyBkcm9wcGVkLCBhbmQgdGhlIG5leHRcbiAqIHJlcXVlc3QgZGlhbHMgdGhlIHByaW50ZXIgYWdhaW4sIHdpdGggYmFja29mZi4gT25jZSBkcm9wcGVkLCBhIGNvbm5lY3Rpb25cbiAqIGlzIG5ldmVyIHJldXNlZCwgYmVjYXVzZSBhIGRlYWQgb25lIGZhaWxzIGV2ZXJ5IHJlcXVlc3QgYXQgb25jZSBhbmQgb25seSBhXG4gKiByZWxvYWQgdXNlZCB0byByZWNvdmVyLlxuICovXG5leHBvcnQgY2xhc3MgTWFuYWdlZElyb2hQcmludGVyVHJhbnNwb3J0IGltcGxlbWVudHMgUHJpbnRlclRyYW5zcG9ydCB7XG4gIHByaXZhdGUgcmVhZG9ubHkgb3B0aW9uczogTWFuYWdlZElyb2hUcmFuc3BvcnRPcHRpb25zXG4gIHByaXZhdGUgc2Vzc2lvbjogQXV0aG9yaXplZE1hbmFnZWRSZWxheVNlc3Npb25cbiAgcHJpdmF0ZSBlbmRwb2ludDogTWFuYWdlZElyb2hFbmRwb2ludCB8IG51bGwgPSBudWxsXG4gIHByaXZhdGUgcmVsYXlQcm9taXNlOiBQcm9taXNlPE1hbmFnZWRJcm9oUmVsYXk+IHwgbnVsbCA9IG51bGxcbiAgcHJpdmF0ZSByZWFkb25seSBkaWFsbGVkID0gbmV3IFdlYWtNYXA8UHJvbWlzZTxNYW5hZ2VkSXJvaFJlbGF5PiwgTWFuYWdlZElyb2hSZWxheT4oKVxuICBwcml2YXRlIHNlbGVjdGlvbkdlbmVyYXRpb24gPSAwXG4gIHByaXZhdGUgZmFpbGVkRGlhbHMgPSAwXG4gIC8qKiBBIHJlbGF5IGhhcyBiZWVuIHVwOiB0aGUgcHJpbnRlcidzIGdyYW50IGZvciB0aGlzIGtleSBtYXkgc2luY2UgaGF2ZSBsYXBzZWQgb3IgYmVlbiBmb3Jnb3R0ZW4uICovXG4gIHByaXZhdGUgaGFkUmVsYXkgPSBmYWxzZVxuICBwcml2YXRlIG5leHREaWFsQXQgPSAwXG4gIHByaXZhdGUgcmVhZG9ubHkgc29ja2V0cyA9IG5ldyBTZXQ8UHJpbnRlclNvY2tldD4oKVxuICBwcml2YXRlIGN1cnJlbnRTdGF0dXM6IE1hbmFnZWRUcmFuc3BvcnRTdGF0dXMgPSB7XG4gICAgY29udHJhY3RWZXJzaW9uOiAnbWFuYWdlZC1pcm9oL3YxJyxcbiAgICBjb25uZWN0aW9uOiAnaWRsZScsXG4gICAgdXNhZ2U6ICdJZGxlU3RhdHVzJ1xuICB9XG5cbiAgY29uc3RydWN0b3IgKG9wdGlvbnM6IE1hbmFnZWRJcm9oVHJhbnNwb3J0T3B0aW9ucykge1xuICAgIHRoaXMub3B0aW9ucyA9IG9wdGlvbnNcbiAgICB0aGlzLnNlc3Npb24gPSBvcHRpb25zLmF1dGhvcml6ZWRTZXNzaW9uXG4gIH1cblxuICBnZXQgc3RhdHVzICgpOiBNYW5hZ2VkVHJhbnNwb3J0U3RhdHVzIHtcbiAgICByZXR1cm4geyAuLi50aGlzLmN1cnJlbnRTdGF0dXMgfVxuICB9XG5cbiAgZmV0Y2ggKHBhdGg6IHN0cmluZywgaW5pdD86IFJlcXVlc3RJbml0LCBwcm9ncmVzcz86IFVwbG9hZFByb2dyZXNzKTogUHJvbWlzZTxSZXNwb25zZT4ge1xuICAgIHJldHVybiB0aGlzLmZldGNoV2l0aFVzYWdlKHBhdGgsIGluaXQsICdIdHRwJywgcHJvZ3Jlc3MpXG4gIH1cblxuICBhc3luYyBmZXRjaFdpdGhVc2FnZSAoXG4gICAgcGF0aDogc3RyaW5nLFxuICAgIGluaXQ6IFJlcXVlc3RJbml0IHwgdW5kZWZpbmVkLFxuICAgIHVzYWdlOiBNYW5hZ2VkVHJhbnNwb3J0UmVxdWVzdFVzYWdlLFxuICAgIHByb2dyZXNzPzogVXBsb2FkUHJvZ3Jlc3NcbiAgKTogUHJvbWlzZTxSZXNwb25zZT4ge1xuICAgIHRoaXMuYXNzZXJ0T3BlbigpXG4gICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nvbm5lY3RpbmcnLCB1c2FnZSlcbiAgICBjb25zdCByZWxheSA9IHRoaXMucmVsYXkoKVxuICAgIHRyeSB7XG4gICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IChhd2FpdCByZWxheSkuZmV0Y2gocGF0aCwgaW5pdCwgcHJvZ3Jlc3MpXG4gICAgICB0aGlzLmFzc2VydE9wZW4oKVxuICAgICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nvbm5lY3RlZCcsICdJZGxlU3RhdHVzJylcbiAgICAgIHJldHVybiByZXNwb25zZVxuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAvLyBDYW5jZWxsaW5nIGFuIHVwbG9hZCBvciBmaWxlIHJlYWQgbXVzdCBub3QgZGlzY29ubmVjdCBldmVyeSBvdGhlclxuICAgICAgLy8gY2FsbGVyIG9mIGEgc2hhcmVkIHJlbGF5LCBpbmNsdWRpbmcgdGhlIGRhc2hib2FyZCBzb2NrZXQuXG4gICAgICBpZiAoaW5pdD8uc2lnbmFsPy5hYm9ydGVkKSB0aHJvdyBlcnJvclxuICAgICAgLy8gQSBwZXJtaXNzaW9uIHJlZnVzYWwgaXMgYW4gYW5zd2VyLCBub3QgYSBkZWFkIHBhdGg6IHRoZSByZWxheSBzdGF5cy5cbiAgICAgIGlmIChyZXF1ZXN0UmVmdXNlZChlcnJvcikpIHtcbiAgICAgICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nvbm5lY3RlZCcsICdJZGxlU3RhdHVzJylcbiAgICAgICAgdGhyb3cgZXJyb3JcbiAgICAgIH1cbiAgICAgIC8vIFRoZSBwcmludGVyIGVuZGVkIHRoaXMgb25lIHJlcXVlc3QncyBzdHJlYW0gKFFVSUMgU1RPUF9TRU5ESU5HIG9yXG4gICAgICAvLyBSRVNFVF9TVFJFQU0pOiB0aGUgY29ubmVjdGlvbiBpcyBzdGlsbCB1cCwgYW5kIGRyb3BwaW5nIGl0IHdvdWxkIGZhaWxcbiAgICAgIC8vIGV2ZXJ5IG90aGVyIHJlcXVlc3QgaW4gZmxpZ2h0IG9uIGl0IHdpdGggXCJjbG9zZWRcIi5cbiAgICAgIGlmIChpc1N0cmVhbUxldmVsRXJyb3IoZXJyb3IpKSB0aHJvdyBlcnJvclxuICAgICAgdGhpcy5kcm9wUmVsYXkocmVsYXkpXG4gICAgICB0aGlzLm1hcmtVbmF2YWlsYWJsZVVubGVzc0Nsb3NlZCgpXG4gICAgICB0aHJvdyBlcnJvclxuICAgIH1cbiAgfVxuXG4gIGFzeW5jIG9wZW5XZWJTb2NrZXQgKHBhdGg6IHN0cmluZyk6IFByb21pc2U8UHJpbnRlclNvY2tldD4ge1xuICAgIHRoaXMuYXNzZXJ0T3BlbigpXG4gICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nvbm5lY3RpbmcnLCAnV2ViU29ja2V0JylcbiAgICBjb25zdCByZWxheSA9IHRoaXMucmVsYXkoKVxuICAgIHRyeSB7XG4gICAgICBjb25zdCBzb2NrZXQgPSBhd2FpdCAoYXdhaXQgcmVsYXkpLm9wZW5XZWJTb2NrZXQocGF0aClcbiAgICAgIGlmICh0aGlzLmN1cnJlbnRTdGF0dXMuY29ubmVjdGlvbiA9PT0gJ2Nsb3NlZCcpIHtcbiAgICAgICAgc29ja2V0LmNsb3NlKClcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdNYW5hZ2VkIElyb2ggcHJpbnRlciBzZWxlY3Rpb24gY2xvc2VkIGJlZm9yZSBzb2NrZXQgd2FzIHJlYWR5JylcbiAgICAgIH1cbiAgICAgIHRoaXMuc29ja2V0cy5hZGQoc29ja2V0KVxuICAgICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nvbm5lY3RlZCcsICdXZWJTb2NrZXQnKVxuICAgICAgc29ja2V0LmFkZEV2ZW50TGlzdGVuZXIoJ2Nsb3NlJywgKCkgPT4ge1xuICAgICAgICB0aGlzLnNvY2tldHMuZGVsZXRlKHNvY2tldClcbiAgICAgICAgaWYgKHRoaXMuY3VycmVudFN0YXR1cy5jb25uZWN0aW9uICE9PSAnY2xvc2VkJykge1xuICAgICAgICAgIHRoaXMudXBkYXRlU3RhdHVzKCdjb25uZWN0ZWQnLCAnSWRsZVN0YXR1cycpXG4gICAgICAgIH1cbiAgICAgIH0pXG4gICAgICByZXR1cm4gc29ja2V0XG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgIGlmIChyZXF1ZXN0UmVmdXNlZChlcnJvcikpIHtcbiAgICAgICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nvbm5lY3RlZCcsICdJZGxlU3RhdHVzJylcbiAgICAgICAgdGhyb3cgZXJyb3JcbiAgICAgIH1cbiAgICAgIHRoaXMuZHJvcFJlbGF5KHJlbGF5KVxuICAgICAgdGhpcy5tYXJrVW5hdmFpbGFibGVVbmxlc3NDbG9zZWQoKVxuICAgICAgdGhyb3cgZXJyb3JcbiAgICB9XG4gIH1cblxuICBjbG9zZSAoKSB7XG4gICAgdGhpcy5zZWxlY3Rpb25HZW5lcmF0aW9uICs9IDFcbiAgICBjb25zdCBlbmRwb2ludCA9IHRoaXMuZW5kcG9pbnRcbiAgICB0aGlzLmVuZHBvaW50ID0gbnVsbFxuICAgIGZvciAoY29uc3Qgc29ja2V0IG9mIHRoaXMuc29ja2V0cykgc29ja2V0LmNsb3NlKClcbiAgICB0aGlzLnNvY2tldHMuY2xlYXIoKVxuICAgIHRoaXMucmVsYXlQcm9taXNlPy50aGVuKHJlbGF5ID0+IHJlbGF5LmNsb3NlKCkpLmNhdGNoKCgpID0+IHt9KVxuICAgIGVuZHBvaW50Py5jbG9zZSgpXG4gICAgdGhpcy5yZWxheVByb21pc2UgPSBudWxsXG4gICAgdGhpcy51cGRhdGVTdGF0dXMoJ2Nsb3NlZCcsICdJZGxlU3RhdHVzJylcbiAgfVxuXG4gIHByaXZhdGUgcmVsYXkgKCk6IFByb21pc2U8TWFuYWdlZElyb2hSZWxheT4ge1xuICAgIC8vIEEgcmVsYXkgdGhhdCBjbG9zZWQgaXRzZWxmIChhIGNhbmNlbGxlZCBCbHVldG9vdGggdXBsb2FkIGNsb3NlcyB0aGVcbiAgICAvLyBzZXNzaW9uKSBpcyBkZWFkOiBkaWFsIGEgbmV3IG9uZSBub3csIHNvIHRoZSB2ZXJ5IG5leHQgY2FsbCB3b3Jrcy5cbiAgICBpZiAodGhpcy5yZWxheVByb21pc2UgJiYgdGhpcy5kaWFsbGVkLmdldCh0aGlzLnJlbGF5UHJvbWlzZSk/LmNsb3NlZCkgdGhpcy5yZWxheVByb21pc2UgPSBudWxsXG4gICAgaWYgKCF0aGlzLnJlbGF5UHJvbWlzZSkge1xuICAgICAgY29uc3QgZGlhbCA9IHRoaXMuZGlhbCh0aGlzLnNlbGVjdGlvbkdlbmVyYXRpb24pXG4gICAgICB0aGlzLnJlbGF5UHJvbWlzZSA9IGRpYWxcbiAgICAgIGRpYWwudGhlbihyZWxheSA9PiB7IHRoaXMuZGlhbGxlZC5zZXQoZGlhbCwgcmVsYXkpIH0sICgpID0+IHt9KVxuICAgICAgLy8gQSBmYWlsZWQgZGlhbCBpcyBub3Qga2VwdDogdGhlIG5leHQgcmVxdWVzdCBkaWFscyBhZ2Fpbi5cbiAgICAgIGRpYWwuY2F0Y2goKCkgPT4ge1xuICAgICAgICBpZiAodGhpcy5yZWxheVByb21pc2UgPT09IGRpYWwpIHRoaXMucmVsYXlQcm9taXNlID0gbnVsbFxuICAgICAgfSlcbiAgICB9XG4gICAgcmV0dXJuIHRoaXMucmVsYXlQcm9taXNlXG4gIH1cblxuICBwcml2YXRlIGFzc2VydE9wZW4gKCkge1xuICAgIGlmICh0aGlzLmN1cnJlbnRTdGF0dXMuY29ubmVjdGlvbiA9PT0gJ2Nsb3NlZCcpIHRocm93IG5ldyBFcnJvcignTWFuYWdlZCBJcm9oIHByaW50ZXIgc2VsZWN0aW9uIGlzIGNsb3NlZCcpXG4gIH1cblxuICBwcml2YXRlIGFzeW5jIGRpYWwgKGdlbmVyYXRpb246IG51bWJlcik6IFByb21pc2U8TWFuYWdlZElyb2hSZWxheT4ge1xuICAgIGNvbnN0IGNsb3NlZCA9ICgpID0+IG5ldyBFcnJvcignTWFuYWdlZCBJcm9oIHByaW50ZXIgc2VsZWN0aW9uIGNsb3NlZCBiZWZvcmUgZW5kcG9pbnQgd2FzIHJlYWR5JylcbiAgICBjb25zdCB3YWl0ID0gdGhpcy5uZXh0RGlhbEF0IC0gRGF0ZS5ub3coKVxuICAgIGlmICh3YWl0ID4gMCkgYXdhaXQgbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIHdhaXQpKVxuICAgIGlmIChnZW5lcmF0aW9uICE9PSB0aGlzLnNlbGVjdGlvbkdlbmVyYXRpb24pIHRocm93IGNsb3NlZCgpXG4gICAgdHJ5IHtcbiAgICAgIGlmICh0aGlzLmZhaWxlZERpYWxzID49IFJFQVVUSE9SSVpFX0FGVEVSX0ZBSUxVUkVTICYmIHRoaXMub3B0aW9ucy5yZWF1dGhvcml6ZSkge1xuICAgICAgICB0aGlzLnNlc3Npb24gPSBhd2FpdCB0aGlzLm9wdGlvbnMucmVhdXRob3JpemUoKVxuICAgICAgICBpZiAoZ2VuZXJhdGlvbiAhPT0gdGhpcy5zZWxlY3Rpb25HZW5lcmF0aW9uKSB0aHJvdyBjbG9zZWQoKVxuICAgICAgfSBlbHNlIGlmICh0aGlzLmhhZFJlbGF5ICYmICh0aGlzLm9wdGlvbnMucmVncmFudCA/PyB0aGlzLm9wdGlvbnMucmVhdXRob3JpemUpKSB7XG4gICAgICAgIC8vIEtBTi0zNjM2OiBhIHByaW50ZXIgYWRtaXRzIGEgc2lnbmVkLWluIG93bmVyIG9ubHkgd2hpbGUgaXQgaG9sZHMgdGhlXG4gICAgICAgIC8vIGNvbnNvbGUncyBncmFudCBmb3IgdGhpcyBicm93c2VyJ3Mga2V5LCBhbmQgaXQgZm9yZ2V0cyBvbmUgd2hlbiBpdFxuICAgICAgICAvLyByZXN0YXJ0cyBvciB0aGUgZ3JhbnQgbGFwc2VzLiBBIHJlZGlhbCB0aGF0IGdvZXMgb3V0IHdpdGhvdXQgYXNraW5nXG4gICAgICAgIC8vIGFnYWluIHJlYWNoZXMgdGhlIHByaW50ZXIgYXMgYSBzdHJhbmdlcjogb3ZlciB0aGUgc2FtZSBXaS1GaSB0aGF0IGlzXG4gICAgICAgIC8vIHRoZSBcImxldCB0aGlzIGRldmljZSBpblwiIHByb21wdCBvbiB0aGUgcGFuZWwuIFNvIGV2ZXJ5IHJlZGlhbCBhc2tzXG4gICAgICAgIC8vIGZpcnN0LiBCZXN0IGVmZm9ydDogYSBjb25zb2xlIHRoYXQgaXMgc2xvdyBvciBkb3duIG11c3Qgbm90IHN0b3AgYVxuICAgICAgICAvLyBkaXJlY3QgcGF0aCB0aGF0IG1heSBzdGlsbCB3b3JrLlxuICAgICAgICBjb25zdCBmcmVzaCA9IGF3YWl0IHRoaXMucmVncmFudCgpXG4gICAgICAgIGlmIChnZW5lcmF0aW9uICE9PSB0aGlzLnNlbGVjdGlvbkdlbmVyYXRpb24pIHRocm93IGNsb3NlZCgpXG4gICAgICAgIGlmIChmcmVzaCkgdGhpcy5zZXNzaW9uID0gZnJlc2hcbiAgICAgIH1cbiAgICAgIGxldCBlbmRwb2ludCA9IHRoaXMuZW5kcG9pbnRcbiAgICAgIGlmICghZW5kcG9pbnQpIHtcbiAgICAgICAgZW5kcG9pbnQgPSBhd2FpdCB0aGlzLm9wdGlvbnMuY3JlYXRlRW5kcG9pbnQoKVxuICAgICAgICBpZiAoZ2VuZXJhdGlvbiAhPT0gdGhpcy5zZWxlY3Rpb25HZW5lcmF0aW9uKSB7XG4gICAgICAgICAgZW5kcG9pbnQuY2xvc2UoKVxuICAgICAgICAgIHRocm93IGNsb3NlZCgpXG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5lbmRwb2ludCA9IGVuZHBvaW50XG4gICAgICB9XG4gICAgICBjb25zdCByZWxheSA9IGF3YWl0IGVuZHBvaW50Lm9wZW5SZWxheSh0aGlzLnNlc3Npb24pXG4gICAgICBpZiAoZ2VuZXJhdGlvbiAhPT0gdGhpcy5zZWxlY3Rpb25HZW5lcmF0aW9uKSB7XG4gICAgICAgIHJlbGF5LmNsb3NlKClcbiAgICAgICAgdGhyb3cgY2xvc2VkKClcbiAgICAgIH1cbiAgICAgIHRoaXMuZmFpbGVkRGlhbHMgPSAwXG4gICAgICB0aGlzLm5leHREaWFsQXQgPSAwXG4gICAgICB0aGlzLmhhZFJlbGF5ID0gdHJ1ZVxuICAgICAgcmV0dXJuIHJlbGF5XG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgIGlmIChnZW5lcmF0aW9uID09PSB0aGlzLnNlbGVjdGlvbkdlbmVyYXRpb24pIHtcbiAgICAgICAgdGhpcy5mYWlsZWREaWFscyArPSAxXG4gICAgICAgIHRoaXMubmV4dERpYWxBdCA9IERhdGUubm93KCkgKyBNYXRoLm1pbihNQVhfRElBTF9ERUxBWV9NUywgMTAwMCAqIDIgKiogKHRoaXMuZmFpbGVkRGlhbHMgLSAxKSlcbiAgICAgIH1cbiAgICAgIHRocm93IGVycm9yXG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyByZWdyYW50ICgpOiBQcm9taXNlPEF1dGhvcml6ZWRNYW5hZ2VkUmVsYXlTZXNzaW9uIHwgbnVsbD4ge1xuICAgIGxldCB0aW1lcjogUmV0dXJuVHlwZTx0eXBlb2Ygc2V0VGltZW91dD4gfCB1bmRlZmluZWRcbiAgICB0cnkge1xuICAgICAgcmV0dXJuIGF3YWl0IFByb21pc2UucmFjZShbXG4gICAgICAgICh0aGlzLm9wdGlvbnMucmVncmFudCA/PyB0aGlzLm9wdGlvbnMucmVhdXRob3JpemUpISgpLFxuICAgICAgICBuZXcgUHJvbWlzZTxudWxsPihyZXNvbHZlID0+IHsgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHJlc29sdmUobnVsbCksIFJFR1JBTlRfV0FJVF9NUykgfSlcbiAgICAgIF0pXG4gICAgfSBjYXRjaCB7XG4gICAgICByZXR1cm4gbnVsbFxuICAgIH0gZmluYWxseSB7XG4gICAgICBjbGVhclRpbWVvdXQodGltZXIpXG4gICAgfVxuICB9XG5cbiAgLyoqIEEgcmVxdWVzdCBmYWlsZWQgb24gYHJlbGF5YDogY2xvc2UgaXQsIHNvIHRoZSBuZXh0IHJlcXVlc3QgZGlhbHMgYSBuZXcgb25lLiAqL1xuICBwcml2YXRlIGRyb3BSZWxheSAocmVsYXk6IFByb21pc2U8TWFuYWdlZElyb2hSZWxheT4pIHtcbiAgICBpZiAodGhpcy5yZWxheVByb21pc2UgIT09IHJlbGF5KSByZXR1cm5cbiAgICB0aGlzLnJlbGF5UHJvbWlzZSA9IG51bGxcbiAgICByZWxheS50aGVuKHIgPT4gci5jbG9zZSgpKS5jYXRjaCgoKSA9PiB7fSlcbiAgfVxuXG4gIHByaXZhdGUgbWFya1VuYXZhaWxhYmxlVW5sZXNzQ2xvc2VkICgpIHtcbiAgICBpZiAodGhpcy5jdXJyZW50U3RhdHVzLmNvbm5lY3Rpb24gIT09ICdjbG9zZWQnKSB7XG4gICAgICB0aGlzLnVwZGF0ZVN0YXR1cygndW5hdmFpbGFibGUnLCAnSWRsZVN0YXR1cycpXG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVTdGF0dXMgKFxuICAgIGNvbm5lY3Rpb246IE1hbmFnZWRUcmFuc3BvcnRDb25uZWN0aW9uLFxuICAgIHVzYWdlOiBNYW5hZ2VkVHJhbnNwb3J0VXNhZ2VcbiAgKSB7XG4gICAgdGhpcy5jdXJyZW50U3RhdHVzID0ge1xuICAgICAgY29udHJhY3RWZXJzaW9uOiAnbWFuYWdlZC1pcm9oL3YxJyxcbiAgICAgIGNvbm5lY3Rpb24sXG4gICAgICB1c2FnZVxuICAgIH1cbiAgICB0aGlzLm9wdGlvbnMub25TdGF0dXNDaGFuZ2U/Lih0aGlzLnN0YXR1cylcbiAgfVxufVxuXG4vKipcbiAqIFdoZXRoZXIgYW4gZXJyb3IgZW5kZWQgb25lIHJlcXVlc3QncyBRVUlDIHN0cmVhbSByYXRoZXIgdGhhbiB0aGVcbiAqIGNvbm5lY3Rpb246IHF1aW5uJ3MgXCJzZW5kaW5nIHN0b3BwZWQgYnkgcGVlcjogZXJyb3IgTlwiIChTVE9QX1NFTkRJTkcpIGFuZFxuICogXCJzdHJlYW0gcmVzZXQgYnkgcGVlcjogZXJyb3IgTlwiIChSRVNFVF9TVFJFQU0pLCBhcyBtdW9uX2xpbmtfd2ViIHJlcG9ydHMgdGhlbS5cbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGlzU3RyZWFtTGV2ZWxFcnJvciAoZXJyb3I6IHVua25vd24pOiBib29sZWFuIHtcbiAgY29uc3QgbWVzc2FnZSA9IGVycm9yIGluc3RhbmNlb2YgRXJyb3IgPyBlcnJvci5tZXNzYWdlIDogdHlwZW9mIGVycm9yID09PSAnc3RyaW5nJyA/IGVycm9yIDogJydcbiAgcmV0dXJuIC9cXGIoc2VuZGluZyBzdG9wcGVkfHN0cmVhbSByZXNldCkgYnkgcGVlclxcYi8udGVzdChtZXNzYWdlKVxufVxuIl0sIm1hcHBpbmdzIjoiQUFBQSxTQUFTLHNCQUFzQjtBQWdCL0IsTUFBTSxvQkFBb0I7QUFPMUIsTUFBTSw2QkFBNkI7QUFPNUIsYUFBTSxrQkFBa0I7QUFZeEIsYUFBTSw0QkFBd0Q7QUFBQSxFQUNsRDtBQUFBLEVBQ1Q7QUFBQSxFQUNBLFdBQXVDO0FBQUEsRUFDdkMsZUFBaUQ7QUFBQSxFQUN4QyxVQUFVLG9CQUFJLFFBQXFEO0FBQUEsRUFDNUUsc0JBQXNCO0FBQUEsRUFDdEIsY0FBYztBQUFBO0FBQUEsRUFFZCxXQUFXO0FBQUEsRUFDWCxhQUFhO0FBQUEsRUFDSixVQUFVLG9CQUFJLElBQW1CO0FBQUEsRUFDMUMsZ0JBQXdDO0FBQUEsSUFDOUMsaUJBQWlCO0FBQUEsSUFDakIsWUFBWTtBQUFBLElBQ1osT0FBTztBQUFBLEVBQ1Q7QUFBQSxFQUVBLFlBQWEsU0FBc0M7QUFDakQsU0FBSyxVQUFVO0FBQ2YsU0FBSyxVQUFVLFFBQVE7QUFBQSxFQUN6QjtBQUFBLEVBRUEsSUFBSSxTQUFrQztBQUNwQyxXQUFPLEVBQUUsR0FBRyxLQUFLLGNBQWM7QUFBQSxFQUNqQztBQUFBLEVBRUEsTUFBTyxNQUFjLE1BQW9CLFVBQThDO0FBQ3JGLFdBQU8sS0FBSyxlQUFlLE1BQU0sTUFBTSxRQUFRLFFBQVE7QUFBQSxFQUN6RDtBQUFBLEVBRUEsTUFBTSxlQUNKLE1BQ0EsTUFDQSxPQUNBLFVBQ21CO0FBQ25CLFNBQUssV0FBVztBQUNoQixTQUFLLGFBQWEsY0FBYyxLQUFLO0FBQ3JDLFVBQU0sUUFBUSxLQUFLLE1BQU07QUFDekIsUUFBSTtBQUNGLFlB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