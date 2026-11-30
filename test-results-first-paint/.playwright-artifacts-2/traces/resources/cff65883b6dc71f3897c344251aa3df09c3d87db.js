var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __decorateClass = (decorators, target, key, kind) => {
  var result = kind > 1 ? void 0 : kind ? __getOwnPropDesc(target, key) : target;
  for (var i = decorators.length - 1, decorator; i >= 0; i--)
    if (decorator = decorators[i])
      result = (kind ? decorator(target, key, result) : decorator(result)) || result;
  if (kind && result) __defProp(target, key, result);
  return result;
};
import Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import { Component, Mixins } from "/.vite-e2e/4291/deps/vue-property-decorator.js?v=9b9fafc7";
import ControlMixin from "/src/mixins/control.ts";
import { EventBus } from "/src/eventBus.ts";
import { cloudState } from "/src/services/muon-cloud/state.ts";
import { hotendLimitReason } from "/src/services/control/model.ts";
import { findFilamentMacro } from "/src/services/quick-actions/model.ts";
import {
  changeFilamentPlan,
  loadUnloadPlan,
  LOADING_NOTE,
  UNLOADING_NOTE
} from "/src/services/control/filament-change.ts";
const CHANGE_NAMES = ["m600", "change_filament", "filament_change"];
const LOAD_NAMES = ["load_filament", "filament_load"];
const UNLOAD_NAMES = ["unload_filament", "filament_unload"];
export const SEND_WINDOW_MS = 5e3;
export const filamentSend = Vue.observable({ until: 0, now: Date.now() });
export function scriptRunning(printer) {
  const idle = String(printer.idle_timeout?.state ?? "").toLowerCase();
  const job = String(printer.print_stats?.state ?? "").toLowerCase();
  return idle === "printing" && job !== "printing" && job !== "paused";
}
export function liveTarget(vm) {
  return JSON.stringify([
    vm.$store?.state?.config?.apiUrl ?? null,
    cloudState.activePrinterId ?? null,
    vm.$router?.currentRoute?.params?.printer ?? null,
    cloudState.account?.id ?? null
  ]);
}
const destroyed = (vm) => !!vm._isDestroyed;
let FilamentActionsMixin = class extends Mixins(ControlMixin) {
  get filamentMacros() {
    return this.$store.getters["macros/getMacros"] ?? [];
  }
  get changeMacro() {
    return findFilamentMacro(this.filamentMacros, ...CHANGE_NAMES);
  }
  get loadMacro() {
    return findFilamentMacro(this.filamentMacros, ...LOAD_NAMES);
  }
  get unloadMacro() {
    return findFilamentMacro(this.filamentMacros, ...UNLOAD_NAMES);
  }
  get filamentTemp() {
    return this.material?.nozzle ?? this.loadedMaterial?.nozzle ?? null;
  }
  /** Why the material can't be heated for on this hotend, if it can't. */
  get filamentTooHot() {
    return hotendLimitReason(this.material?.name ?? this.loadedMaterial?.name, this.filamentTemp, this.extruderMaxTemp);
  }
  get filamentState() {
    return {
      printing: this.printerPrinting,
      paused: this.printerPaused,
      running: scriptRunning(this.$store.state.printer?.printer ?? {}) || this.printerState === "busy" && !this.printerPrinting && !this.printerPaused,
      promptOpen: !!this.$store.state.console?.promptDialog?.open,
      sending: filamentSend.until > filamentSend.now
    };
  }
  get changePlan() {
    return changeFilamentPlan(this.filamentState, this.changeMacro, this.filamentTemp, this.filamentTooHot);
  }
  get loadPlan() {
    return loadUnloadPlan(this.filamentState, "load", this.loadMacro, this.filamentTemp, this.filamentTooHot);
  }
  get unloadPlan() {
    return loadUnloadPlan(this.filamentState, "unload", this.unloadMacro, this.filamentTemp, this.filamentTooHot);
  }
  /**
   * Sends the plan once. Mid-print M600 asks first, and after the answer the
   * plan is read again and the printer checked to be the same one: a
   * component destroyed meanwhile sends nothing. Resolves whether it sent.
   */
  async runFilamentPlan(which) {
    const read = () => which === "change" ? this.changePlan : which === "load" ? this.loadPlan : this.unloadPlan;
    filamentSend.now = Date.now();
    const plan = read();
    if (!this.controlReady || !("command" in plan)) return false;
    if ("confirm" in plan) {
      const target = liveTarget(this);
      const ok = await this.$confirm(plan.confirm.text, {
        title: plan.confirm.title,
        buttonTrueText: plan.confirm.yes,
        buttonFalseText: plan.confirm.no
      });
      if (!ok || destroyed(this) || target !== liveTarget(this)) return false;
      filamentSend.now = Date.now();
      const now = read();
      if (!this.controlReady || !("command" in now) || now.command !== plan.command) return false;
    }
    filamentSend.until = Date.now() + SEND_WINDOW_MS;
    filamentSend.now = Date.now();
    setTimeout(() => {
      filamentSend.now = Date.now();
    }, SEND_WINDOW_MS + 100);
    this.sendGcode(plan.command);
    if (plan.kind === "unload") EventBus.$emit(UNLOADING_NOTE, { type: "primary", timeout: 8e3 });
    if (plan.kind === "load") EventBus.$emit(LOADING_NOTE, { type: "primary", timeout: 8e3 });
    return true;
  }
};
FilamentActionsMixin = __decorateClass([
  Component
], FilamentActionsMixin);
export {
  FilamentActionsMixin as default
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImZpbGFtZW50LWFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IFZ1ZSBmcm9tICd2dWUnXG5pbXBvcnQgeyBDb21wb25lbnQsIE1peGlucyB9IGZyb20gJ3Z1ZS1wcm9wZXJ0eS1kZWNvcmF0b3InXG5pbXBvcnQgQ29udHJvbE1peGluIGZyb20gJy4vY29udHJvbCdcbmltcG9ydCB7IEV2ZW50QnVzIH0gZnJvbSAnQC9ldmVudEJ1cydcbmltcG9ydCB7IGNsb3VkU3RhdGUgfSBmcm9tICdAL3NlcnZpY2VzL211b24tY2xvdWQvc3RhdGUnXG5pbXBvcnQgeyBob3RlbmRMaW1pdFJlYXNvbiB9IGZyb20gJ0Avc2VydmljZXMvY29udHJvbC9tb2RlbCdcbmltcG9ydCB7IGZpbmRGaWxhbWVudE1hY3JvLCB0eXBlIEZpbGFtZW50TWFjcm8gfSBmcm9tICdAL3NlcnZpY2VzL3F1aWNrLWFjdGlvbnMvbW9kZWwnXG5pbXBvcnQge1xuICBjaGFuZ2VGaWxhbWVudFBsYW4sXG4gIGxvYWRVbmxvYWRQbGFuLFxuICBMT0FESU5HX05PVEUsXG4gIFVOTE9BRElOR19OT1RFLFxuICB0eXBlIEZpbGFtZW50UGxhbixcbiAgdHlwZSBGaWxhbWVudFN0YXRlXG59IGZyb20gJ0Avc2VydmljZXMvY29udHJvbC9maWxhbWVudC1jaGFuZ2UnXG5cbmNvbnN0IENIQU5HRV9OQU1FUyA9IFsnbTYwMCcsICdjaGFuZ2VfZmlsYW1lbnQnLCAnZmlsYW1lbnRfY2hhbmdlJ11cbmNvbnN0IExPQURfTkFNRVMgPSBbJ2xvYWRfZmlsYW1lbnQnLCAnZmlsYW1lbnRfbG9hZCddXG5jb25zdCBVTkxPQURfTkFNRVMgPSBbJ3VubG9hZF9maWxhbWVudCcsICdmaWxhbWVudF91bmxvYWQnXVxuXG4vKiogSG93IGxvbmcgYWZ0ZXIgYSBmaWxhbWVudCBzZW5kIG5vIG90aGVyIGlzIHNlbnQsIHVubGVzcyBLbGlwcGVyIHJlcG9ydHMgaXRzZWxmIGJ1c3kgZmlyc3QuICovXG5leHBvcnQgY29uc3QgU0VORF9XSU5ET1dfTVMgPSA1MDAwXG5cbi8qKlxuICogT25lIGd1YXJkIGZvciBldmVyeSBmaWxhbWVudCBidXR0b24gb24gdGhlIHBhZ2UgKHRoZSBGaWxhbWVudCBjYXJkLCB0aGVcbiAqIG1hdGVyaWFsIHBhbmVsLCBRdWljayBhY3Rpb25zKSwgbWlkLXByaW50IE02MDAgaW5jbHVkZWQ6IGZyb20gYSBzZW5kLFxuICogZm9yIDUgcywgbm90aGluZyBlbHNlIGlzIHNlbnQsIHNvIGEgZG91YmxlIGNsaWNrIHNlbmRzIG9uY2UuXG4gKi9cbmV4cG9ydCBjb25zdCBmaWxhbWVudFNlbmQgPSBWdWUub2JzZXJ2YWJsZSh7IHVudGlsOiAwLCBub3c6IERhdGUubm93KCkgfSlcblxuLyoqXG4gKiBLbGlwcGVyIGlzIHJ1bm5pbmcgYSBzY3JpcHQgd2l0aCBubyBwcmludDogaWRsZV90aW1lb3V0IHNheXMgUHJpbnRpbmcuXG4gKiBSZWFkIGRpcmVjdGx5OiBhZnRlciBhIGNhbmNlbGxlZCBwcmludCwgcHJpbnRlci9nZXRQcmludGVyU3RhdGUgc2F5c1xuICogXCJjYW5jZWxsZWRcIiwgbmV2ZXIgXCJidXN5XCIsIGhvd2V2ZXIgYnVzeSBLbGlwcGVyIGlzLlxuICovXG5leHBvcnQgZnVuY3Rpb24gc2NyaXB0UnVubmluZyAocHJpbnRlcjogeyBpZGxlX3RpbWVvdXQ/OiB7IHN0YXRlPzogdW5rbm93biB9LCBwcmludF9zdGF0cz86IHsgc3RhdGU/OiB1bmtub3duIH0gfSk6IGJvb2xlYW4ge1xuICBjb25zdCBpZGxlID0gU3RyaW5nKHByaW50ZXIuaWRsZV90aW1lb3V0Py5zdGF0ZSA/PyAnJykudG9Mb3dlckNhc2UoKVxuICBjb25zdCBqb2IgPSBTdHJpbmcocHJpbnRlci5wcmludF9zdGF0cz8uc3RhdGUgPz8gJycpLnRvTG93ZXJDYXNlKClcbiAgcmV0dXJuIGlkbGUgPT09ICdwcmludGluZycgJiYgam9iICE9PSAncHJpbnRpbmcnICYmIGpvYiAhPT0gJ3BhdXNlZCdcbn1cblxuLyoqXG4gKiBXaGljaCBwcmludGVyLCBhcyB3aGljaCBhY2NvdW50LCByZWFkIGZyb20gbGl2ZSBzdGF0ZSAoJHN0b3JlLCBjbG91ZFN0YXRlLFxuICogdGhlIHJvdXRlciksIG5ldmVyIGEgY29tcG9uZW50J3MgY29tcHV0ZWQgdmFsdWVzLCB3aGljaCBmcmVlemUgb25jZSB0aGVcbiAqIGNvbXBvbmVudCBpcyBkZXN0cm95ZWQuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBsaXZlVGFyZ2V0ICh2bTogVnVlKTogc3RyaW5nIHtcbiAgcmV0dXJuIEpTT04uc3RyaW5naWZ5KFtcbiAgICB2bS4kc3RvcmU/LnN0YXRlPy5jb25maWc/LmFwaVVybCA/PyBudWxsLFxuICAgIGNsb3VkU3RhdGUuYWN0aXZlUHJpbnRlcklkID8/IG51bGwsXG4gICAgdm0uJHJvdXRlcj8uY3VycmVudFJvdXRlPy5wYXJhbXM/LnByaW50ZXIgPz8gbnVsbCxcbiAgICBjbG91ZFN0YXRlLmFjY291bnQ/LmlkID8/IG51bGxcbiAgXSlcbn1cblxuY29uc3QgZGVzdHJveWVkID0gKHZtOiBWdWUpID0+ICEhKHZtIGFzIHVua25vd24gYXMgeyBfaXNEZXN0cm95ZWQ/OiBib29sZWFuIH0pLl9pc0Rlc3Ryb3llZFxuXG4vKipcbiAqIENoYW5nZSBmaWxhbWVudCwgTG9hZCBhbmQgVW5sb2FkLCBhcyBldmVyeSBmaWxhbWVudCBidXR0b24gcnVucyB0aGVtXG4gKiAoZmlsYW1lbnQtY2hhbmdlLnRzLCBLQU4tMTcwMCk6IGlkbGUgQ2hhbmdlIGZpbGFtZW50IHNlbmRzIG5vdGhpbmcsIExvYWRcbiAqIGFuZCBVbmxvYWQgc2VuZCBhdCBvbmNlLCBtaWQtcHJpbnQgTTYwMCBhc2tzIGZpcnN0LCBhbmQgbm90aGluZyBpcyBzZW50XG4gKiB3aGlsZSBwYXVzZWQsIGJ1c3ksIHByb21wdGluZyBvciBpbnNpZGUgdGhlIHNlbmQgd2luZG93LlxuICovXG5AQ29tcG9uZW50XG5leHBvcnQgZGVmYXVsdCBjbGFzcyBGaWxhbWVudEFjdGlvbnNNaXhpbiBleHRlbmRzIE1peGlucyhDb250cm9sTWl4aW4pIHtcbiAgZ2V0IGZpbGFtZW50TWFjcm9zICgpOiBBcnJheTx7IG5hbWU/OiB1bmtub3duLCBjb25maWc/OiB7IGdjb2RlPzogdW5rbm93biB9IH0+IHtcbiAgICByZXR1cm4gKHRoaXMuJHN0b3JlLmdldHRlcnNbJ21hY3Jvcy9nZXRNYWNyb3MnXSBhcyBBcnJheTx7IG5hbWU/OiB1bmtub3duLCBjb25maWc/OiB7IGdjb2RlPzogdW5rbm93biB9IH0+IHwgdW5kZWZpbmVkKSA/PyBbXVxuICB9XG5cbiAgZ2V0IGNoYW5nZU1hY3JvICgpOiBGaWxhbWVudE1hY3JvIHwgbnVsbCB7IHJldHVybiBmaW5kRmlsYW1lbnRNYWNybyh0aGlzLmZpbGFtZW50TWFjcm9zLCAuLi5DSEFOR0VfTkFNRVMpIH1cbiAgZ2V0IGxvYWRNYWNybyAoKTogRmlsYW1lbnRNYWNybyB8IG51bGwgeyByZXR1cm4gZmluZEZpbGFtZW50TWFjcm8odGhpcy5maWxhbWVudE1hY3JvcywgLi4uTE9BRF9OQU1FUykgfVxuICBnZXQgdW5sb2FkTWFjcm8gKCk6IEZpbGFtZW50TWFjcm8gfCBudWxsIHsgcmV0dXJuIGZpbmRGaWxhbWVudE1hY3JvKHRoaXMuZmlsYW1lbnRNYWNyb3MsIC4uLlVOTE9BRF9OQU1FUykgfVxuXG4gIGdldCBmaWxhbWVudFRlbXAgKCk6IG51bWJlciB8IG51bGwge1xuICAgIHJldHVybiB0aGlzLm1hdGVyaWFsPy5ub3p6bGUgPz8gdGhpcy5sb2FkZWRNYXRlcmlhbD8ubm96emxlID8/IG51bGxcbiAgfVxuXG4gIC8qKiBXaHkgdGhlIG1hdGVyaWFsIGNhbid0IGJlIGhlYXRlZCBmb3Igb24gdGhpcyBob3RlbmQsIGlmIGl0IGNhbid0LiAqL1xuICBnZXQgZmlsYW1lbnRUb29Ib3QgKCk6IHN0cmluZyB8IG51bGwge1xuICAgIHJldHVybiBob3RlbmRMaW1pdFJlYXNvbih0aGlzLm1hdGVyaWFsPy5uYW1lID8/IHRoaXMubG9hZGVkTWF0ZXJpYWw/Lm5hbWUsIHRoaXMuZmlsYW1lbnRUZW1wLCB0aGlzLmV4dHJ1ZGVyTWF4VGVtcClcbiAgfVxuXG4gIGdldCBmaWxhbWVudFN0YXRlICgpOiBGaWxhbWVudFN0YXRlIHtcbiAgICByZXR1cm4ge1xuICAgICAgcHJpbnRpbmc6IHRoaXMucHJpbnRlclByaW50aW5nLFxuICAgICAgcGF1c2VkOiB0aGlzLnByaW50ZXJQYXVzZWQsXG4gICAgICBydW5uaW5nOiBzY3JpcHRSdW5uaW5nKHRoaXMuJHN0b3JlLnN0YXRlLnByaW50ZXI/LnByaW50ZXIgPz8ge30pIHx8XG4gICAgICAgICh0aGlzLnByaW50ZXJTdGF0ZSA9PT0gJ2J1c3knICYmICF0aGlzLnByaW50ZXJQcmludGluZyAmJiAhdGhpcy5wcmludGVyUGF1c2VkKSxcbiAgICAgIHByb21wdE9wZW46ICEhdGhpcy4kc3RvcmUuc3RhdGUuY29uc29sZT8ucHJvbXB0RGlhbG9nPy5vcGVuLFxuICAgICAgc2VuZGluZzogZmlsYW1lbnRTZW5kLnVudGlsID4gZmlsYW1lbnRTZW5kLm5vd1xuICAgIH1cbiAgfVxuXG4gIGdldCBjaGFuZ2VQbGFuICgpOiBGaWxhbWVudFBsYW4geyByZXR1cm4gY2hhbmdlRmlsYW1lbnRQbGFuKHRoaXMuZmlsYW1lbnRTdGF0ZSwgdGhpcy5jaGFuZ2VNYWNybywgdGhpcy5maWxhbWVudFRlbXAsIHRoaXMuZmlsYW1lbnRUb29Ib3QpIH1cbiAgZ2V0IGxvYWRQbGFuICgpOiBGaWxhbWVudFBsYW4geyByZXR1cm4gbG9hZFVubG9hZFBsYW4odGhpcy5maWxhbWVudFN0YXRlLCAnbG9hZCcsIHRoaXMubG9hZE1hY3JvLCB0aGlzLmZpbGFtZW50VGVtcCwgdGhpcy5maWxhbWVudFRvb0hvdCkgfVxuICBnZXQgdW5sb2FkUGxhbiAoKTogRmlsYW1lbnRQbGFuIHsgcmV0dXJuIGxvYWRVbmxvYWRQbGFuKHRoaXMuZmlsYW1lbnRTdGF0ZSwgJ3VubG9hZCcsIHRoaXMudW5sb2FkTWFjcm8sIHRoaXMuZmlsYW1lbnRUZW1wLCB0aGlzLmZpbGFtZW50VG9vSG90KSB9XG5cbiAgLyoqXG4gICAqIFNlbmRzIHRoZSBwbGFuIG9uY2UuIE1pZC1wcmludCBNNjAwIGFza3MgZmlyc3QsIGFuZCBhZnRlciB0aGUgYW5zd2VyIHRoZVxuICAgKiBwbGFuIGlzIHJlYWQgYWdhaW4gYW5kIHRoZSBwcmludGVyIGNoZWNrZWQgdG8gYmUgdGhlIHNhbWUgb25lOiBhXG4gICAqIGNvbXBvbmVudCBkZXN0cm95ZWQgbWVhbndoaWxlIHNlbmRzIG5vdGhpbmcuIFJlc29sdmVzIHdoZXRoZXIgaXQgc2VudC5cbiAgICovXG4gIGFzeW5jIHJ1bkZpbGFtZW50UGxhbiAod2hpY2g6ICdjaGFuZ2UnIHwgJ2xvYWQnIHwgJ3VubG9hZCcpOiBQcm9taXNlPGJvb2xlYW4+IHtcbiAgICBjb25zdCByZWFkID0gKCkgPT4gd2hpY2ggPT09ICdjaGFuZ2UnID8gdGhpcy5jaGFuZ2VQbGFuIDogd2hpY2ggPT09ICdsb2FkJyA/IHRoaXMubG9hZFBsYW4gOiB0aGlzLnVubG9hZFBsYW5cbiAgICBmaWxhbWVudFNlbmQubm93ID0gRGF0ZS5ub3coKVxuICAgIGNvbnN0IHBsYW4gPSByZWFkKClcbiAgICBpZiAoIXRoaXMuY29udHJvbFJlYWR5IHx8ICEoJ2NvbW1hbmQnIGluIHBsYW4pKSByZXR1cm4gZmFsc2VcbiAgICBpZiAoJ2NvbmZpcm0nIGluIHBsYW4pIHtcbiAgICAgIGNvbnN0IHRhcmdldCA9IGxpdmVUYXJnZXQodGhpcylcbiAgICAgIGNvbnN0IG9rID0gYXdhaXQgdGhpcy4kY29uZmlybShwbGFuLmNvbmZpcm0udGV4dCwge1xuICAgICAgICB0aXRsZTogcGxhbi5jb25maXJtLnRpdGxlLFxuICAgICAgICBidXR0b25UcnVlVGV4dDogcGxhbi5jb25maXJtLnllcyxcbiAgICAgICAgYnV0dG9uRmFsc2VUZXh0OiBwbGFuLmNvbmZpcm0ubm9cbiAgICAgIH0pXG4gICAgICBpZiAoIW9rIHx8IGRlc3Ryb3llZCh0aGlzKSB8fCB0YXJnZXQgIT09IGxpdmVUYXJnZXQodGhpcykpIHJldHVybiBmYWxzZVxuICAgICAgZmlsYW1lbnRTZW5kLm5vdyA9IERhdGUubm93KClcbiAgICAgIGNvbnN0IG5vdyA9IHJlYWQoKVxuICAgICAgaWYgKCF0aGlzLmNvbnRyb2xSZWFkeSB8fCAhKCdjb21tYW5kJyBpbiBub3cpIHx8IG5vdy5jb21tYW5kICE9PSBwbGFuLmNvbW1hbmQpIHJldHVybiBmYWxzZVxuICAgIH1cbiAgICBmaWxhbWVudFNlbmQudW50aWwgPSBEYXRlLm5vdygpICsgU0VORF9XSU5ET1dfTVNcbiAgICBmaWxhbWVudFNlbmQubm93ID0gRGF0ZS5ub3coKVxuICAgIHNldFRpbWVvdXQoKCkgPT4geyBmaWxhbWVudFNlbmQubm93ID0gRGF0ZS5ub3coKSB9LCBTRU5EX1dJTkRPV19NUyArIDEwMClcbiAgICB0aGlzLnNlbmRHY29kZShwbGFuLmNvbW1hbmQpXG4gICAgaWYgKHBsYW4ua2luZCA9PT0gJ3VubG9hZCcpIEV2ZW50QnVzLiRlbWl0KFVOTE9BRElOR19OT1RFLCB7IHR5cGU6ICdwcmltYXJ5JywgdGltZW91dDogODAwMCB9KVxuICAgIGlmIChwbGFuLmtpbmQgPT09ICdsb2FkJykgRXZlbnRCdXMuJGVtaXQoTE9BRElOR19OT1RFLCB7IHR5cGU6ICdwcmltYXJ5JywgdGltZW91dDogODAwMCB9KVxuICAgIHJldHVybiB0cnVlXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6Ijs7Ozs7Ozs7OztBQUFBLE9BQU8sU0FBUztBQUNoQixTQUFTLFdBQVcsY0FBYztBQUNsQyxPQUFPLGtCQUFrQjtBQUN6QixTQUFTLGdCQUFnQjtBQUN6QixTQUFTLGtCQUFrQjtBQUMzQixTQUFTLHlCQUF5QjtBQUNsQyxTQUFTLHlCQUE2QztBQUN0RDtBQUFBLEVBQ0U7QUFBQSxFQUNBO0FBQUEsRUFDQTtBQUFBLEVBQ0E7QUFBQSxPQUdLO0FBRVAsTUFBTSxlQUFlLENBQUMsUUFBUSxtQkFBbUIsaUJBQWlCO0FBQ2xFLE1BQU0sYUFBYSxDQUFDLGlCQUFpQixlQUFlO0FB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