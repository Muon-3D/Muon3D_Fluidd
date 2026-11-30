import Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import { SocketActions } from "/src/api/socketActions.ts";
import { httpClientActions } from "/src/api/httpClientActions.ts";
import {
  DEFAULT_LIGHT,
  LedModeBackend,
  MAX_FAVOURITES,
  MAX_SAVED_PRESETS,
  PRESET_NAME_MAX,
  createLatestWriter,
  cleanFavourites,
  effectFor,
  newPresetId,
  patchLight,
  presetBoxes,
  presetState
} from "/src/services/control/lights.ts";
export const moonrakerTransport = {
  // A refused script resolves to undefined (the socket reports the error itself): that is a refusal here.
  gcode: async (script) => {
    const answer = await SocketActions.printerGcodeScript(script);
    if (answer === void 0) throw new Error("The printer did not take the script");
  },
  dbRead: async (namespace) => {
    const response = await httpClientActions.serverDatabaseItemGet(namespace);
    const value = response.data?.result?.value;
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  },
  dbWrite: (namespace, key, value) => httpClientActions.serverDatabaseItemPost(namespace, key, value)
};
export const SETTLE_MS = 2500;
export const CHANGE_REFUSED = "The printer refused that change.";
export const SAVE_REFUSED = "The printer refused that save. It may not let this account keep presets.";
export const SAVE_UNREACHED = "Could not save. Check the printer is reachable and try again.";
export const saveFailure = (error) => error?.response ? SAVE_REFUSED : SAVE_UNREACHED;
export class LightsStore {
  state = Vue.observable({
    pending: null,
    resume: "solid",
    library: null,
    libraryState: "idle",
    /** What the last failed save said, for the screen to show. */
    error: ""
  });
  backend;
  writer;
  settleTimer = null;
  loading = null;
  /** Writes that left for the printer, for tests and the API card. */
  sent = 0;
  constructor(backend, writer) {
    this.backend = backend;
    this.writer = writer ?? createLatestWriter((state) => this.send(state), backend.capabilities.writesPerSecond);
  }
  /** One setting to the printer. A refusal (or a throw) is caught here: the screen says so and goes back to what the printer reports. */
  send(state) {
    this.sent++;
    const refused = () => {
      this.state.error = CHANGE_REFUSED;
      this.clearPending();
    };
    try {
      Promise.resolve(this.backend.apply(state)).catch(refused);
    } catch {
      refused();
    }
  }
  /** What this printer's lights can do, from its own report. */
  capsFor(printer) {
    return this.backend.capabilitiesFor(printer);
  }
  /** What the lights are: the change in flight, else what the printer reports. null: this printer has no lights to set. */
  current(printer) {
    return this.state.pending ?? this.backend.read(printer, this.state.resume);
  }
  /** The printer reported: drop the change in flight once it shows, and remember the effect to come back to after Off. */
  observe(printer) {
    const reported = this.backend.read(printer, this.state.resume);
    if (!reported) return;
    if (reported.on && reported.effect !== this.state.resume) this.state.resume = reported.effect;
    const pending = this.state.pending;
    if (pending && this.backend.describe(pending) === this.backend.describe(reported)) this.clearPending();
  }
  clearPending() {
    this.state.pending = null;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
  }
  /** Changes the lights: at once on screen, and to the printer at no more than three a second, the latest winning. */
  set(printer, patch) {
    this.backend.read(printer, this.state.resume);
    const base = this.current(printer) ?? DEFAULT_LIGHT;
    const next = patchLight(base, patch, this.backend.capabilities);
    this.state.error = "";
    this.state.pending = next;
    if (next.on) this.state.resume = next.effect;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.clearPending(), SETTLE_MS);
    this.writer.push(next);
  }
  /** On, with the effect it had before Off. */
  setOn(printer, on) {
    this.set(printer, on ? { on: true, effect: effectFor(this.backend.capabilities, this.state.resume).id } : { on: false });
  }
  // ---- the library -----------------------------------------------------------
  ensureLibrary() {
    if (this.state.libraryState === "ready") return Promise.resolve();
    if (this.loading) return this.loading;
    this.state.libraryState = "loading";
    this.loading = this.backend.loadLibrary().then((library) => {
      this.state.library = library;
      this.state.libraryState = "ready";
    }, () => {
      this.state.library = { presets: [], favourites: [] };
      this.state.libraryState = "failed";
    }).finally(() => {
      this.loading = null;
    });
    return this.loading;
  }
  get presets() {
    return this.state.library?.presets ?? [];
  }
  get favourites() {
    return this.state.library?.favourites ?? [];
  }
  get boxes() {
    return presetBoxes(this.presets, this.state.library ? this.favourites : void 0);
  }
  applyPreset(printer, preset) {
    this.set(printer, presetState(preset, this.current(printer) ?? DEFAULT_LIGHT, this.backend.capabilities));
  }
  /** The preset the lights match now, for the ring on its box. */
  matching(state) {
    if (!state?.on) return null;
    const caps = this.backend.capabilities;
    const colours = (s) => s.colors.slice(0, Math.max(1, effectFor(caps, s.effect).colours)).join(",");
    const sat = (s) => s.saturation ?? 100;
    return this.presets.find((p) => p.effect === state.effect && colours(p) === colours(state) && sat(p) === sat(state))?.id ?? null;
  }
  /** Saves the lights as a preset (its effect and colours), and stars it when there is room. Resolves to the preset, or null when it could not be saved. */
  async savePreset(printer, name) {
    const state = this.current(printer);
    await this.ensureLibrary();
    const library = this.state.library;
    if (!state || !library) return null;
    const saved = library.presets.filter((p) => !p.builtin);
    if (saved.length >= MAX_SAVED_PRESETS) {
      this.state.error = `You can keep ${MAX_SAVED_PRESETS} presets of your own. Delete one first.`;
      return null;
    }
    const info = effectFor(this.backend.capabilities, state.effect);
    const preset = {
      id: newPresetId(library.presets),
      name: name.trim().slice(0, PRESET_NAME_MAX) || `Custom ${saved.length + 1}`,
      effect: info.id,
      colors: state.colors.slice(0, Math.max(1, info.colours)),
      ...state.saturation !== void 0 && state.saturation < 100 ? { saturation: state.saturation } : {}
    };
    const presets = [...library.presets, preset];
    const favourites = library.favourites.length < MAX_FAVOURITES ? [...library.favourites, preset.id] : library.favourites;
    const before = this.state.library;
    this.state.library = { presets, favourites };
    this.state.error = "";
    try {
      await this.backend.saveLibrary(presets, favourites);
    } catch (error) {
      this.state.library = before;
      this.state.error = saveFailure(error);
      return null;
    }
    return preset;
  }
  /** Keeps the list of favourites a person chose in More. */
  async setFavourites(ids) {
    const library = this.state.library;
    if (!library) return false;
    const clean = cleanFavourites(ids, library.presets);
    const before = library;
    this.state.library = { ...library, favourites: clean };
    this.state.error = "";
    try {
      await this.backend.saveLibrary(library.presets, clean);
      return true;
    } catch (error) {
      this.state.library = before;
      this.state.error = saveFailure(error);
      return false;
    }
  }
  /** Drops what is in flight (leaving a page, a test). */
  reset() {
    this.writer.cancel();
    this.clearPending();
    this.state.library = null;
    this.state.libraryState = "idle";
    this.state.resume = "solid";
    this.state.error = "";
    this.loading = null;
    this.sent = 0;
  }
}
export const lightsStore = new LightsStore(new LedModeBackend(moonrakerTransport));

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImxpZ2h0cy1zdG9yZS50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgVnVlIGZyb20gJ3Z1ZSdcbmltcG9ydCB7IFNvY2tldEFjdGlvbnMgfSBmcm9tICdAL2FwaS9zb2NrZXRBY3Rpb25zJ1xuaW1wb3J0IHsgaHR0cENsaWVudEFjdGlvbnMgfSBmcm9tICdAL2FwaS9odHRwQ2xpZW50QWN0aW9ucydcbmltcG9ydCB7XG4gIERFRkFVTFRfTElHSFQsXG4gIExlZE1vZGVCYWNrZW5kLFxuICBNQVhfRkFWT1VSSVRFUyxcbiAgTUFYX1NBVkVEX1BSRVNFVFMsXG4gIFBSRVNFVF9OQU1FX01BWCxcbiAgY3JlYXRlTGF0ZXN0V3JpdGVyLFxuICBjbGVhbkZhdm91cml0ZXMsXG4gIGVmZmVjdEZvcixcbiAgbmV3UHJlc2V0SWQsXG4gIHBhdGNoTGlnaHQsXG4gIHByZXNldEJveGVzLFxuICBwcmVzZXRTdGF0ZSxcbiAgdHlwZSBFZmZlY3RJZCxcbiAgdHlwZSBMYXRlc3RXcml0ZXIsXG4gIHR5cGUgTGlnaHRQcmVzZXQsXG4gIHR5cGUgTGlnaHRTdGF0ZSxcbiAgdHlwZSBMaWdodHNCYWNrZW5kLFxuICB0eXBlIExpZ2h0c0xpYnJhcnksXG4gIHR5cGUgTGlnaHRzVHJhbnNwb3J0LFxuICB0eXBlIFByZXNldEJveFxufSBmcm9tICcuL2xpZ2h0cydcblxuLyoqIFRvZGF5J3MgSS9POiBHLWNvZGUgb3ZlciB0aGUgcHJpbnRlcidzIHNvY2tldCAobm90IGVjaG9lZCB0byB0aGUgY29uc29sZSksIHRoZSBsaWJyYXJ5IG92ZXIgTW9vbnJha2VyJ3MgSFRUUCBkYXRhYmFzZS4gKi9cbmV4cG9ydCBjb25zdCBtb29ucmFrZXJUcmFuc3BvcnQ6IExpZ2h0c1RyYW5zcG9ydCA9IHtcbiAgLy8gQSByZWZ1c2VkIHNjcmlwdCByZXNvbHZlcyB0byB1bmRlZmluZWQgKHRoZSBzb2NrZXQgcmVwb3J0cyB0aGUgZXJyb3IgaXRzZWxmKTogdGhhdCBpcyBhIHJlZnVzYWwgaGVyZS5cbiAgZ2NvZGU6IGFzeW5jIHNjcmlwdCA9PiB7XG4gICAgY29uc3QgYW5zd2VyID0gYXdhaXQgU29ja2V0QWN0aW9ucy5wcmludGVyR2NvZGVTY3JpcHQoc2NyaXB0KVxuICAgIGlmIChhbnN3ZXIgPT09IHVuZGVmaW5lZCkgdGhyb3cgbmV3IEVycm9yKCdUaGUgcHJpbnRlciBkaWQgbm90IHRha2UgdGhlIHNjcmlwdCcpXG4gIH0sXG4gIGRiUmVhZDogYXN5bmMgbmFtZXNwYWNlID0+IHtcbiAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGh0dHBDbGllbnRBY3Rpb25zLnNlcnZlckRhdGFiYXNlSXRlbUdldDxSZWNvcmQ8c3RyaW5nLCB1bmtub3duPj4obmFtZXNwYWNlKVxuICAgIGNvbnN0IHZhbHVlID0gcmVzcG9uc2UuZGF0YT8ucmVzdWx0Py52YWx1ZVxuICAgIHJldHVybiB2YWx1ZSAmJiB0eXBlb2YgdmFsdWUgPT09ICdvYmplY3QnICYmICFBcnJheS5pc0FycmF5KHZhbHVlKSA/IHZhbHVlIDoge31cbiAgfSxcbiAgZGJXcml0ZTogKG5hbWVzcGFjZSwga2V5LCB2YWx1ZSkgPT4gaHR0cENsaWVudEFjdGlvbnMuc2VydmVyRGF0YWJhc2VJdGVtUG9zdChuYW1lc3BhY2UsIGtleSwgdmFsdWUpXG59XG5cbi8qKiBIb3cgbG9uZyBhIGNoYW5nZSB3YWl0cyBmb3IgdGhlIHByaW50ZXIgdG8gcmVwb3J0IGl0IGJlZm9yZSB0aGUgc2NyZWVuIGdvZXMgYmFjayB0byB3aGF0IHRoZSBwcmludGVyIHNheXMuICovXG5leHBvcnQgY29uc3QgU0VUVExFX01TID0gMjUwMFxuXG5leHBvcnQgY29uc3QgQ0hBTkdFX1JFRlVTRUQgPSAnVGhlIHByaW50ZXIgcmVmdXNlZCB0aGF0IGNoYW5nZS4nXG5leHBvcnQgY29uc3QgU0FWRV9SRUZVU0VEID0gJ1RoZSBwcmludGVyIHJlZnVzZWQgdGhhdCBzYXZlLiBJdCBtYXkgbm90IGxldCB0aGlzIGFjY291bnQga2VlcCBwcmVzZXRzLidcbmV4cG9ydCBjb25zdCBTQVZFX1VOUkVBQ0hFRCA9ICdDb3VsZCBub3Qgc2F2ZS4gQ2hlY2sgdGhlIHByaW50ZXIgaXMgcmVhY2hhYmxlIGFuZCB0cnkgYWdhaW4uJ1xuXG4vKiogQSByZWZ1c2FsIGlzIGFuIGFuc3dlciAoYSBzdGF0dXMgb3IgYW4gZXJyb3IgZnJvbSB0aGUgcHJpbnRlcik7IGFueXRoaW5nIGVsc2UgbmV2ZXIgZ290IHRoZXJlLiAqL1xuZXhwb3J0IGNvbnN0IHNhdmVGYWlsdXJlID0gKGVycm9yOiB1bmtub3duKTogc3RyaW5nID0+IChlcnJvciBhcyB7IHJlc3BvbnNlPzogdW5rbm93biB9IHwgbnVsbCk/LnJlc3BvbnNlID8gU0FWRV9SRUZVU0VEIDogU0FWRV9VTlJFQUNIRURcblxuLyoqXG4gKiBXaGF0IHRoZSBMaWdodGluZyBzY3JlZW4gYW5kIGl0cyB3aWRnZXRzIHNoYXJlOiB0aGUgY2hhbmdlIHRoZSBwZXJzb24ganVzdFxuICogbWFkZSAoc2hvd24gYXQgb25jZSwgc28gYSBzbGlkZXIgZG9lcyBub3QganVtcCBiYWNrKSwgdGhlIG9uZSB3cml0ZXIgdGhhdFxuICoga2VlcHMgdGhlIHByaW50ZXIgdG8gdGhyZWUgc2V0dGluZ3MgYSBzZWNvbmQsIGFuZCB0aGUgcHJlc2V0IGxpYnJhcnkuIEV2ZXJ5XG4gKiBzY3JlZW4gcmVhZHMgdGhlIGxpZ2h0cyBmcm9tIHRoZSBwcmludGVyJ3Mgb3duIHJlcG9ydDsgdGhpcyBvbmx5IGhvbGRzIHdoYXRcbiAqIGlzIGluIGZsaWdodC5cbiAqL1xuZXhwb3J0IGNsYXNzIExpZ2h0c1N0b3JlIHtcbiAgc3RhdGUgPSBWdWUub2JzZXJ2YWJsZSh7XG4gICAgcGVuZGluZzogbnVsbCBhcyBMaWdodFN0YXRlIHwgbnVsbCxcbiAgICByZXN1bWU6ICdzb2xpZCcgYXMgRWZmZWN0SWQsXG4gICAgbGlicmFyeTogbnVsbCBhcyBMaWdodHNMaWJyYXJ5IHwgbnVsbCxcbiAgICBsaWJyYXJ5U3RhdGU6ICdpZGxlJyBhcyAnaWRsZScgfCAnbG9hZGluZycgfCAncmVhZHknIHwgJ2ZhaWxlZCcsXG4gICAgLyoqIFdoYXQgdGhlIGxhc3QgZmFpbGVkIHNhdmUgc2FpZCwgZm9yIHRoZSBzY3JlZW4gdG8gc2hvdy4gKi9cbiAgICBlcnJvcjogJydcbiAgfSlcblxuICByZWFkb25seSBiYWNrZW5kOiBMaWdodHNCYWNrZW5kXG4gIHByaXZhdGUgd3JpdGVyOiBMYXRlc3RXcml0ZXI8TGlnaHRTdGF0ZT5cbiAgcHJpdmF0ZSBzZXR0bGVUaW1lcjogUmV0dXJuVHlwZTx0eXBlb2Ygc2V0VGltZW91dD4gfCBudWxsID0gbnVsbFxuICBwcml2YXRlIGxvYWRpbmc6IFByb21pc2U8dm9pZD4gfCBudWxsID0gbnVsbFxuICAvKiogV3JpdGVzIHRoYXQgbGVmdCBmb3IgdGhlIHByaW50ZXIsIGZvciB0ZXN0cyBhbmQgdGhlIEFQSSBjYXJkLiAqL1xuICBzZW50ID0gMFxuXG4gIGNvbnN0cnVjdG9yIChiYWNrZW5kOiBMaWdodHNCYWNrZW5kLCB3cml0ZXI/OiBMYXRlc3RXcml0ZXI8TGlnaHRTdGF0ZT4pIHtcbiAgICB0aGlzLmJhY2tlbmQgPSBiYWNrZW5kXG4gICAgdGhpcy53cml0ZXIgPSB3cml0ZXIgPz8gY3JlYXRlTGF0ZXN0V3JpdGVyKHN0YXRlID0+IHRoaXMuc2VuZChzdGF0ZSksIGJhY2tlbmQuY2FwYWJpbGl0aWVzLndyaXRlc1BlclNlY29uZClcbiAgfVxuXG4gIC8qKiBPbmUgc2V0dGluZyB0byB0aGUgcHJpbnRlci4gQSByZWZ1c2FsIChvciBhIHRocm93KSBpcyBjYXVnaHQgaGVyZTogdGhlIHNjcmVlbiBzYXlzIHNvIGFuZCBnb2VzIGJhY2sgdG8gd2hhdCB0aGUgcHJpbnRlciByZXBvcnRzLiAqL1xuICBwcml2YXRlIHNlbmQgKHN0YXRlOiBMaWdodFN0YXRlKSB7XG4gICAgdGhpcy5zZW50KytcbiAgICBjb25zdCByZWZ1c2VkID0gKCkgPT4ge1xuICAgICAgdGhpcy5zdGF0ZS5lcnJvciA9IENIQU5HRV9SRUZVU0VEXG4gICAgICB0aGlzLmNsZWFyUGVuZGluZygpXG4gICAgfVxuICAgIHRyeSB7XG4gICAgICBQcm9taXNlLnJlc29sdmUodGhpcy5iYWNrZW5kLmFwcGx5KHN0YXRlKSkuY2F0Y2gocmVmdXNlZClcbiAgICB9IGNhdGNoIHsgcmVmdXNlZCgpIH1cbiAgfVxuXG4gIC8qKiBXaGF0IHRoaXMgcHJpbnRlcidzIGxpZ2h0cyBjYW4gZG8sIGZyb20gaXRzIG93biByZXBvcnQuICovXG4gIGNhcHNGb3IgKHByaW50ZXI6IFJlY29yZDxzdHJpbmcsIGFueT4gfCB1bmRlZmluZWQpIHsgcmV0dXJuIHRoaXMuYmFja2VuZC5jYXBhYmlsaXRpZXNGb3IocHJpbnRlcikgfVxuXG4gIC8qKiBXaGF0IHRoZSBsaWdodHMgYXJlOiB0aGUgY2hhbmdlIGluIGZsaWdodCwgZWxzZSB3aGF0IHRoZSBwcmludGVyIHJlcG9ydHMuIG51bGw6IHRoaXMgcHJpbnRlciBoYXMgbm8gbGlnaHRzIHRvIHNldC4gKi9cbiAgY3VycmVudCAocHJpbnRlcjogUmVjb3JkPHN0cmluZywgYW55PiB8IHVuZGVmaW5lZCk6IExpZ2h0U3RhdGUgfCBudWxsIHtcbiAgICByZXR1cm4gdGhpcy5zdGF0ZS5wZW5kaW5nID8/IHRoaXMuYmFja2VuZC5yZWFkKHByaW50ZXIsIHRoaXMuc3RhdGUucmVzdW1lKVxuICB9XG5cbiAgLyoqIFRoZSBwcmludGVyIHJlcG9ydGVkOiBkcm9wIHRoZSBjaGFuZ2UgaW4gZmxpZ2h0IG9uY2UgaXQgc2hvd3MsIGFuZCByZW1lbWJlciB0aGUgZWZmZWN0IHRvIGNvbWUgYmFjayB0byBhZnRlciBPZmYuICovXG4gIG9ic2VydmUgKHByaW50ZXI6IFJlY29yZDxzdHJpbmcsIGFueT4gfCB1bmRlZmluZWQpIHtcbiAgICBjb25zdCByZXBvcnRlZCA9IHRoaXMuYmFja2VuZC5yZWFkKHByaW50ZXIsIHRoaXMuc3RhdGUucmVzdW1lKVxuICAgIGlmICghcmVwb3J0ZWQpIHJldHVyblxuICAgIGlmIChyZXBvcnRlZC5vbiAmJiByZXBvcnRlZC5lZmZlY3QgIT09IHRoaXMuc3RhdGUucmVzdW1lKSB0aGlzLnN0YXRlLnJlc3VtZSA9IHJlcG9ydGVkLmVmZmVjdFxuICAgIGNvbnN0IHBlbmRpbmcgPSB0aGlzLnN0YXRlLnBlbmRpbmdcbiAgICBpZiAocGVuZGluZyAmJiB0aGlzLmJhY2tlbmQuZGVzY3JpYmUocGVuZGluZykgPT09IHRoaXMuYmFja2VuZC5kZXNjcmliZShyZXBvcnRlZCkpIHRoaXMuY2xlYXJQZW5kaW5nKClcbiAgfVxuXG4gIHByaXZhdGUgY2xlYXJQZW5kaW5nICgpIHtcbiAgICB0aGlzLnN0YXRlLnBlbmRpbmcgPSBudWxsXG4gICAgaWYgKHRoaXMuc2V0dGxlVGltZXIpIGNsZWFyVGltZW91dCh0aGlzLnNldHRsZVRpbWVyKVxuICAgIHRoaXMuc2V0dGxlVGltZXIgPSBudWxsXG4gIH1cblxuICAvKiogQ2hhbmdlcyB0aGUgbGlnaHRzOiBhdCBvbmNlIG9uIHNjcmVlbiwgYW5kIHRvIHRoZSBwcmludGVyIGF0IG5vIG1vcmUgdGhhbiB0aHJlZSBhIHNlY29uZCwgdGhlIGxhdGVzdCB3aW5uaW5nLiAqL1xuICBzZXQgKHByaW50ZXI6IFJlY29yZDxzdHJpbmcsIGFueT4gfCB1bmRlZmluZWQsIHBhdGNoOiBQYXJ0aWFsPExpZ2h0U3RhdGU+KSB7XG4gICAgdGhpcy5iYWNrZW5kLnJlYWQocHJpbnRlciwgdGhpcy5zdGF0ZS5yZXN1bWUpXG4gICAgY29uc3QgYmFzZSA9IHRoaXMuY3VycmVudChwcmludGVyKSA/PyBERUZBVUxUX0xJR0hUXG4gICAgY29uc3QgbmV4dCA9IHBhdGNoTGlnaHQoYmFzZSwgcGF0Y2gsIHRoaXMuYmFja2VuZC5jYXBhYmlsaXRpZXMpXG4gICAgdGhpcy5zdGF0ZS5lcnJvciA9ICcnXG4gICAgdGhpcy5zdGF0ZS5wZW5kaW5nID0gbmV4dFxuICAgIGlmIChuZXh0Lm9uKSB0aGlzLnN0YXRlLnJlc3VtZSA9IG5leHQuZWZmZWN0XG4gICAgaWYgKHRoaXMuc2V0dGxlVGltZXIpIGNsZWFyVGltZW91dCh0aGlzLnNldHRsZVRpbWVyKVxuICAgIHRoaXMuc2V0dGxlVGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHRoaXMuY2xlYXJQZW5kaW5nKCksIFNFVFRMRV9NUylcbiAgICB0aGlzLndyaXRlci5wdXNoKG5leHQpXG4gIH1cblxuICAvKiogT24sIHdpdGggdGhlIGVmZmVjdCBpdCBoYWQgYmVmb3JlIE9mZi4gKi9cbiAgc2V0T24gKHByaW50ZXI6IFJlY29yZDxzdHJpbmcsIGFueT4gfCB1bmRlZmluZWQsIG9uOiBib29sZWFuKSB7XG4gICAgdGhpcy5zZXQocHJpbnRlciwgb24gPyB7IG9uOiB0cnVlLCBlZmZlY3Q6IGVmZmVjdEZvcih0aGlzLmJhY2tlbmQuY2FwYWJpbGl0aWVzLCB0aGlzLnN0YXRlLnJlc3VtZSkuaWQgfSA6IHsgb246IGZhbHNlIH0pXG4gIH1cblxuICAvLyAtLS0tIHRoZSBsaWJyYXJ5IC0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tXG5cbiAgZW5zdXJlTGlicmFyeSAoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKHRoaXMuc3RhdGUubGlicmFyeVN0YXRlID09PSAncmVhZHknKSByZXR1cm4gUHJvbWlzZS5yZXNvbHZlKClcbiAgICBpZiAodGhpcy5sb2FkaW5nKSByZXR1cm4gdGhpcy5sb2FkaW5nXG4gICAgdGhpcy5zdGF0ZS5saWJyYXJ5U3RhdGUgPSAnbG9hZGluZydcbiAgICB0aGlzLmxvYWRpbmcgPSB0aGlzLmJhY2tlbmQubG9hZExpYnJhcnkoKS50aGVuKGxpYnJhcnkgPT4ge1xuICAgICAgdGhpcy5zdGF0ZS5saWJyYXJ5ID0gbGlicmFyeVxuICAgICAgdGhpcy5zdGF0ZS5saWJyYXJ5U3RhdGUgPSAncmVhZHknXG4gICAgfSwgKCkgPT4ge1xuICAgICAgdGhpcy5zdGF0ZS5saWJyYXJ5ID0geyBwcmVzZXRzOiBbXSwgZmF2b3VyaXRlczogW10gfVxuICAgICAgdGhpcy5zdGF0ZS5saWJyYXJ5U3RhdGUgPSAnZmFpbGVkJ1xuICAgIH0pLmZpbmFsbHkoKCkgPT4geyB0aGlzLmxvYWRpbmcgPSBudWxsIH0pXG4gICAgcmV0dXJuIHRoaXMubG9hZGluZ1xuICB9XG5cbiAgZ2V0IHByZXNldHMgKCk6IExpZ2h0UHJlc2V0W10geyByZXR1cm4gdGhpcy5zdGF0ZS5saWJyYXJ5Py5wcmVzZXRzID8/IFtdIH1cbiAgZ2V0IGZhdm91cml0ZXMgKCk6IHN0cmluZ1tdIHsgcmV0dXJuIHRoaXMuc3RhdGUubGlicmFyeT8uZmF2b3VyaXRlcyA/PyBbXSB9XG5cbiAgZ2V0IGJveGVzICgpOiBQcmVzZXRCb3hbXSB7IHJldHVybiBwcmVzZXRCb3hlcyh0aGlzLnByZXNldHMsIHRoaXMuc3RhdGUubGlicmFyeSA/IHRoaXMuZmF2b3VyaXRlcyA6IHVuZGVmaW5lZCkgfVxuXG4gIGFwcGx5UHJlc2V0IChwcmludGVyOiBSZWNvcmQ8c3RyaW5nLCBhbnk+IHwgdW5kZWZpbmVkLCBwcmVzZXQ6IExpZ2h0UHJlc2V0KSB7XG4gICAgdGhpcy5zZXQocHJpbnRlciwgcHJlc2V0U3RhdGUocHJlc2V0LCB0aGlzLmN1cnJlbnQocHJpbnRlcikgPz8gREVGQVVMVF9MSUdIVCwgdGhpcy5iYWNrZW5kLmNhcGFiaWxpdGllcykpXG4gIH1cblxuICAvKiogVGhlIHByZXNldCB0aGUgbGlnaHRzIG1hdGNoIG5vdywgZm9yIHRoZSByaW5nIG9uIGl0cyBib3guICovXG4gIG1hdGNoaW5nIChzdGF0ZTogTGlnaHRTdGF0ZSB8IG51bGwpOiBzdHJpbmcgfCBudWxsIHtcbiAgICBpZiAoIXN0YXRlPy5vbikgcmV0dXJuIG51bGxcbiAgICBjb25zdCBjYXBzID0gdGhpcy5iYWNrZW5kLmNhcGFiaWxpdGllc1xuICAgIGNvbnN0IGNvbG91cnMgPSAoczogeyBlZmZlY3Q6IEVmZmVjdElkOyBjb2xvcnM6IHN0cmluZ1tdIH0pID0+IHMuY29sb3JzLnNsaWNlKDAsIE1hdGgubWF4KDEsIGVmZmVjdEZvcihjYXBzLCBzLmVmZmVjdCkuY29sb3VycykpLmpvaW4oJywnKVxuICAgIGNvbnN0IHNhdCA9IChzOiB7IHNhdHVyYXRpb24/OiBudW1iZXIgfSkgPT4gcy5zYXR1cmF0aW9uID8/IDEwMFxuICAgIHJldHVybiB0aGlzLnByZXNldHMuZmluZChwID0+IHAuZWZmZWN0ID09PSBzdGF0ZS5lZmZlY3QgJiYgY29sb3VycyhwKSA9PT0gY29sb3VycyhzdGF0ZSkgJiYgc2F0KHApID09PSBzYXQoc3RhdGUpKT8uaWQgPz8gbnVsbFxuICB9XG5cbiAgLyoqIFNhdmVzIHRoZSBsaWdodHMgYXMgYSBwcmVzZXQgKGl0cyBlZmZlY3QgYW5kIGNvbG91cnMpLCBhbmQgc3RhcnMgaXQgd2hlbiB0aGVyZSBpcyByb29tLiBSZXNvbHZlcyB0byB0aGUgcHJlc2V0LCBvciBudWxsIHdoZW4gaXQgY291bGQgbm90IGJlIHNhdmVkLiAqL1xuICBhc3luYyBzYXZlUHJlc2V0IChwcmludGVyOiBSZWNvcmQ8c3RyaW5nLCBhbnk+IHwgdW5kZWZpbmVkLCBuYW1lOiBzdHJpbmcpOiBQcm9taXNlPExpZ2h0UHJlc2V0IHwgbnVsbD4ge1xuICAgIGNvbnN0IHN0YXRlID0gdGhpcy5jdXJyZW50KHByaW50ZXIpXG4gICAgYXdhaXQgdGhpcy5lbnN1cmVMaWJyYXJ5KClcbiAgICBjb25zdCBsaWJyYXJ5ID0gdGhpcy5zdGF0ZS5saWJyYXJ5XG4gICAgaWYgKCFzdGF0ZSB8fCAhbGlicmFyeSkgcmV0dXJuIG51bGxcbiAgICBjb25zdCBzYXZlZCA9IGxpYnJhcnkucHJlc2V0cy5maWx0ZXIocCA9PiAhcC5idWlsdGluKVxuICAgIGlmIChzYXZlZC5sZW5ndGggPj0gTUFYX1NBVkVEX1BSRVNFVFMpIHtcbiAgICAgIHRoaXMuc3RhdGUuZXJyb3IgPSBgWW91IGNhbiBrZWVwICR7TUFYX1NBVkVEX1BSRVNFVFN9IHByZXNldHMgb2YgeW91ciBvd24uIERlbGV0ZSBvbmUgZmlyc3QuYFxuICAgICAgcmV0dXJuIG51bGxcbiAgICB9XG4gICAgY29uc3QgaW5mbyA9IGVmZmVjdEZvcih0aGlzLmJhY2tlbmQuY2FwYWJpbGl0aWVzLCBzdGF0ZS5lZmZlY3QpXG4gICAgY29uc3QgcHJlc2V0OiBMaWdodFByZXNldCA9IHtcbiAgICAgIGlkOiBuZXdQcmVzZXRJZChsaWJyYXJ5LnByZXNldHMpLFxuICAgICAgbmFtZTogbmFtZS50cmltKCkuc2xpY2UoMCwgUFJFU0VUX05BTUVfTUFYKSB8fCBgQ3VzdG9tICR7c2F2ZWQubGVuZ3RoICsgMX1gLFxuICAgICAgZWZmZWN0OiBpbmZvLmlkLFxuICAgICAgY29sb3JzOiBzdGF0ZS5jb2xvcnMuc2xpY2UoMCwgTWF0aC5tYXgoMSwgaW5mby5jb2xvdXJzKSksXG4gICAgICAuLi4oc3RhdGUuc2F0dXJhdGlvbiAhPT0gdW5kZWZpbmVkICYmIHN0YXRlLnNhdHVyYXRpb24gPCAxMDAgPyB7IHNhdHVyYXRpb246IHN0YXRlLnNhdHVyYXRpb24gfSA6IHt9KVxuICAgIH1cbiAgICBjb25zdCBwcmVzZXRzID0gWy4uLmxpYnJhcnkucHJlc2V0cywgcHJlc2V0XVxuICAgIGNvbnN0IGZhdm91cml0ZXMgPSBsaWJyYXJ5LmZhdm91cml0ZXMubGVuZ3RoIDwgTUFYX0ZBVk9VUklURVMgPyBbLi4ubGlicmFyeS5mYXZvdXJpdGVzLCBwcmVzZXQuaWRdIDogbGlicmFyeS5mYXZvdXJpdGVzXG4gICAgY29uc3QgYmVmb3JlID0gdGhpcy5zdGF0ZS5saWJyYXJ5XG4gICAgdGhpcy5zdGF0ZS5saWJyYXJ5ID0geyBwcmVzZXRzLCBmYXZvdXJpdGVzIH1cbiAgICB0aGlzLnN0YXRlLmVycm9yID0gJydcbiAgICB0cnkge1xuICAgICAgYXdhaXQgdGhpcy5iYWNrZW5kLnNhdmVMaWJyYXJ5KHByZXNldHMsIGZhdm91cml0ZXMpXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgIHRoaXMuc3RhdGUubGlicmFyeSA9IGJlZm9yZVxuICAgICAgdGhpcy5zdGF0ZS5lcnJvciA9IHNhdmVGYWlsdXJlKGVycm9yKVxuICAgICAgcmV0dXJuIG51bGxcbiAgICB9XG4gICAgcmV0dXJuIHByZXNldFxuICB9XG5cbiAgLyoqIEtlZXBzIHRoZSBsaXN0IG9mIGZhdm91cml0ZXMgYSBwZXJzb24gY2hvc2UgaW4gTW9yZS4gKi9cbiAgYXN5bmMgc2V0RmF2b3VyaXRlcyAoaWRzOiBzdHJpbmdbXSk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICAgIGNvbnN0IGxpYnJhcnkgPSB0aGlzLnN0YXRlLmxpYnJhcnlcbiAgICBpZiAoIWxpYnJhcnkpIHJldHVybiBmYWxzZVxuICAgIGNvbnN0IGNsZWFuID0gY2xlYW5GYXZvdXJpdGVzKGlkcywgbGlicmFyeS5wcmVzZXRzKVxuICAgIGNvbnN0IGJlZm9yZSA9IGxpYnJhcnlcbiAgICB0aGlzLnN0YXRlLmxpYnJhcnkgPSB7IC4uLmxpYnJhcnksIGZhdm91cml0ZXM6IGNsZWFuIH1cbiAgICB0aGlzLnN0YXRlLmVycm9yID0gJydcbiAgICB0cnkge1xuICAgICAgYXdhaXQgdGhpcy5iYWNrZW5kLnNhdmVMaWJyYXJ5KGxpYnJhcnkucHJlc2V0cywgY2xlYW4pXG4gICAgICByZXR1cm4gdHJ1ZVxuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICB0aGlzLnN0YXRlLmxpYnJhcnkgPSBiZWZvcmVcbiAgICAgIHRoaXMuc3RhdGUuZXJyb3IgPSBzYXZlRmFpbHVyZShlcnJvcilcbiAgICAgIHJldHVybiBmYWxzZVxuICAgIH1cbiAgfVxuXG4gIC8qKiBEcm9wcyB3aGF0IGlzIGluIGZsaWdodCAobGVhdmluZyBhIHBhZ2UsIGEgdGVzdCkuICovXG4gIHJlc2V0ICgpIHtcbiAgICB0aGlzLndyaXRlci5jYW5jZWwoKVxuICAgIHRoaXMuY2xlYXJQZW5kaW5nKClcbiAgICB0aGlzLnN0YXRlLmxpYnJhcnkgPSBudWxsXG4gICAgdGhpcy5zdGF0ZS5saWJyYXJ5U3RhdGUgPSAnaWRsZSdcbiAgICB0aGlzLnN0YXRlLnJlc3VtZSA9ICdzb2xpZCdcbiAgICB0aGlzLnN0YXRlLmVycm9yID0gJydcbiAgICB0aGlzLmxvYWRpbmcgPSBudWxsXG4gICAgdGhpcy5zZW50ID0gMFxuICB9XG59XG5cbi8qKiBUaGUgb25lIHRoZSBzY3JlZW5zIHNoYXJlLiAqL1xuZXhwb3J0IGNvbnN0IGxpZ2h0c1N0b3JlID0gbmV3IExpZ2h0c1N0b3JlKG5ldyBMZWRNb2RlQmFja2VuZChtb29ucmFrZXJUcmFuc3BvcnQpKVxuIl0sIm1hcHBpbmdzIjoiQUFBQSxPQUFPLFNBQVM7QUFDaEIsU0FBUyxxQkFBcUI7QUFDOUIsU0FBUyx5QkFBeUI7QUFDbEM7QUFBQSxFQUNFO0FBQUEsRUFDQTtBQUFBLEVBQ0E7QUFBQSxFQUNBO0FBQUEsRUFDQTtBQUFBLEVBQ0E7QUFBQSxFQUNBO0FBQUEsRUFDQTtBQUFBLEVBQ0E7QUFBQSxFQUNBO0FBQUEsRUFDQTtBQUFBLEVBQ0E7QUFBQSxPQVNLO0FBR0EsYUFBTSxxQkFBc0M7QUFBQTtBQUFBLEVBRWpELE9BQU8sT0FBTSxXQUFVO0FBQ3JCLFVBQU0sU0FBUyxNQUFNLGNBQWMsbUJBQW1CLE1BQU07QUFDNUQsUUFBSSxXQUFXLE9BQVcsT0FBTSxJQUFJLE1BQU0scUNBQXFDO0FBQUEsRUFDakY7QUFBQSxFQUNBLFFBQVEsT0FBTSxjQUFhO0FBQ3pCLFVBQU0sV0FBVyxNQUFNLGtCQUFrQixzQkFBK0MsU0FBUztBQUNqRyxVQUFNLFFBQVEsU0FBUyxNQUFNLFFBQVE7QUFDckMsV0FBTyxTQUFTLE9BQU8sVUFBVSxZQUFZLENBQUMsTUFBTSxRQUFRLEtBQUssSUFBSSxRQUFRLENBQUM7QUFBQSxFQUNoRjtBQUFBLEVBQ0EsU0FBUyxDQUFDLFdBQVcsS0FBSyxVQUFVLGtCQUFrQix1QkFBdUIsV0FBVyxLQUFLLEtBQUs7QUFDcEc7QUFHTyxhQUFNLFlBQVk7QUFFbEIsYUFBTSxpQkFBaUI7QUFDdkIsYUFBTSxlQUFlO0FBQ3JCLGFBQU0saUJBQWlCO0FBR3ZCLGFBQU0sY0FBYyxDQUFDLFVBQTRCLE9BQXlDLFdBQVcsZUFBZTtBQVNwSCxhQUFNLFlBQVk7QUFBQSxFQUN2QixRQUFRLElBQUksV0FBVztBQUFBLElBQ3JCLFNBQVM7QUFBQSxJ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