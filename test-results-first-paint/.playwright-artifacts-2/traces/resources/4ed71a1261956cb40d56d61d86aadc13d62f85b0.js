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
import { Component, Mixins } from "/.vite-e2e/4291/deps/vue-property-decorator.js?v=9b9fafc7";
import StateMixin from "/src/mixins/state.ts";
import { EventBus } from "/src/eventBus.ts";
import { printerNameParts } from "/src/util/printer-name.ts";
import { entryPresetName, materialLibrary, presetFromEntry } from "/src/services/materials/library.ts";
import { isPinned, pinnedNames, renamePin, samePin, togglePin, MAX_PINS } from "/src/services/materials/pins.ts";
let MaterialLibraryMixin = class extends Mixins(StateMixin) {
  libraryEntries = [];
  libraryState = "loading";
  async loadLibrary() {
    this.libraryState = "loading";
    try {
      this.libraryEntries = await materialLibrary.load();
      this.libraryState = "ready";
    } catch {
      this.libraryState = "offline";
    }
  }
  get printerLabel() {
    return printerNameParts(this.$store.getters["config/getDisplayName"]).name;
  }
  get printerPresets() {
    return this.$store.getters["config/getTempPresets"];
  }
  get pins() {
    return pinnedNames(this.$store.state.config.uiSettings.general.pinnedMaterials);
  }
  get pinsFull() {
    return this.pins.length >= MAX_PINS;
  }
  presetPinned(name) {
    return isPinned(this.pins, name);
  }
  savePins(names) {
    this.$store.dispatch("config/saveByPath", {
      path: "uiSettings.general.pinnedMaterials",
      value: names,
      server: true
    });
  }
  togglePresetPin(name) {
    const next = togglePin(this.pins, name);
    if (next) this.savePins(next);
    else EventBus.$emit(`Six materials are pinned already. Unpin one to pin ${name}.`, { type: "warning" });
  }
  /** The printer's copy of a library entry, by the entry it came from or its name. */
  onPrinter(entry) {
    return this.printerPresets.find((p) => p.libraryId === entry.id) ?? this.printerPresets.find((p) => samePin(p.name, entryPresetName(entry)));
  }
  get heaterNames() {
    return (this.$store.getters["printer/getHeaters"] ?? []).map((h) => h.name);
  }
  /** A library entry as a new preset for this printer's heaters. */
  presetFor(entry) {
    const bed = this.heaterNames.includes("heater_bed") || !this.heaterNames.length ? "heater_bed" : null;
    return presetFromEntry(entry, "extruder", bed);
  }
  /** Carbon- and glass-filled materials need a hardened nozzle: ask first. */
  async confirmAbrasive(entry) {
    if (!entry.abrasive) return true;
    return await this.$confirm(
      `${entryPresetName(entry)} is filled with carbon or glass fibre, which wears a brass nozzle out quickly. Only print it with a hardened steel nozzle fitted.`,
      { title: "This needs a hardened nozzle", buttonTrueText: "Add it anyway" }
    );
  }
  async addEntry(entry) {
    if (this.onPrinter(entry)) return false;
    if (!await this.confirmAbrasive(entry)) return false;
    await this.$store.dispatch("config/updatePreset", this.presetFor(entry));
    EventBus.$emit(`${entryPresetName(entry)} is on ${this.printerLabel}.`, { timeout: 2500 });
    return true;
  }
  /** Saved presets keep their pin when renamed. */
  async savePreset(preset, previousName) {
    await this.$store.dispatch("config/updatePreset", preset);
    if (previousName && !samePin(previousName, preset.name) && this.presetPinned(previousName)) {
      this.savePins(renamePin(this.pins, previousName, preset.name));
    }
  }
  async deletePreset(preset) {
    await this.$store.dispatch("config/removePreset", preset);
    if (this.presetPinned(preset.name)) this.savePins(this.pins.filter((p) => !samePin(p, preset.name)));
  }
};
MaterialLibraryMixin = __decorateClass([
  Component({})
], MaterialLibraryMixin);
export {
  MaterialLibraryMixin as default
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm1hdGVyaWFsLWxpYnJhcnkudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHsgQ29tcG9uZW50LCBNaXhpbnMgfSBmcm9tICd2dWUtcHJvcGVydHktZGVjb3JhdG9yJ1xuaW1wb3J0IFN0YXRlTWl4aW4gZnJvbSAnLi9zdGF0ZSdcbmltcG9ydCB0eXBlIHsgVGVtcGVyYXR1cmVQcmVzZXQgfSBmcm9tICdAL3N0b3JlL2NvbmZpZy90eXBlcydcbmltcG9ydCB0eXBlIHsgSGVhdGVyIH0gZnJvbSAnQC9zdG9yZS9wcmludGVyL3R5cGVzJ1xuaW1wb3J0IHsgRXZlbnRCdXMgfSBmcm9tICdAL2V2ZW50QnVzJ1xuaW1wb3J0IHsgcHJpbnRlck5hbWVQYXJ0cyB9IGZyb20gJ0AvdXRpbC9wcmludGVyLW5hbWUnXG5pbXBvcnQgeyBlbnRyeVByZXNldE5hbWUsIG1hdGVyaWFsTGlicmFyeSwgcHJlc2V0RnJvbUVudHJ5LCB0eXBlIExpYnJhcnlFbnRyeSB9IGZyb20gJ0Avc2VydmljZXMvbWF0ZXJpYWxzL2xpYnJhcnknXG5pbXBvcnQgeyBpc1Bpbm5lZCwgcGlubmVkTmFtZXMsIHJlbmFtZVBpbiwgc2FtZVBpbiwgdG9nZ2xlUGluLCBNQVhfUElOUyB9IGZyb20gJ0Avc2VydmljZXMvbWF0ZXJpYWxzL3BpbnMnXG5cbmV4cG9ydCB0eXBlIExpYnJhcnlTdGF0ZSA9ICdsb2FkaW5nJyB8ICdyZWFkeScgfCAnb2ZmbGluZSdcblxuLyoqXG4gKiBUaGUgcHJpbnRlcidzIG1hdGVyaWFscyBhbmQgdGhlIGxpYnJhcnksIHNoYXJlZCBieSBTZXR0aW5ncyDigLogTWF0ZXJpYWxzLFxuICogdGhlIEFkZC1hLW1hdGVyaWFsIHBvcHVwIGFuZCB0aGUgcHJlc2V0IHNoZWV0OiB3aGF0IGlzIG9uIHRoZSBwcmludGVyLFxuICogd2hhdCBpcyBwaW5uZWQsIGFuZCBhZGRpbmcgYSBsaWJyYXJ5IGVudHJ5IGFzIGEgcHJpbnRlci1sb2NhbCBjb3B5LlxuICovXG5AQ29tcG9uZW50KHt9KVxuZXhwb3J0IGRlZmF1bHQgY2xhc3MgTWF0ZXJpYWxMaWJyYXJ5TWl4aW4gZXh0ZW5kcyBNaXhpbnMoU3RhdGVNaXhpbikge1xuICBsaWJyYXJ5RW50cmllczogTGlicmFyeUVudHJ5W10gPSBbXVxuICBsaWJyYXJ5U3RhdGU6IExpYnJhcnlTdGF0ZSA9ICdsb2FkaW5nJ1xuXG4gIGFzeW5jIGxvYWRMaWJyYXJ5ICgpIHtcbiAgICB0aGlzLmxpYnJhcnlTdGF0ZSA9ICdsb2FkaW5nJ1xuICAgIHRyeSB7XG4gICAgICB0aGlzLmxpYnJhcnlFbnRyaWVzID0gYXdhaXQgbWF0ZXJpYWxMaWJyYXJ5LmxvYWQoKVxuICAgICAgdGhpcy5saWJyYXJ5U3RhdGUgPSAncmVhZHknXG4gICAgfSBjYXRjaCB7XG4gICAgICB0aGlzLmxpYnJhcnlTdGF0ZSA9ICdvZmZsaW5lJ1xuICAgIH1cbiAgfVxuXG4gIGdldCBwcmludGVyTGFiZWwgKCk6IHN0cmluZyB7XG4gICAgcmV0dXJuIHByaW50ZXJOYW1lUGFydHModGhpcy4kc3RvcmUuZ2V0dGVyc1snY29uZmlnL2dldERpc3BsYXlOYW1lJ10gYXMgc3RyaW5nKS5uYW1lXG4gIH1cblxuICBnZXQgcHJpbnRlclByZXNldHMgKCk6IFRlbXBlcmF0dXJlUHJlc2V0W10ge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydjb25maWcvZ2V0VGVtcFByZXNldHMnXSBhcyBUZW1wZXJhdHVyZVByZXNldFtdXG4gIH1cblxuICBnZXQgcGlucyAoKTogc3RyaW5nW10ge1xuICAgIHJldHVybiBwaW5uZWROYW1lcyh0aGlzLiRzdG9yZS5zdGF0ZS5jb25maWcudWlTZXR0aW5ncy5nZW5lcmFsLnBpbm5lZE1hdGVyaWFscylcbiAgfVxuXG4gIGdldCBwaW5zRnVsbCAoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMucGlucy5sZW5ndGggPj0gTUFYX1BJTlNcbiAgfVxuXG4gIHByZXNldFBpbm5lZCAobmFtZTogc3RyaW5nKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIGlzUGlubmVkKHRoaXMucGlucywgbmFtZSlcbiAgfVxuXG4gIHNhdmVQaW5zIChuYW1lczogc3RyaW5nW10pIHtcbiAgICB0aGlzLiRzdG9yZS5kaXNwYXRjaCgnY29uZmlnL3NhdmVCeVBhdGgnLCB7XG4gICAgICBwYXRoOiAndWlTZXR0aW5ncy5nZW5lcmFsLnBpbm5lZE1hdGVyaWFscycsIHZhbHVlOiBuYW1lcywgc2VydmVyOiB0cnVlXG4gICAgfSlcbiAgfVxuXG4gIHRvZ2dsZVByZXNldFBpbiAobmFtZTogc3RyaW5nKSB7XG4gICAgY29uc3QgbmV4dCA9IHRvZ2dsZVBpbih0aGlzLnBpbnMsIG5hbWUpXG4gICAgaWYgKG5leHQpIHRoaXMuc2F2ZVBpbnMobmV4dClcbiAgICBlbHNlIEV2ZW50QnVzLiRlbWl0KGBTaXggbWF0ZXJpYWxzIGFyZSBwaW5uZWQgYWxyZWFkeS4gVW5waW4gb25lIHRvIHBpbiAke25hbWV9LmAsIHsgdHlwZTogJ3dhcm5pbmcnIH0pXG4gIH1cblxuICAvKiogVGhlIHByaW50ZXIncyBjb3B5IG9mIGEgbGlicmFyeSBlbnRyeSwgYnkgdGhlIGVudHJ5IGl0IGNhbWUgZnJvbSBvciBpdHMgbmFtZS4gKi9cbiAgb25QcmludGVyIChlbnRyeTogTGlicmFyeUVudHJ5KTogVGVtcGVyYXR1cmVQcmVzZXQgfCB1bmRlZmluZWQge1xuICAgIHJldHVybiB0aGlzLnByaW50ZXJQcmVzZXRzLmZpbmQocCA9PiBwLmxpYnJhcnlJZCA9PT0gZW50cnkuaWQpID8/XG4gICAgICB0aGlzLnByaW50ZXJQcmVzZXRzLmZpbmQocCA9PiBzYW1lUGluKHAubmFtZSwgZW50cnlQcmVzZXROYW1lKGVudHJ5KSkpXG4gIH1cblxuICBnZXQgaGVhdGVyTmFtZXMgKCk6IHN0cmluZ1tdIHtcbiAgICByZXR1cm4gKCh0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldEhlYXRlcnMnXSBhcyBIZWF0ZXJbXSB8IHVuZGVmaW5lZCkgPz8gW10pLm1hcChoID0+IGgubmFtZSlcbiAgfVxuXG4gIC8qKiBBIGxpYnJhcnkgZW50cnkgYXMgYSBuZXcgcHJlc2V0IGZvciB0aGlzIHByaW50ZXIncyBoZWF0ZXJzLiAqL1xuICBwcmVzZXRGb3IgKGVudHJ5OiBMaWJyYXJ5RW50cnkpOiBUZW1wZXJhdHVyZVByZXNldCB7XG4gICAgY29uc3QgYmVkID0gdGhpcy5oZWF0ZXJOYW1lcy5pbmNsdWRlcygnaGVhdGVyX2JlZCcpIHx8ICF0aGlzLmhlYXRlck5hbWVzLmxlbmd0aCA/ICdoZWF0ZXJfYmVkJyA6IG51bGxcbiAgICByZXR1cm4gcHJlc2V0RnJvbUVudHJ5KGVudHJ5LCAnZXh0cnVkZXInLCBiZWQpXG4gIH1cblxuICAvKiogQ2FyYm9uLSBhbmQgZ2xhc3MtZmlsbGVkIG1hdGVyaWFscyBuZWVkIGEgaGFyZGVuZWQgbm96emxlOiBhc2sgZmlyc3QuICovXG4gIGFzeW5jIGNvbmZpcm1BYnJhc2l2ZSAoZW50cnk6IExpYnJhcnlFbnRyeSk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICAgIGlmICghZW50cnkuYWJyYXNpdmUpIHJldHVybiB0cnVlXG4gICAgcmV0dXJuIGF3YWl0IHRoaXMuJGNvbmZpcm0oXG4gICAgICBgJHtlbnRyeVByZXNldE5hbWUoZW50cnkpfSBpcyBmaWxsZWQgd2l0aCBjYXJib24gb3IgZ2xhc3MgZmlicmUsIHdoaWNoIHdlYXJzIGEgYnJhc3Mgbm96emxlIG91dCBxdWlja2x5LiBPbmx5IHByaW50IGl0IHdpdGggYSBoYXJkZW5lZCBzdGVlbCBub3p6bGUgZml0dGVkLmAsXG4gICAgICB7IHRpdGxlOiAnVGhpcyBuZWVkcyBhIGhhcmRlbmVkIG5venpsZScsIGJ1dHRvblRydWVUZXh0OiAnQWRkIGl0IGFueXdheScgfVxuICAgICkgYXMgYm9vbGVhblxuICB9XG5cbiAgYXN5bmMgYWRkRW50cnkgKGVudHJ5OiBMaWJyYXJ5RW50cnkpOiBQcm9taXNlPGJvb2xlYW4+IHtcbiAgICBpZiAodGhpcy5vblByaW50ZXIoZW50cnkpKSByZXR1cm4gZmFsc2VcbiAgICBpZiAoIShhd2FpdCB0aGlzLmNvbmZpcm1BYnJhc2l2ZShlbnRyeSkpKSByZXR1cm4gZmFsc2VcbiAgICBhd2FpdCB0aGlzLiRzdG9yZS5kaXNwYXRjaCgnY29uZmlnL3VwZGF0ZVByZXNldCcsIHRoaXMucHJlc2V0Rm9yKGVudHJ5KSlcbiAgICBFdmVudEJ1cy4kZW1pdChgJHtlbnRyeVByZXNldE5hbWUoZW50cnkpfSBpcyBvbiAke3RoaXMucHJpbnRlckxhYmVsfS5gLCB7IHRpbWVvdXQ6IDI1MDAgfSlcbiAgICByZXR1cm4gdHJ1ZVxuICB9XG5cbiAgLyoqIFNhdmVkIHByZXNldHMga2VlcCB0aGVpciBwaW4gd2hlbiByZW5hbWVkLiAqL1xuICBhc3luYyBzYXZlUHJlc2V0IChwcmVzZXQ6IFRlbXBlcmF0dXJlUHJlc2V0LCBwcmV2aW91c05hbWU/OiBzdHJpbmcpIHtcbiAgICBhd2FpdCB0aGlzLiRzdG9yZS5kaXNwYXRjaCgnY29uZmlnL3VwZGF0ZVByZXNldCcsIHByZXNldClcbiAgICBpZiAocHJldmlvdXNOYW1lICYmICFzYW1lUGluKHByZXZpb3VzTmFtZSwgcHJlc2V0Lm5hbWUpICYmIHRoaXMucHJlc2V0UGlubmVkKHByZXZpb3VzTmFtZSkpIHtcbiAgICAgIHRoaXMuc2F2ZVBpbnMocmVuYW1lUGluKHRoaXMucGlucywgcHJldmlvdXNOYW1lLCBwcmVzZXQubmFtZSkpXG4gICAgfVxuICB9XG5cbiAgYXN5bmMgZGVsZXRlUHJlc2V0IChwcmVzZXQ6IFRlbXBlcmF0dXJlUHJlc2V0KSB7XG4gICAgYXdhaXQgdGhpcy4kc3RvcmUuZGlzcGF0Y2goJ2NvbmZpZy9yZW1vdmVQcmVzZXQnLCBwcmVzZXQpXG4gICAgaWYgKHRoaXMucHJlc2V0UGlubmVkKHByZXNldC5uYW1lKSkgdGhpcy5zYXZlUGlucyh0aGlzLnBpbnMuZmlsdGVyKHAgPT4gIXNhbWVQaW4ocCwgcHJlc2V0Lm5hbWUpKSlcbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7O0FBQUEsU0FBUyxXQUFXLGNBQWM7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