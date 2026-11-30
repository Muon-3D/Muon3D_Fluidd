import.meta.env = {"BASE_URL": "/", "BUILD_COMMIT": "d1270d4565e29ad81538c770c7dd4b9bf74ff076", "DEV": true, "HASH": "d1270d4\n", "MODE": "development", "PROD": false, "SSR": false, "VERSION": "1.31.0-rc.7", "VITE_CONTROL_FIRST_PAINT": "true", "VUE_APP_I18N_FALLBACK_LOCALE": "en", "VUE_APP_I18N_LOCALE": "en", "VUE_MUON_SLICER_URL": "/slicer/embed.html"};import Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import store from "/src/store/index.ts";
import { appInit } from "/src/init.ts";
import { Globals } from "/src/globals.ts";
import { bindHttpClientToPrinterTransport } from "/src/services/managed-session/httpTransportBinding.ts";
import {} from "/src/services/managed-transport/index.ts";
import { borrowCloudPrinter, cloudState, dropCloudConnection, printerName, setActiveCloudPrinter } from "/src/services/muon-cloud/state.ts";
import { MANAGED_API_URL, MANAGED_SOCKET_URL } from "/src/services/muon-cloud/origin.ts";
import { noteRelayLost, noteUserOpen } from "/src/services/muon-cloud/route-choice.ts";
import { requestRefused } from "/src/services/managed-transport/refusal.ts";
import { isOwnHotspot, pageReach } from "/src/services/muon-cloud/discovery.ts";
import { forgetGrantedRole, grantedRoleFor, readGrantedRole } from "/src/services/muon-ble/granted-role.ts";
import { carriedByBluetooth } from "/src/services/muon-ble/carried.ts";
import { releaseBluetoothLink, stopUsingBluetoothFor, wantsBluetoothFor } from "/src/services/muon-ble/link.ts";
import { pairableRefusal } from "/src/services/muon-ble/refusal.ts";
import { onApprovalWatch } from "/src/services/muon-cloud/approval.ts";
export { MANAGED_API_URL, MANAGED_SOCKET_URL };
export const activationState = Vue.observable({
  switching: null,
  error: null,
  /** The printer's own page, when this page may not reach the printer itself. */
  fallbackUrl: null,
  /**
   * The printer that refused this browser's key over Bluetooth as a stranger
   * (KAN-1253). Set only by that refusal, never by the console, so the offer
   * to pair this browser appears for nothing else.
   */
  pairing: null,
  /** The wait for the printer's owner to accept this browser (I-170), when the printer is holding it. */
  approval: null,
  /** The printer that wait is for, so Try again dials the same one. */
  approvalFor: null
});
let panelCodePairingOverride = null;
export function setPanelCodePairing(on) {
  panelCodePairingOverride = on;
}
export function panelCodePairing() {
  if (panelCodePairingOverride !== null) return panelCodePairingOverride;
  return import.meta.env.VUE_MUON_PANEL_CODE_PAIRING !== "0";
}
export const PAIRING_COMING_SOON = "Pairing from the printer is coming soon. For now, this printer can't be added from here.";
const LOCKED_HELP = "Ask its owner to share it with you, or enter the code shown on the printer.";
const NOT_PAIRED_REASONS = {
  unknown: "This printer is locked, so it won't let Control in over Bluetooth.",
  expired: "This browser's access expired, so the printer won't let Control in over Bluetooth.",
  revoked: "This browser was removed from the printer, so it won't let Control in over Bluetooth."
};
export function notPairedMessage(refusal) {
  return `${NOT_PAIRED_REASONS[refusal]} ${panelCodePairing() ? LOCKED_HELP : PAIRING_COMING_SOON}`;
}
let current = null;
let generation = 0;
export class SwitchSuperseded extends Error {
  constructor() {
    super("Another printer was opened meanwhile");
    this.name = "SwitchSuperseded";
  }
}
export const LOAD_WAIT_MS = 1e4;
let loading = Promise.resolve();
async function oneAtATime(mine, work) {
  let timer;
  await Promise.race([
    loading.catch(() => {
    }),
    new Promise((resolve) => {
      timer = setTimeout(resolve, LOAD_WAIT_MS);
    })
  ]);
  clearTimeout(timer);
  if (mine !== generation) throw new SwitchSuperseded();
  const run = work();
  loading = run.catch(() => {
  });
  return run;
}
async function releaseCurrent(nextPrinterId) {
  if (!current) return;
  const previous = current;
  current = null;
  Vue.$socket?.releaseTransportSocket(true);
  previous.release();
  previous.transport.close();
  if (previous.printerId !== nextPrinterId) {
    forgetGrantedRole(previous.printerId);
    const hangingUp = releaseBluetoothLink(previous.printerId);
    stopUsingBluetoothFor(previous.printerId);
    await hangingUp;
  }
}
export const REMOTE_OPEN_TIMEOUT_MS = 3e4;
export class RemoteOpenTimeout extends Error {
  constructor(name, viaBluetooth = false) {
    super(viaBluetooth ? `${name} didn't open over Bluetooth within ${REMOTE_OPEN_TIMEOUT_MS / 1e3} seconds. Keep this computer near the printer and check that it's on, then try again.` : `${name} didn't open through Muon3D within ${REMOTE_OPEN_TIMEOUT_MS / 1e3} seconds. The printer or its connection may be slow or offline: check that it's on and online, then try again.`);
    this.name = "RemoteOpenTimeout";
  }
}
export function cancelActivation() {
  ++generation;
  activationState.switching = null;
}
export async function activateCloudPrinter(printerId) {
  const mine = ++generation;
  const superseded = () => mine !== generation;
  noteUserOpen(printerId);
  activationState.switching = printerId;
  activationState.error = null;
  activationState.fallbackUrl = null;
  activationState.pairing = null;
  forgetGrantedRole(printerId);
  activationState.approval?.cancel();
  activationState.approval = null;
  onApprovalWatch((watch) => {
    if (superseded()) return;
    activationState.approval = watch;
    activationState.approvalFor = printerId;
  });
  let transport = null;
  const open = async () => {
    try {
      const borrowed = transport = await borrowCloudPrinter(printerId);
      if (superseded()) throw new SwitchSuperseded();
      if (wantsBluetoothFor(printerId)) {
        await borrowed.fetch("/server/info");
        if (!cloudState.printers.some((p) => p.id === printerId)) await readGrantedRole(printerId, (path) => borrowed.fetch(path), { admitted: () => carriedByBluetooth(printerId) });
        else forgetGrantedRole(printerId);
      }
      if (superseded()) throw new SwitchSuperseded();
      await oneAtATime(mine, async () => {
        Vue.$socket?.releaseTransportSocket(true);
        await releaseCurrent(printerId);
        if (superseded()) throw new SwitchSuperseded();
        const release = bindHttpClientToPrinterTransport(Vue.$httpClient, borrowed);
        current = { printerId, transport: borrowed, release };
        setActiveCloudPrinter(printerId);
        const instance = {
          name: printerName(printerId),
          apiUrl: MANAGED_API_URL,
          socketUrl: MANAGED_SOCKET_URL,
          active: true
        };
        await appInit(instance, store.state.config.hostConfig, { isCurrent: () => !superseded() });
        if (superseded()) throw new SwitchSuperseded();
        const socket = await borrowed.openWebSocket("/websocket");
        if (superseded()) {
          socket.close();
          throw new SwitchSuperseded();
        }
        Vue.$socket.adoptTransportSocket(socket, async () => {
          const reopened = await borrowed.openWebSocket("/websocket");
          if (wantsBluetoothFor(printerId) && !grantedRoleFor(printerId) && !cloudState.printers.some((p) => p.id === printerId) && !superseded()) {
            readGrantedRole(printerId, (path) => borrowed.fetch(path), { keep: true, admitted: () => carriedByBluetooth(printerId) }).catch(() => {
            });
          }
          return reopened;
        });
      });
    } catch (error) {
      if (transport && current?.transport !== transport) transport.close();
      throw error;
    }
  };
  const opening = open();
  opening.catch(() => {
  });
  let timer;
  try {
    await Promise.race([
      opening,
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new RemoteOpenTimeout(printerName(printerId), wantsBluetoothFor(printerId))), REMOTE_OPEN_TIMEOUT_MS);
      })
    ]);
  } catch (error) {
    if (!superseded() && !(error instanceof SwitchSuperseded)) {
      if (!wantsBluetoothFor(printerId) && !requestRefused(error)) noteRelayLost(printerId);
      const refusal = wantsBluetoothFor(printerId) ? pairableRefusal(error) : null;
      activationState.error = refusal ? notPairedMessage(refusal) : error.message;
      activationState.pairing = refusal && panelCodePairing() ? printerId : null;
      const bound = !(error instanceof RemoteOpenTimeout) || !!transport && current?.transport === transport;
      if (bound) {
        setActiveCloudPrinter(null);
        await releaseCurrent(printerId);
      }
      if (error instanceof RemoteOpenTimeout) {
        transport?.close();
        dropCloudConnection(printerId);
        activationState.switching = null;
        ++generation;
      }
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (!superseded()) activationState.switching = null;
  }
}
function hostOf(apiUrl) {
  try {
    return new URL(apiUrl).hostname;
  } catch {
    return apiUrl;
  }
}
export const LOCAL_OPEN_TIMEOUT_MS = 45e3;
export async function activateLocalPrinter(instance, printerId) {
  const mine = ++generation;
  noteUserOpen(printerId, `address:${instance.apiUrl}`);
  let timer;
  const timedOut = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (mine === generation) {
        activationState.error = `${instance.name || instance.apiUrl} didn't open within ${LOCAL_OPEN_TIMEOUT_MS / 1e3} seconds. The printer may be restarting: wait a moment, then try again.`;
        ++generation;
      }
      resolve(false);
    }, LOCAL_OPEN_TIMEOUT_MS);
  });
  try {
    return await Promise.race([openLocalPrinter(instance, mine), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}
async function openLocalPrinter(instance, mine) {
  const superseded = () => mine !== generation;
  activationState.switching = null;
  activationState.error = null;
  activationState.fallbackUrl = null;
  const name = instance.name || instance.apiUrl;
  try {
    const reach = await pageReach(instance.apiUrl);
    if (reach !== "reached") {
      if (superseded()) throw new SwitchSuperseded();
      const host = hostOf(instance.apiUrl);
      if (reach === "silent") {
        activationState.error = `${name} isn't answering at ${host}. Check that it's on, or search again: it may have a new address.`;
      } else if (isOwnHotspot(host)) {
        activationState.error = `${host} is ${name}'s own hotspot, which only a device joined to it can reach. Search again to find it on your network.`;
      } else {
        activationState.error = reach === "asking" ? `Let ${location.host} look for devices on your local network when the browser asks, then open ${name} again.` : `This browser does not let ${location.host} reach ${name} on your network.`;
      }
      return false;
    }
    return await oneAtATime(mine, async () => {
      await releaseCurrent();
      if (superseded()) throw new SwitchSuperseded();
      setActiveCloudPrinter(null);
      forgetManagedInstance();
      Vue.$socket?.close();
      const config = await appInit(instance, store.state.config.hostConfig, { isCurrent: () => !superseded() });
      if (superseded()) throw new SwitchSuperseded();
      if (config.apiConfig.socketUrl && config.apiConnected && config.apiAuthenticated) {
        Vue.$socket.connect(config.apiConfig.socketUrl);
      }
      const connected = config.apiConnected === true;
      if (!connected) activationState.error = `Could not connect to ${name}.`;
      return connected;
    });
  } catch (error) {
    if (error instanceof SwitchSuperseded) return false;
    throw error;
  }
}
export function forgetManagedInstance() {
  try {
    const key = Globals.LOCAL_INSTANCES_STORAGE_KEY;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const instances = JSON.parse(raw);
    const kept = instances.filter((i) => i.apiUrl !== MANAGED_API_URL);
    if (kept.length === instances.length) return;
    if (kept.length && !kept.some((i) => i.active)) kept[0].active = true;
    if (kept.length) localStorage.setItem(key, JSON.stringify(kept));
    else localStorage.removeItem(key);
  } catch {
  }
}
export function isCloudActive() {
  return current !== null && cloudState.activePrinterId !== null;
}

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGl2YXRlLnRzIl0sInNvdXJjZXNDb250ZW50IjpbIi8qKlxuICogU3dpdGNoaW5nIEZsdWlkZCBiZXR3ZWVuIHByaW50ZXJzOiBhIGxvY2FsIG9uZSBvdmVyIHRoZSBMQU4sIG9yIGEgY2xvdWQgb25lXG4gKiBvdmVyIElyb2guXG4gKlxuICogQSBjbG91ZCBwcmludGVyIHJldXNlcyBGbHVpZGQncyBvd24gbWFjaGluZXJ5IGVuZCB0byBlbmQuIEF4aW9zIGlzIHJvdXRlZFxuICogdGhyb3VnaCB0aGUgSXJvaCB0cmFuc3BvcnQsIGBhcHBJbml0YCBsb2FkcyB0aGUgcHJpbnRlcidzIG93biBkYXRhYmFzZSAoaXRzXG4gKiBkYXNoYm9hcmQgbGF5b3V0IGxpdmVzIHRoZXJlKSwgYW5kIHRoZSBzb2NrZXQgY2xpZW50IGFkb3B0cyBhIFdlYlNvY2tldCB0aGF0XG4gKiBydW5zIHRocm91Z2ggdGhlIGdhdGV3YXkuIE5vdGhpbmcgYWJvdmUgdGhhdCBsYXllciBrbm93cyB0aGUgZGlmZmVyZW5jZS5cbiAqL1xuaW1wb3J0IFZ1ZSBmcm9tICd2dWUnXG5pbXBvcnQgc3RvcmUgZnJvbSAnQC9zdG9yZSdcbmltcG9ydCB7IGFwcEluaXQgfSBmcm9tICdAL2luaXQnXG5pbXBvcnQgdHlwZSB7IEluc3RhbmNlQ29uZmlnIH0gZnJvbSAnQC9zdG9yZS9jb25maWcvdHlwZXMnXG5pbXBvcnQgeyBHbG9iYWxzIH0gZnJvbSAnQC9nbG9iYWxzJ1xuaW1wb3J0IHsgYmluZEh0dHBDbGllbnRUb1ByaW50ZXJUcmFuc3BvcnQgfSBmcm9tICdAL3NlcnZpY2VzL21hbmFnZWQtc2Vzc2lvbi9odHRwVHJhbnNwb3J0QmluZGluZydcbmltcG9ydCB7IHR5cGUgUHJpbnRlclRyYW5zcG9ydCB9IGZyb20gJ0Avc2VydmljZXMvbWFuYWdlZC10cmFuc3BvcnQnXG5pbXBvcnQgeyBib3Jyb3dDbG91ZFByaW50ZXIsIGNsb3VkU3RhdGUsIGRyb3BDbG91ZENvbm5lY3Rpb24sIHByaW50ZXJOYW1lLCBzZXRBY3RpdmVDbG91ZFByaW50ZXIgfSBmcm9tICcuL3N0YXRlJ1xuaW1wb3J0IHsgTUFOQUdFRF9BUElfVVJMLCBNQU5BR0VEX1NPQ0tFVF9VUkwgfSBmcm9tICcuL29yaWdpbidcbmltcG9ydCB7IG5vdGVSZWxheUxvc3QsIG5vdGVVc2VyT3BlbiB9IGZyb20gJy4vcm91dGUtY2hvaWNlJ1xuaW1wb3J0IHsgcmVxdWVzdFJlZnVzZWQgfSBmcm9tICdAL3NlcnZpY2VzL21hbmFnZWQtdHJhbnNwb3J0L3JlZnVzYWwnXG5pbXBvcnQgeyBpc093bkhvdHNwb3QsIHBhZ2VSZWFjaCB9IGZyb20gJy4vZGlzY292ZXJ5J1xuaW1wb3J0IHsgZm9yZ2V0R3JhbnRlZFJvbGUsIGdyYW50ZWRSb2xlRm9yLCByZWFkR3JhbnRlZFJvbGUgfSBmcm9tICdAL3NlcnZpY2VzL211b24tYmxlL2dyYW50ZWQtcm9sZSdcbmltcG9ydCB7IGNhcnJpZWRCeUJsdWV0b290aCB9IGZyb20gJ0Avc2VydmljZXMvbXVvbi1ibGUvY2FycmllZCdcbmltcG9ydCB7IHJlbGVhc2VCbHVldG9vdGhMaW5rLCBzdG9wVXNpbmdCbHVldG9vdGhGb3IsIHdhbnRzQmx1ZXRvb3RoRm9yIH0gZnJvbSAnQC9zZXJ2aWNlcy9tdW9uLWJsZS9saW5rJ1xuaW1wb3J0IHsgcGFpcmFibGVSZWZ1c2FsLCB0eXBlIFBhaXJhYmxlUmVmdXNhbCB9IGZyb20gJ0Avc2VydmljZXMvbXVvbi1ibGUvcmVmdXNhbCdcbmltcG9ydCB7IG9uQXBwcm92YWxXYXRjaCwgdHlwZSBBcHByb3ZhbFdhdGNoIH0gZnJvbSAnLi9hcHByb3ZhbCdcblxuZXhwb3J0IHsgTUFOQUdFRF9BUElfVVJMLCBNQU5BR0VEX1NPQ0tFVF9VUkwgfVxuXG5leHBvcnQgY29uc3QgYWN0aXZhdGlvblN0YXRlID0gVnVlLm9ic2VydmFibGUoe1xuICBzd2l0Y2hpbmc6IG51bGwgYXMgc3RyaW5nIHwgbnVsbCxcbiAgZXJyb3I6IG51bGwgYXMgc3RyaW5nIHwgbnVsbCxcbiAgLyoqIFRoZSBwcmludGVyJ3Mgb3duIHBhZ2UsIHdoZW4gdGhpcyBwYWdlIG1heSBub3QgcmVhY2ggdGhlIHByaW50ZXIgaXRzZWxmLiAqL1xuICBmYWxsYmFja1VybDogbnVsbCBhcyBzdHJpbmcgfCBudWxsLFxuICAvKipcbiAgICogVGhlIHByaW50ZXIgdGhhdCByZWZ1c2VkIHRoaXMgYnJvd3NlcidzIGtleSBvdmVyIEJsdWV0b290aCBhcyBhIHN0cmFuZ2VyXG4gICAqIChLQU4tMTI1MykuIFNldCBvbmx5IGJ5IHRoYXQgcmVmdXNhbCwgbmV2ZXIgYnkgdGhlIGNvbnNvbGUsIHNvIHRoZSBvZmZlclxuICAgKiB0byBwYWlyIHRoaXMgYnJvd3NlciBhcHBlYXJzIGZvciBub3RoaW5nIGVsc2UuXG4gICAqL1xuICBwYWlyaW5nOiBudWxsIGFzIHN0cmluZyB8IG51bGwsXG4gIC8qKiBUaGUgd2FpdCBmb3IgdGhlIHByaW50ZXIncyBvd25lciB0byBhY2NlcHQgdGhpcyBicm93c2VyIChJLTE3MCksIHdoZW4gdGhlIHByaW50ZXIgaXMgaG9sZGluZyBpdC4gKi9cbiAgYXBwcm92YWw6IG51bGwgYXMgQXBwcm92YWxXYXRjaCB8IG51bGwsXG4gIC8qKiBUaGUgcHJpbnRlciB0aGF0IHdhaXQgaXMgZm9yLCBzbyBUcnkgYWdhaW4gZGlhbHMgdGhlIHNhbWUgb25lLiAqL1xuICBhcHByb3ZhbEZvcjogbnVsbCBhcyBzdHJpbmcgfCBudWxsXG59KVxuXG5sZXQgcGFuZWxDb2RlUGFpcmluZ092ZXJyaWRlOiBib29sZWFuIHwgbnVsbCA9IG51bGxcblxuLyoqIEZvciB0ZXN0cyBhbmQgdGhlIGUyZSBmYWtlczogZm9yY2VzIHRoZSBwYWlyaW5nIHN3aXRjaCBvbiBvciBvZmYuIGBudWxsYCBnb2VzIGJhY2sgdG8gdGhlIGJ1aWxkJ3Mgb3duIHNldHRpbmcuICovXG5leHBvcnQgZnVuY3Rpb24gc2V0UGFuZWxDb2RlUGFpcmluZyAob246IGJvb2xlYW4gfCBudWxsKSB7XG4gIHBhbmVsQ29kZVBhaXJpbmdPdmVycmlkZSA9IG9uXG59XG5cbi8qKlxuICogVEhFIFNXSVRDSCBmb3IgcGFpcmluZyB0aGlzIGJyb3dzZXIgYnkgdGhlIHByaW50ZXIncyBwYW5lbCBjb2RlIChLQU4tMTM3NCkuXG4gKlxuICogSXQgZGVjaWRlcyB3aGV0aGVyIENvbnRyb2wgb2ZmZXJzIHBhaXJpbmcgYXQgYWxsOiBib3RoIHRoZSBhbHdheXMtdGhlcmVcbiAqIFwiUGFpciB0aGlzIGJyb3dzZXJcIiBpdGVtIGluIGEgcHJpbnRlcidzIG9wdGlvbnMgbWVudSBhbmQgb24gaXRzIHBhZ2UgbWVudSxcbiAqIGFuZCB0aGUgb2ZmZXIgbWFkZSBhZnRlciBhIHByaW50ZXIgcmVmdXNlcyB0aGlzIGJyb3dzZXIgb3ZlciBCbHVldG9vdGguXG4gKiBPZmYsIG5vbmUgb2YgdGhvc2UgYXBwZWFyIGFuZCB0aGUgXCJjb21pbmcgc29vblwiIGxpbmUgaXMgc2hvd24gaW5zdGVhZC5cbiAqXG4gKiBPbiBieSBkZWZhdWx0OiB0aGUgcHJpbnRlciBzaWRlICh0aGUgcGFpcmluZyBjb2RlLCBJLTE3MCkgaXMgbGl2ZVxuICogKG11b24tbGluayAjMTI2LCBpbiBNdW9uT1MgZjUwYWE0YjksIHdpdGggdGhlIHBhbmVsIHByb3h5aW5nIC9tdW9uLWxpbmsvcGFpcmluZykuXG4gKiBCdWlsZCB3aXRoIFZVRV9NVU9OX1BBTkVMX0NPREVfUEFJUklORz0wIHRvIHR1cm4gaXQgb2ZmIGFnYWluLiBSZWFkIGF0IGNhbGxcbiAqIHRpbWUgc28gYSB0ZXN0IGNhbiBzZXQgaXQgKHNldFBhbmVsQ29kZVBhaXJpbmcpLlxuICovXG5leHBvcnQgZnVuY3Rpb24gcGFuZWxDb2RlUGFpcmluZyAoKTogYm9vbGVhbiB7XG4gIGlmIChwYW5lbENvZGVQYWlyaW5nT3ZlcnJpZGUgIT09IG51bGwpIHJldHVybiBwYW5lbENvZGVQYWlyaW5nT3ZlcnJpZGVcbiAgcmV0dXJuIGltcG9ydC5tZXRhLmVudi5WVUVfTVVPTl9QQU5FTF9DT0RFX1BBSVJJTkcgIT09ICcwJ1xufVxuXG5leHBvcnQgY29uc3QgUEFJUklOR19DT01JTkdfU09PTiA9IFwiUGFpcmluZyBmcm9tIHRoZSBwcmludGVyIGlzIGNvbWluZyBzb29uLiBGb3Igbm93LCB0aGlzIHByaW50ZXIgY2FuJ3QgYmUgYWRkZWQgZnJvbSBoZXJlLlwiXG5cbmNvbnN0IExPQ0tFRF9IRUxQID0gJ0FzayBpdHMgb3duZXIgdG8gc2hhcmUgaXQgd2l0aCB5b3UsIG9yIGVudGVyIHRoZSBjb2RlIHNob3duIG9uIHRoZSBwcmludGVyLidcblxuY29uc3QgTk9UX1BBSVJFRF9SRUFTT05TOiBSZWNvcmQ8UGFpcmFibGVSZWZ1c2FsLCBzdHJpbmc+ID0ge1xuICB1bmtub3duOiBcIlRoaXMgcHJpbnRlciBpcyBsb2NrZWQsIHNvIGl0IHdvbid0IGxldCBDb250cm9sIGluIG92ZXIgQmx1ZXRvb3RoLlwiLFxuICBleHBpcmVkOiBcIlRoaXMgYnJvd3NlcidzIGFjY2VzcyBleHBpcmVkLCBzbyB0aGUgcHJpbnRlciB3b24ndCBsZXQgQ29udHJvbCBpbiBvdmVyIEJsdWV0b290aC5cIixcbiAgcmV2b2tlZDogXCJUaGlzIGJyb3dzZXIgd2FzIHJlbW92ZWQgZnJvbSB0aGUgcHJpbnRlciwgc28gaXQgd29uJ3QgbGV0IENvbnRyb2wgaW4gb3ZlciBCbHVldG9vdGguXCJcbn1cblxuLyoqIFdoYXQgQ29udHJvbCBzYXlzIHdoZW4gdGhlIHByaW50ZXIgd2lsbCBub3QgbGV0IHRoaXMgYnJvd3NlciBpbiBvdmVyIEJsdWV0b290aCwgYnkgcmVhc29uLiAqL1xuZXhwb3J0IGZ1bmN0aW9uIG5vdFBhaXJlZE1lc3NhZ2UgKHJlZnVzYWw6IFBhaXJhYmxlUmVmdXNhbCk6IHN0cmluZyB7XG4gIHJldHVybiBgJHtOT1RfUEFJUkVEX1JFQVNPTlNbcmVmdXNhbF19ICR7cGFuZWxDb2RlUGFpcmluZygpID8gTE9DS0VEX0hFTFAgOiBQQUlSSU5HX0NPTUlOR19TT09OfWBcbn1cblxubGV0IGN1cnJlbnQ6IHsgcHJpbnRlcklkOiBzdHJpbmcsIHRyYW5zcG9ydDogUHJpbnRlclRyYW5zcG9ydCwgcmVsZWFzZTogKCkgPT4gdm9pZCB9IHwgbnVsbCA9IG51bGxcbmxldCBnZW5lcmF0aW9uID0gMFxuXG4vKipcbiAqIEEgc3dpdGNoIHRoYXQgYSBsYXRlciBvbmUgcmVwbGFjZWQgYmVmb3JlIGl0IGZpbmlzaGVkLiBJdHMgY2FsbGVyIG11c3Qgbm90XG4gKiBnbyBvbiB0byBcInRoZSBwcmludGVyIEZsdWlkZCBpcyBvblwiLCB3aGljaCBpcyBhbm90aGVyIHByaW50ZXIgYnkgdGhlbiAob3JcbiAqIHN0aWxsIHRoZSBvbmUgYmVmb3JlKTogb24gMTQgT2N0IGEgc3VwZXJzZWRlZCBzd2l0Y2ggdG8gQm94d29vZCByZXR1cm5lZCBhc1xuICogaWYgaXQgaGFkIHdvcmtlZCwgYW5kIHRoZSBwYWdlIHdlbnQgdG8gV2FsbnV0J3MgYWRkcmVzcy5cbiAqL1xuZXhwb3J0IGNsYXNzIFN3aXRjaFN1cGVyc2VkZWQgZXh0ZW5kcyBFcnJvciB7XG4gIGNvbnN0cnVjdG9yICgpIHtcbiAgICBzdXBlcignQW5vdGhlciBwcmludGVyIHdhcyBvcGVuZWQgbWVhbndoaWxlJylcbiAgICB0aGlzLm5hbWUgPSAnU3dpdGNoU3VwZXJzZWRlZCdcbiAgfVxufVxuXG4vKipcbiAqIEhvdyBsb25nIGEgc3dpdGNoIHdhaXRzIGZvciB0aGUgb25lIGJlZm9yZSBpdCB0byBmaW5pc2ggbG9hZGluZy4gQSBsb2FkXG4gKiB0aGF0IHN0YWxscyAoYW4gSXJvaCByZWFkIGhhcyBubyB0aW1lIGxpbWl0KSBtdXN0IG5vdCBob2xkIHVwIGV2ZXJ5IGxhdGVyXG4gKiBzd2l0Y2ggdW50aWwgdGhlIHBhZ2UgaXMgcmVsb2FkZWQuXG4gKi9cbmV4cG9ydCBjb25zdCBMT0FEX1dBSVRfTVMgPSAxMF8wMDBcblxubGV0IGxvYWRpbmc6IFByb21pc2U8dW5rbm93bj4gPSBQcm9taXNlLnJlc29sdmUoKVxuXG4vKipcbiAqIExvYWRzIHByaW50ZXJzIGludG8gdGhlIHN0b3JlIG9uZSBhdCBhIHRpbWUuIEVhY2ggc3dpdGNoIHJlc2V0cyB0aGUgc3RvcmVcbiAqIGFuZCBsb2FkcyBpdHMgcHJpbnRlciAoYGFwcEluaXRgKSwgYW5kIHR3byBpbnRlcmxlYXZlZCBsZWZ0IG9uZSBwcmludGVyJ3NcbiAqIGFkZHJlc3Mgb3ZlciB0aGUgb3RoZXIncyBkYXRhLiBPbmx5IHRoZSBsb2FkaW5nIHdhaXRzIGl0cyB0dXJuOiBhIHN3aXRjaFxuICogc3RpbGwgYXNraW5nIHRoZSBjb25zb2xlIGZvciBhIGdyYW50LCBvciBjaGVja2luZyB0aGF0IHRoaXMgcGFnZSBjYW4gcmVhY2hcbiAqIGEgcHJpbnRlciwgaG9sZHMgdXAgbm9ib2R5LiBBIHN3aXRjaCByZXBsYWNlZCB3aGlsZSBpdCB3YWl0ZWQgbmV2ZXIgbG9hZHMuXG4gKi9cbmFzeW5jIGZ1bmN0aW9uIG9uZUF0QVRpbWU8VD4gKG1pbmU6IG51bWJlciwgd29yazogKCkgPT4gUHJvbWlzZTxUPik6IFByb21pc2U8VD4ge1xuICBsZXQgdGltZXI6IFJldHVyblR5cGU8dHlwZW9mIHNldFRpbWVvdXQ+IHwgdW5kZWZpbmVkXG4gIGF3YWl0IFByb21pc2UucmFjZShbXG4gICAgbG9hZGluZy5jYXRjaCgoKSA9PiB7fSksXG4gICAgbmV3IFByb21pc2UocmVzb2x2ZSA9PiB7IHRpbWVyID0gc2V0VGltZW91dChyZXNvbHZlLCBMT0FEX1dBSVRfTVMpIH0pXG4gIF0pXG4gIGNsZWFyVGltZW91dCh0aW1lcilcbiAgaWYgKG1pbmUgIT09IGdlbmVyYXRpb24pIHRocm93IG5ldyBTd2l0Y2hTdXBlcnNlZGVkKClcbiAgY29uc3QgcnVuID0gd29yaygpXG4gIGxvYWRpbmcgPSBydW4uY2F0Y2goKCkgPT4ge30pXG4gIHJldHVybiBydW5cbn1cblxuYXN5bmMgZnVuY3Rpb24gcmVsZWFzZUN1cnJlbnQgKG5leHRQcmludGVySWQ/OiBzdHJpbmcpIHtcbiAgaWYgKCFjdXJyZW50KSByZXR1cm5cbiAgY29uc3QgcHJldmlvdXMgPSBjdXJyZW50XG4gIGN1cnJlbnQgPSBudWxsXG4gIFZ1ZS4kc29ja2V0Py5yZWxlYXNlVHJhbnNwb3J0U29ja2V0KHRydWUpXG4gIHByZXZpb3VzLnJlbGVhc2UoKVxuICBwcmV2aW91cy50cmFuc3BvcnQuY2xvc2UoKVxuICBpZiAocHJldmlvdXMucHJpbnRlcklkICE9PSBuZXh0UHJpbnRlcklkKSB7XG4gICAgZm9yZ2V0R3JhbnRlZFJvbGUocHJldmlvdXMucHJpbnRlcklkKVxuICAgIGNvbnN0IGhhbmdpbmdVcCA9IHJlbGVhc2VCbHVldG9vdGhMaW5rKHByZXZpb3VzLnByaW50ZXJJZClcbiAgICBzdG9wVXNpbmdCbHVldG9vdGhGb3IocHJldmlvdXMucHJpbnRlcklkKVxuICAgIGF3YWl0IGhhbmdpbmdVcFxuICB9XG59XG5cbi8qKlxuICogSG93IGxvbmcgb3BlbmluZyBhIHByaW50ZXIgdGhyb3VnaCBNdW9uM0QgbWF5IHRha2UsIGZyb20gYXNraW5nIHRoZSBjb25zb2xlXG4gKiBmb3IgYSBncmFudCB0byB0aGUgcHJpbnRlcidzIHNvY2tldCwgaW5jbHVkaW5nIHVwIHRvIGBMT0FEX1dBSVRfTVNgIGJlaGluZFxuICogYW5vdGhlciBwcmludGVyJ3MgbG9hZC4gQW4gSXJvaCByZWFkIGhhcyBubyB0aW1lIGxpbWl0IG9mIGl0cyBvd24sIHNvIGFcbiAqIHByaW50ZXIgd2hvc2UgbGluayB0byB0aGUgcmVsYXkga2VlcHMgZHJvcHBpbmcgaGVsZCB0aGUgcGFnZSBvbiBcIk9wZW5pbmdcIlxuICogZm9yIGdvb2Q6IEJveHdvb2Qgb24gMjcgT2N0LCBvbiB3ZWFrIFdpLUZpIHdoaWxlIGl0IGRvd25sb2FkZWQgYW4gdXBkYXRlLFxuICogbG9zdCB0aGUgcmVsYXkgYWJvdXQgb25jZSBhIG1pbnV0ZS5cbiAqL1xuZXhwb3J0IGNvbnN0IFJFTU9URV9PUEVOX1RJTUVPVVRfTVMgPSAzMF8wMDBcblxuLyoqIE9wZW5pbmcgYSBwcmludGVyIHRocm91Z2ggTXVvbjNEIHRvb2sgbG9uZ2VyIHRoYW4gYFJFTU9URV9PUEVOX1RJTUVPVVRfTVNgLiAqL1xuZXhwb3J0IGNsYXNzIFJlbW90ZU9wZW5UaW1lb3V0IGV4dGVuZHMgRXJyb3Ige1xuICBjb25zdHJ1Y3RvciAobmFtZTogc3RyaW5nLCB2aWFCbHVldG9vdGggPSBmYWxzZSkge1xuICAgIHN1cGVyKHZpYUJsdWV0b290aFxuICAgICAgPyBgJHtuYW1lfSBkaWRuJ3Qgb3BlbiBvdmVyIEJsdWV0b290aCB3aXRoaW4gJHtSRU1PVEVfT1BFTl9USU1FT1VUX01TIC8gMTAwMH0gc2Vjb25kcy4gYCArXG4gICAgICAgICdLZWVwIHRoaXMgY29tcHV0ZXIgbmVhciB0aGUgcHJpbnRlciBhbmQgY2hlY2sgdGhhdCBpdFxcJ3Mgb24sIHRoZW4gdHJ5IGFnYWluLidcbiAgICAgIDogYCR7bmFtZX0gZGlkbid0IG9wZW4gdGhyb3VnaCBNdW9uM0Qgd2l0aGluICR7UkVNT1RFX09QRU5fVElNRU9VVF9NUyAvIDEwMDB9IHNlY29uZHMuIGAgK1xuICAgICAgICAnVGhlIHByaW50ZXIgb3IgaXRzIGNvbm5lY3Rpb24gbWF5IGJlIHNsb3cgb3Igb2ZmbGluZTogY2hlY2sgdGhhdCBpdFxcJ3Mgb24gYW5kIG9ubGluZSwgdGhlbiB0cnkgYWdhaW4uJylcbiAgICB0aGlzLm5hbWUgPSAnUmVtb3RlT3BlblRpbWVvdXQnXG4gIH1cbn1cblxuLyoqIFRoZSBwZXJzb24gY2FuY2VsbGVkIGFuIG9wZW4gaW4gZmxpZ2h0OiBpdCBmaW5kcyBpdHNlbGYgcmVwbGFjZWQgYXQgaXRzIG5leHQgc3RlcCBhbmQgdGhlIHBhZ2UgaXMgbGVmdCBhcyBpdCB3YXMuICovXG5leHBvcnQgZnVuY3Rpb24gY2FuY2VsQWN0aXZhdGlvbiAoKSB7XG4gICsrZ2VuZXJhdGlvblxuICBhY3RpdmF0aW9uU3RhdGUuc3dpdGNoaW5nID0gbnVsbFxufVxuXG4vKipcbiAqIFBvaW50cyBGbHVpZGQgYXQgYSBjbG91ZCBwcmludGVyLiBSZWplY3RzIHdpdGggYFN3aXRjaFN1cGVyc2VkZWRgIHdoZW5cbiAqIGFub3RoZXIgcHJpbnRlciBpcyBvcGVuZWQgYmVmb3JlIHRoaXMgb25lIGlzIG9uLlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gYWN0aXZhdGVDbG91ZFByaW50ZXIgKHByaW50ZXJJZDogc3RyaW5nKSB7XG4gIGNvbnN0IG1pbmUgPSArK2dlbmVyYXRpb25cbiAgY29uc3Qgc3VwZXJzZWRlZCA9ICgpID0+IG1pbmUgIT09IGdlbmVyYXRpb25cbiAgbm90ZVVzZXJPcGVuKHByaW50ZXJJZClcbiAgYWN0aXZhdGlvblN0YXRlLnN3aXRjaGluZyA9IHByaW50ZXJJZFxuICBhY3RpdmF0aW9uU3RhdGUuZXJyb3IgPSBudWxsXG4gIGFjdGl2YXRpb25TdGF0ZS5mYWxsYmFja1VybCA9IG51bGxcbiAgYWN0aXZhdGlvblN0YXRlLnBhaXJpbmcgPSBudWxsXG4gIGZvcmdldEdyYW50ZWRSb2xlKHByaW50ZXJJZClcbiAgYWN0aXZhdGlvblN0YXRlLmFwcHJvdmFsPy5jYW5jZWwoKVxuICBhY3RpdmF0aW9uU3RhdGUuYXBwcm92YWwgPSBudWxsXG4gIG9uQXBwcm92YWxXYXRjaCh3YXRjaCA9PiB7XG4gICAgaWYgKHN1cGVyc2VkZWQoKSkgcmV0dXJuXG4gICAgYWN0aXZhdGlvblN0YXRlLmFwcHJvdmFsID0gd2F0Y2hcbiAgICBhY3RpdmF0aW9uU3RhdGUuYXBwcm92YWxGb3IgPSBwcmludGVySWRcbiAgfSlcbiAgLy8gU2V0IGluc2lkZSBgb3BlbmAsIHNvIHR5cGVkIGhlcmUgcmF0aGVyIHRoYW4gbmFycm93ZWQgdG8gbnVsbC5cbiAgbGV0IHRyYW5zcG9ydCA9IG51bGwgYXMgUHJpbnRlclRyYW5zcG9ydCB8IG51bGxcbiAgY29uc3Qgb3BlbiA9IGFzeW5jICgpID0+IHtcbiAgICB0cnkge1xuICAgICAgLy8gVGhlIHByaW50ZXIgRmx1aWRkIGlzIG9uIHN0YXlzIHVzYWJsZSB3aGlsZSB0aGUgZ3JhbnQgY29tZXMuXG4gICAgICBjb25zdCBib3Jyb3dlZCA9IHRyYW5zcG9ydCA9IGF3YWl0IGJvcnJvd0Nsb3VkUHJpbnRlcihwcmludGVySWQpXG4gICAgICBpZiAoc3VwZXJzZWRlZCgpKSB0aHJvdyBuZXcgU3dpdGNoU3VwZXJzZWRlZCgpXG4gICAgICAvLyBPdmVyIEJsdWV0b290aCwgdGhlIHByaW50ZXIgZGVjaWRlcyBvbiB0aGUgZmlyc3QgcmVxdWVzdCB3aGV0aGVyIGl0XG4gICAgICAvLyBrbm93cyB0aGlzIGtleS4gQXNraW5nIGhlcmUsIGFoZWFkIG9mIHRoZSBwYWdlJ3Mgb3duIGxvYWQsIGxldHMgdGhhdFxuICAgICAgLy8gcmVmdXNhbCBhcnJpdmUgYXMgaXRzZWxmLlxuICAgICAgaWYgKHdhbnRzQmx1ZXRvb3RoRm9yKHByaW50ZXJJZCkpIHtcbiAgICAgICAgYXdhaXQgYm9ycm93ZWQuZmV0Y2goJy9zZXJ2ZXIvaW5mbycpXG4gICAgICAgIC8vIEtBTi00MzA5OiBhbiBPcGVuIHByaW50ZXIgYWRtaXR0ZWQgdGhpcyBicm93c2VyIGFzIGFuIE9wZXJhdG9yIGd1ZXN0LiBBbiBhY2NvdW50J3Mgb3duIHByaW50ZXIgaGFzIGl0cyByb2xlIGZyb20gdGhlIGNvbnNvbGUuXG4gICAgICAgIGlmICghY2xvdWRTdGF0ZS5wcmludGVycy5zb21lKHAgPT4gcC5pZCA9PT0gcHJpbnRlcklkKSkgYXdhaXQgcmVhZEdyYW50ZWRSb2xlKHByaW50ZXJJZCwgcGF0aCA9PiBib3Jyb3dlZC5mZXRjaChwYXRoKSwgeyBhZG1pdHRlZDogKCkgPT4gY2FycmllZEJ5Qmx1ZXRvb3RoKHByaW50ZXJJZCkgfSlcbiAgICAgICAgZWxzZSBmb3JnZXRHcmFudGVkUm9sZShwcmludGVySWQpXG4gICAgICB9XG4gICAgICBpZiAoc3VwZXJzZWRlZCgpKSB0aHJvdyBuZXcgU3dpdGNoU3VwZXJzZWRlZCgpXG4gICAgICBhd2FpdCBvbmVBdEFUaW1lKG1pbmUsIGFzeW5jICgpID0+IHtcbiAgICAgICAgVnVlLiRzb2NrZXQ/LnJlbGVhc2VUcmFuc3BvcnRTb2NrZXQodHJ1ZSlcbiAgICAgICAgYXdhaXQgcmVsZWFzZUN1cnJlbnQocHJpbnRlcklkKVxuICAgICAgICBpZiAoc3VwZXJzZWRlZCgpKSB0aHJvdyBuZXcgU3dpdGNoU3VwZXJzZWRlZCgpXG4gICAgICAgIGNvbnN0IHJlbGVhc2UgPSBiaW5kSHR0cENsaWVudFRvUHJpbnRlclRyYW5zcG9ydChWdWUuJGh0dHBDbGllbnQsIGJvcnJvd2VkKVxuICAgICAgICBjdXJyZW50ID0geyBwcmludGVySWQsIHRyYW5zcG9ydDogYm9ycm93ZWQsIHJlbGVhc2UgfVxuICAgICAgICBzZXRBY3RpdmVDbG91ZFByaW50ZXIocHJpbnRlcklkKVxuXG4gICAgICAgIGNvbnN0IGluc3RhbmNlOiBJbnN0YW5jZUNvbmZpZyA9IHtcbiAgICAgICAgICBuYW1lOiBwcmludGVyTmFtZShwcmludGVySWQpLFxuICAgICAgICAgIGFwaVVybDogTUFOQUdFRF9BUElfVVJMLFxuICAgICAgICAgIHNvY2tldFVybDogTUFOQUdFRF9TT0NLRVRfVVJMLFxuICAgICAgICAgIGFjdGl2ZTogdHJ1ZVxuICAgICAgICB9XG4gICAgICAgIGF3YWl0IGFwcEluaXQoaW5zdGFuY2UsIHN0b3JlLnN0YXRlLmNvbmZpZy5ob3N0Q29uZmlnLCB7IGlzQ3VycmVudDogKCkgPT4gIXN1cGVyc2VkZWQoKSB9KVxuICAgICAgICBpZiAoc3VwZXJzZWRlZCgpKSB0aHJvdyBuZXcgU3dpdGNoU3VwZXJzZWRlZCgpXG5cbiAgICAgICAgY29uc3Qgc29ja2V0ID0gYXdhaXQgYm9ycm93ZWQub3BlbldlYlNvY2tldCgnL3dlYnNvY2tldCcpXG4gICAgICAgIGlmIChzdXBlcnNlZGVkKCkpIHtcbiAgICAgICAgICBzb2NrZXQuY2xvc2UoKVxuICAgICAgICAgIHRocm93IG5ldyBTd2l0Y2hTdXBlcnNlZGVkKClcbiAgICAgICAgfVxuICAgICAgICBWdWUuJHNvY2tldC5hZG9wdFRyYW5zcG9ydFNvY2tldChzb2NrZXQsIGFzeW5jICgpID0+IHtcbiAgICAgICAgICBjb25zdCByZW9wZW5lZCA9IGF3YWl0IGJvcnJvd2VkLm9wZW5XZWJTb2NrZXQoJy93ZWJzb2NrZXQnKVxuICAgICAgICAgIC8vIEEgZ3JhbnQgdGhhdCBuZXZlciBjYW1lIChldmVyeSByZWFkIGZhaWxlZCkgaXMgYXNrZWQgZm9yIGFnYWluIG9uY2UgdGhlIHByaW50ZXIgaXMgYmFjay5cbiAgICAgICAgICBpZiAod2FudHNCbHVldG9vdGhGb3IocHJpbnRlcklkKSAmJiAhZ3JhbnRlZFJvbGVGb3IocHJpbnRlcklkKSAmJiAhY2xvdWRTdGF0ZS5wcmludGVycy5zb21lKHAgPT4gcC5pZCA9PT0gcHJpbnRlcklkKSAmJiAhc3VwZXJzZWRlZCgpKSB7XG4gICAgICAgICAgICByZWFkR3JhbnRlZFJvbGUocHJpbnRlcklkLCBwYXRoID0+IGJvcnJvd2VkLmZldGNoKHBhdGgpLCB7IGtlZXA6IHRydWUsIGFkbWl0dGVkOiAoKSA9PiBjYXJyaWVkQnlCbHVldG9vdGgocHJpbnRlcklkKSB9KS5jYXRjaCgoKSA9PiB7fSlcbiAgICAgICAgICB9XG4gICAgICAgICAgcmV0dXJuIHJlb3BlbmVkXG4gICAgICAgIH0pXG4gICAgICB9KVxuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAvLyBSZXBsYWNlZCBiZWZvcmUgaXQgd2FzIGJvdW5kOiBub3RoaW5nIGVsc2Ugd2lsbCBjbG9zZSBpdC5cbiAgICAgIGlmICh0cmFuc3BvcnQgJiYgY3VycmVudD8udHJhbnNwb3J0ICE9PSB0cmFuc3BvcnQpIHRyYW5zcG9ydC5jbG9zZSgpXG4gICAgICB0aHJvdyBlcnJvclxuICAgIH1cbiAgfVxuICBjb25zdCBvcGVuaW5nID0gb3BlbigpXG4gIC8vIEdpdmVuIHVwIG9uIGJlbG93LCBpdCBtYXkgc3RpbGwgZmFpbCBsYXRlciwgd2l0aCBub2JvZHkgbGlzdGVuaW5nLlxuICBvcGVuaW5nLmNhdGNoKCgpID0+IHt9KVxuICBsZXQgdGltZXI6IFJldHVyblR5cGU8dHlwZW9mIHNldFRpbWVvdXQ+IHwgdW5kZWZpbmVkXG4gIHRyeSB7XG4gICAgYXdhaXQgUHJvbWlzZS5yYWNlKFtcbiAgICAgIG9wZW5pbmcsXG4gICAgICBuZXcgUHJvbWlzZTxuZXZlcj4oKF9yZXNvbHZlLCByZWplY3QpID0+IHtcbiAgICAgICAgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHJlamVjdChuZXcgUmVtb3RlT3BlblRpbWVvdXQocHJpbnRlck5hbWUocHJpbnRlcklkKSwgd2FudHNCbHVldG9vdGhGb3IocHJpbnRlcklkKSkpLCBSRU1PVEVfT1BFTl9USU1FT1VUX01TKVxuICAgICAgfSlcbiAgICBdKVxuICB9IGNhdGNoIChlcnJvcikge1xuICAgIGlmICghc3VwZXJzZWRlZCgpICYmICEoZXJyb3IgaW5zdGFuY2VvZiBTd2l0Y2hTdXBlcnNlZGVkKSkge1xuICAgICAgLy8gVGhlIHJlbGF5IGRpZCBub3Qgd29yayBmb3IgdGhpcyBwcmludGVyOiBhdXRvIG1vZGUgc3RheXMgb2ZmIGl0IGZvciBhIHdoaWxlIChhIHJlZnVzYWwgc2F5cyBub3RoaW5nIGFib3V0IGEgcm91dGUpLlxuICAgICAgaWYgKCF3YW50c0JsdWV0b290aEZvcihwcmludGVySWQpICYmICFyZXF1ZXN0UmVmdXNlZChlcnJvcikpIG5vdGVSZWxheUxvc3QocHJpbnRlcklkKVxuICAgICAgY29uc3QgcmVmdXNhbCA9IHdhbnRzQmx1ZXRvb3RoRm9yKHByaW50ZXJJZCkgPyBwYWlyYWJsZVJlZnVzYWwoZXJyb3IpIDogbnVsbFxuICAgICAgYWN0aXZhdGlvblN0YXRlLmVycm9yID0gcmVmdXNhbCA/IG5vdFBhaXJlZE1lc3NhZ2UocmVmdXNhbCkgOiAoZXJyb3IgYXMgRXJyb3IpLm1lc3NhZ2VcbiAgICAgIGFjdGl2YXRpb25TdGF0ZS5wYWlyaW5nID0gcmVmdXNhbCAmJiBwYW5lbENvZGVQYWlyaW5nKCkgPyBwcmludGVySWQgOiBudWxsXG4gICAgICAvLyBUaW1lZCBvdXQgYmVmb3JlIHRoaXMgcHJpbnRlciB3YXMgYm91bmQ6IHRoZSBvbmUgRmx1aWRkIGlzIG9uIHN0YXlzLlxuICAgICAgY29uc3QgYm91bmQgPSAhKGVycm9yIGluc3RhbmNlb2YgUmVtb3RlT3BlblRpbWVvdXQpIHx8ICghIXRyYW5zcG9ydCAmJiBjdXJyZW50Py50cmFuc3BvcnQgPT09IHRyYW5zcG9ydClcbiAgICAgIGlmIChib3VuZCkge1xuICAgICAgICBzZXRBY3RpdmVDbG91ZFByaW50ZXIobnVsbClcbiAgICAgICAgYXdhaXQgcmVsZWFzZUN1cnJlbnQocHJpbnRlcklkKVxuICAgICAgfVxuICAgICAgaWYgKGVycm9yIGluc3RhbmNlb2YgUmVtb3RlT3BlblRpbWVvdXQpIHtcbiAgICAgICAgdHJhbnNwb3J0Py5jbG9zZSgpXG4gICAgICAgIC8vIFRyeWluZyBhZ2FpbiBtdXN0IGRpYWwgYWZyZXNoLCBub3QgYm9ycm93IHRoZSBzdGFsbGVkIGNvbm5lY3Rpb24uXG4gICAgICAgIGRyb3BDbG91ZENvbm5lY3Rpb24ocHJpbnRlcklkKVxuICAgICAgICBhY3RpdmF0aW9uU3RhdGUuc3dpdGNoaW5nID0gbnVsbFxuICAgICAgICAvLyBUaGUgb3BlbiBzdGlsbCB3YWl0cyBvbiBJcm9oOiBhdCBpdHMgbmV4dCBzdGVwIGl0IGZpbmRzIGl0IHdhcyByZXBsYWNlZC5cbiAgICAgICAgKytnZW5lcmF0aW9uXG4gICAgICB9XG4gICAgfVxuICAgIHRocm93IGVycm9yXG4gIH0gZmluYWxseSB7XG4gICAgY2xlYXJUaW1lb3V0KHRpbWVyKVxuICAgIGlmICghc3VwZXJzZWRlZCgpKSBhY3RpdmF0aW9uU3RhdGUuc3dpdGNoaW5nID0gbnVsbFxuICB9XG59XG5cbmZ1bmN0aW9uIGhvc3RPZiAoYXBpVXJsOiBzdHJpbmcpOiBzdHJpbmcge1xuICB0cnkge1xuICAgIHJldHVybiBuZXcgVVJMKGFwaVVybCkuaG9zdG5hbWVcbiAgfSBjYXRjaCB7XG4gICAgcmV0dXJuIGFwaVVybFxuICB9XG59XG5cbi8qKlxuICogSG93IGxvbmcgb3BlbmluZyBhIHByaW50ZXIgb24gdGhlIGxvY2FsIG5ldHdvcmsgbWF5IHRha2UuIE1vb25yYWtlcidzXG4gKiBzdGFydHVwIHJlcXVlc3RzIGhhdmUgdGhlaXIgb3duIGxpbWl0LCBidXQgbG9hZGluZyB0aGUgcHJpbnRlciBhZnRlciB0aGVtXG4gKiBkb2VzIG5vdCwgYW5kIGEgcHJpbnRlciB3aG9zZSBLbGlwcGVyIGhhZCBqdXN0IHJlc3RhcnRlZCBsZWZ0IHRoZSByb3cgb25cbiAqIFwiT3BlbmluZ1wiIHdpdGggZXZlcnkgbGF0ZXIgY2xpY2sgaWdub3JlZCAoS0FOLTEyNzkpLlxuICovXG5leHBvcnQgY29uc3QgTE9DQUxfT1BFTl9USU1FT1VUX01TID0gNDVfMDAwXG5cbi8qKlxuICogUG9pbnRzIEZsdWlkZCBiYWNrIGF0IGEgcHJpbnRlciBvbiB0aGUgbG9jYWwgbmV0d29yay5cbiAqXG4gKiBSZXNvbHZlcyB0cnVlIG9uY2UgTW9vbnJha2VyIGFuc3dlcmVkLCBpbmNsdWRpbmcgd2hlbiBpdCB3YW50cyBhIHBhc3N3b3JkLFxuICogc28gdGhlIGNhbGxlciBjYW4gc2hvdyB0aGUgZGFzaGJvYXJkLiBGYWxzZSBsZWF2ZXMgdGhlIHJlYXNvbiBpblxuICogYGFjdGl2YXRpb25TdGF0ZS5lcnJvcmAuIFdoZXJlIHRoaXMgcGFnZSBtYXkgbm90IHJlYWNoIHRoZSBwcmludGVyIGF0IGFsbCxcbiAqIEZsdWlkZCBzdGF5cyBvbiB0aGUgcHJpbnRlciBpdCBoYWQsIG5vdGhpbmcgaXMgc2F2ZWQsIGFuZFxuICogYGFjdGl2YXRpb25TdGF0ZS5mYWxsYmFja1VybGAgaXMgdGhlIHByaW50ZXIncyBvd24gcGFnZSwgd2hpY2ggd29ya3MgaW4gYW55XG4gKiBicm93c2VyLiBGYWxzZSB3aXRoIG5vIHJlYXNvbjogYW5vdGhlciBwcmludGVyIHdhcyBvcGVuZWQgbWVhbndoaWxlLlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gYWN0aXZhdGVMb2NhbFByaW50ZXIgKGluc3RhbmNlOiBJbnN0YW5jZUNvbmZpZywgcHJpbnRlcklkPzogc3RyaW5nIHwgbnVsbCk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICBjb25zdCBtaW5lID0gKytnZW5lcmF0aW9uXG4gIG5vdGVVc2VyT3BlbihwcmludGVySWQsIGBhZGRyZXNzOiR7aW5zdGFuY2UuYXBpVXJsfWApXG4gIGxldCB0aW1lcjogUmV0dXJuVHlwZTx0eXBlb2Ygc2V0VGltZW91dD4gfCB1bmRlZmluZWRcbiAgY29uc3QgdGltZWRPdXQgPSBuZXcgUHJvbWlzZTxmYWxzZT4ocmVzb2x2ZSA9PiB7XG4gICAgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGlmIChtaW5lID09PSBnZW5lcmF0aW9uKSB7XG4gICAgICAgIGFjdGl2YXRpb25TdGF0ZS5lcnJvciA9IGAke2luc3RhbmNlLm5hbWUgfHwgaW5zdGFuY2UuYXBpVXJsfSBkaWRuJ3Qgb3BlbiB3aXRoaW4gJHtMT0NBTF9PUEVOX1RJTUVPVVRfTVMgLyAxMDAwfSBzZWNvbmRzLiBgICtcbiAgICAgICAgICAnVGhlIHByaW50ZXIgbWF5IGJlIHJlc3RhcnRpbmc6IHdhaXQgYSBtb21lbnQsIHRoZW4gdHJ5IGFnYWluLidcbiAgICAgICAgLy8gVGhlIG9wZW4gc3RpbGwgd2FpdHMgb24gdGhlIHByaW50ZXI6IGF0IGl0cyBuZXh0IHN0ZXAgaXQgZmluZHMgaXQgd2FzIHJlcGxhY2VkLlxuICAgICAgICArK2dlbmVyYXRpb25cbiAgICAgIH1cbiAgICAgIHJlc29sdmUoZmFsc2UpXG4gICAgfSwgTE9DQUxfT1BFTl9USU1FT1VUX01TKVxuICB9KVxuICB0cnkge1xuICAgIHJldHVybiBhd2FpdCBQcm9taXNlLnJhY2UoW29wZW5Mb2NhbFByaW50ZXIoaW5zdGFuY2UsIG1pbmUpLCB0aW1lZE91dF0pXG4gIH0gZmluYWxseSB7XG4gICAgY2xlYXJUaW1lb3V0KHRpbWVyKVxuICB9XG59XG5cbmFzeW5jIGZ1bmN0aW9uIG9wZW5Mb2NhbFByaW50ZXIgKGluc3RhbmNlOiBJbnN0YW5jZUNvbmZpZywgbWluZTogbnVtYmVyKTogUHJvbWlzZTxib29sZWFuPiB7XG4gIGNvbnN0IHN1cGVyc2VkZWQgPSAoKSA9PiBtaW5lICE9PSBnZW5lcmF0aW9uXG4gIC8vIEEgY2xvdWQgc3dpdGNoIHRoaXMgb25lIHJlcGxhY2VzIG5vIGxvbmdlciBzYXlzIGl0IGlzIG9wZW5pbmcuXG4gIGFjdGl2YXRpb25TdGF0ZS5zd2l0Y2hpbmcgPSBudWxsXG4gIGFjdGl2YXRpb25TdGF0ZS5lcnJvciA9IG51bGxcbiAgYWN0aXZhdGlvblN0YXRlLmZhbGxiYWNrVXJsID0gbnVsbFxuICBjb25zdCBuYW1lID0gaW5zdGFuY2UubmFtZSB8fCBpbnN0YW5jZS5hcGlVcmxcbiAgdHJ5IHtcbiAgICBjb25zdCByZWFjaCA9IGF3YWl0IHBhZ2VSZWFjaChpbnN0YW5jZS5hcGlVcmwpXG4gICAgaWYgKHJlYWNoICE9PSAncmVhY2hlZCcpIHtcbiAgICAgIGlmIChzdXBlcnNlZGVkKCkpIHRocm93IG5ldyBTd2l0Y2hTdXBlcnNlZGVkKClcbiAgICAgIGNvbnN0IGhvc3QgPSBob3N0T2YoaW5zdGFuY2UuYXBpVXJsKVxuICAgICAgLy8gVGhlIHByaW50ZXIncyBvd24gcGFnZSBpcyBvZmZlcmVkIG9ubHkgd2hlcmUgaXQgd291bGQgb3BlbjogdGhlXG4gICAgICAvLyBicm93c2VyIGJsb2NrZWQgdGhpcyBwYWdlLCBhbmQgdGhlIGFkZHJlc3MgaXMgb25lIG9uIHRoaXMgbmV0d29yay5cbiAgICAgIC8vIEFuIGFkZHJlc3MgdGhhdCB3ZW50IHVuYW5zd2VyZWQsIG9yIHRoZSBwcmludGVyJ3Mgb3duIGhvdHNwb3QsIHdvdWxkXG4gICAgICAvLyBub3QgbG9hZCB0aGVyZSBlaXRoZXIuXG4gICAgICBpZiAocmVhY2ggPT09ICdzaWxlbnQnKSB7XG4gICAgICAgIGFjdGl2YXRpb25TdGF0ZS5lcnJvciA9IGAke25hbWV9IGlzbid0IGFuc3dlcmluZyBhdCAke2hvc3R9LiBDaGVjayB0aGF0IGl0J3Mgb24sIG9yIHNlYXJjaCBhZ2FpbjogaXQgbWF5IGhhdmUgYSBuZXcgYWRkcmVzcy5gXG4gICAgICB9IGVsc2UgaWYgKGlzT3duSG90c3BvdChob3N0KSkge1xuICAgICAgICBhY3RpdmF0aW9uU3RhdGUuZXJyb3IgPSBgJHtob3N0fSBpcyAke25hbWV9J3Mgb3duIGhvdHNwb3QsIHdoaWNoIG9ubHkgYSBkZXZpY2Ugam9pbmVkIHRvIGl0IGNhbiByZWFjaC4gU2VhcmNoIGFnYWluIHRvIGZpbmQgaXQgb24geW91ciBuZXR3b3JrLmBcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGFjdGl2YXRpb25TdGF0ZS5lcnJvciA9IHJlYWNoID09PSAnYXNraW5nJ1xuICAgICAgICAgID8gYExldCAke2xvY2F0aW9uLmhvc3R9IGxvb2sgZm9yIGRldmljZXMgb24geW91ciBsb2NhbCBuZXR3b3JrIHdoZW4gdGhlIGJyb3dzZXIgYXNrcywgdGhlbiBvcGVuICR7bmFtZX0gYWdhaW4uYFxuICAgICAgICAgIDogYFRoaXMgYnJvd3NlciBkb2VzIG5vdCBsZXQgJHtsb2NhdGlvbi5ob3N0fSByZWFjaCAke25hbWV9IG9uIHlvdXIgbmV0d29yay5gXG4gICAgICB9XG4gICAgICByZXR1cm4gZmFsc2VcbiAgICB9XG4gICAgcmV0dXJuIGF3YWl0IG9uZUF0QVRpbWUobWluZSwgYXN5bmMgKCkgPT4ge1xuICAgICAgYXdhaXQgcmVsZWFzZUN1cnJlbnQoKVxuICAgICAgaWYgKHN1cGVyc2VkZWQoKSkgdGhyb3cgbmV3IFN3aXRjaFN1cGVyc2VkZWQoKVxuICAgICAgc2V0QWN0aXZlQ2xvdWRQcmludGVyKG51bGwpXG4gICAgICBmb3JnZXRNYW5hZ2VkSW5zdGFuY2UoKVxuICAgICAgVnVlLiRzb2NrZXQ/LmNsb3NlKClcbiAgICAgIGNvbnN0IGNvbmZpZyA9IGF3YWl0IGFwcEluaXQoaW5zdGFuY2UsIHN0b3JlLnN0YXRlLmNvbmZpZy5ob3N0Q29uZmlnLCB7IGlzQ3VycmVudDogKCkgPT4gIXN1cGVyc2VkZWQoKSB9KVxuICAgICAgLy8gUmVwbGFjZWQgd2hpbGUgaXQgbG9hZGVkOiB0aGUgbmV4dCBzd2l0Y2ggY29ubmVjdHMgaXRzIG93biBwcmludGVyLlxuICAgICAgaWYgKHN1cGVyc2VkZWQoKSkgdGhyb3cgbmV3IFN3aXRjaFN1cGVyc2VkZWQoKVxuICAgICAgaWYgKGNvbmZpZy5hcGlDb25maWcuc29ja2V0VXJsICYmIGNvbmZpZy5hcGlDb25uZWN0ZWQgJiYgY29uZmlnLmFwaUF1dGhlbnRpY2F0ZWQpIHtcbiAgICAgICAgVnVlLiRzb2NrZXQuY29ubmVjdChjb25maWcuYXBpQ29uZmlnLnNvY2tldFVybClcbiAgICAgIH1cbiAgICAgIGNvbnN0IGNvbm5lY3RlZCA9IGNvbmZpZy5hcGlDb25uZWN0ZWQgPT09IHRydWVcbiAgICAgIGlmICghY29ubmVjdGVkKSBhY3RpdmF0aW9uU3RhdGUuZXJyb3IgPSBgQ291bGQgbm90IGNvbm5lY3QgdG8gJHtuYW1lfS5gXG4gICAgICByZXR1cm4gY29ubmVjdGVkXG4gICAgfSlcbiAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICBpZiAoZXJyb3IgaW5zdGFuY2VvZiBTd2l0Y2hTdXBlcnNlZGVkKSByZXR1cm4gZmFsc2VcbiAgICB0aHJvdyBlcnJvclxuICB9XG59XG5cbi8qKlxuICogUmVtb3ZlcyB0aGUgcGxhY2Vob2xkZXIgaW5zdGFuY2UgRmx1aWRkIHJlY29yZHMgd2hpbGUgYSBjbG91ZCBwcmludGVyIGlzXG4gKiBzZWxlY3RlZCwgYW5kIG1ha2VzIGEgcmVhbCBpbnN0YW5jZSB0aGUgYWN0aXZlIG9uZSBhZ2Fpbi5cbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGZvcmdldE1hbmFnZWRJbnN0YW5jZSAoKSB7XG4gIHRyeSB7XG4gICAgY29uc3Qga2V5ID0gR2xvYmFscy5MT0NBTF9JTlNUQU5DRVNfU1RPUkFHRV9LRVlcbiAgICBjb25zdCByYXcgPSBsb2NhbFN0b3JhZ2UuZ2V0SXRlbShrZXkpXG4gICAgaWYgKCFyYXcpIHJldHVyblxuICAgIGNvbnN0IGluc3RhbmNlczogSW5zdGFuY2VDb25maWdbXSA9IEpTT04ucGFyc2UocmF3KVxuICAgIGNvbnN0IGtlcHQgPSBpbnN0YW5jZXMuZmlsdGVyKGkgPT4gaS5hcGlVcmwgIT09IE1BTkFHRURfQVBJX1VSTClcbiAgICBpZiAoa2VwdC5sZW5ndGggPT09IGluc3RhbmNlcy5sZW5ndGgpIHJldHVyblxuICAgIGlmIChrZXB0Lmxlbmd0aCAmJiAha2VwdC5zb21lKGkgPT4gaS5hY3RpdmUpKSBrZXB0WzBdLmFjdGl2ZSA9IHRydWVcbiAgICBpZiAoa2VwdC5sZW5ndGgpIGxvY2FsU3RvcmFnZS5zZXRJdGVtKGtleSwgSlNPTi5zdHJpbmdpZnkoa2VwdCkpXG4gICAgZWxzZSBsb2NhbFN0b3JhZ2UucmVtb3ZlSXRlbShrZXkpXG4gIH0gY2F0Y2ggeyAvKiBubyBzdG9yYWdlLCBvciBub3Qgb3VycyB0byBwYXJzZSAqLyB9XG59XG5cbi8qKiBXaGV0aGVyIEZsdWlkZCBpcyBzaG93aW5nIGEgY2xvdWQgcHJpbnRlciBub3cuICovXG5leHBvcnQgZnVuY3Rpb24gaXNDbG91ZEFjdGl2ZSAoKTogYm9vbGVhbiB7XG4gIHJldHVybiBjdXJyZW50ICE9PSBudWxsICYmIGNsb3VkU3RhdGUuYWN0aXZlUHJpbnRlcklkICE9PSBudWxsXG59XG4iXSwibWFwcGluZ3MiOiJBQVNBLE9BQU8sU0FBUztBQUNoQixPQUFPLFdBQVc7QUFDbEIsU0FBUyxlQUFlO0FBRXhCLFNBQVMsZUFBZTtBQUN4QixTQUFTLHdDQUF3QztBQUNqRCxlQUFzQztBQUN0QyxTQUFTLG9CQUFvQixZQUFZLHFCQUFxQixhQUFhLDZCQUE2QjtBQUN4RyxTQUFTLGlCQUFpQiwwQkFBMEI7QUFDcEQsU0FBUyxlQUFlLG9CQUFvQjtBQUM1QyxTQUFTLHNCQUFzQjtBQUMvQixTQUFTLGNBQWMsaUJBQWlCO0FBQ3hDLFNBQVMsbUJBQW1CLGdCQUFnQix1QkFBdUI7QUFDbkUsU0FBUywwQkFBMEI7QUFDbkMsU0FBUyxzQkFBc0IsdUJBQXVCLHlCQUF5QjtBQUMvRSxTQUFTLHVCQUE2QztBQUN0RCxTQUFTLHVCQUEyQztBQUVwRCxTQUFTLGlCQUFpQjtBQUVuQixhQUFNLGtCQUFrQixJQUFJLFdBQVc7QUFBQSxFQUM1QyxXQUFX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