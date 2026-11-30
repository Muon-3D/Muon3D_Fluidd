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
import OverviewMixin from "/src/mixins/overview.ts";
import { SocketActions } from "/src/api/socketActions.ts";
import { cloudState } from "/src/services/muon-cloud/state.ts";
import { isManagedApiUrl } from "/src/services/muon-cloud/origin.ts";
import { jobThumbnailPath, remoteJobThumbnail, thumbnailKey } from "/src/services/jobs/thumbnail.ts";
import { jobFacts, jobTitle, isGcodeFile, printedBefore } from "/src/services/jobs/model.ts";
let JobsMixin = class extends Mixins(OverviewMixin) {
  get root() {
    return "gcodes";
  }
  loadFiles() {
    SocketActions.serverFilesGetDirectory(this.root, this.root);
  }
  get entries() {
    return this.$store.getters["files/getDirectory"](this.root) ?? [];
  }
  get loaded() {
    return !!this.$store.getters["files/getDirectory"](this.root);
  }
  get jobFiles() {
    return this.entries.filter((e) => e.type === "file" && isGcodeFile(e.filename)).map((f) => this.toJobFile(f));
  }
  /** A G-code file from any folder's listing, as Jobs shows it. */
  toJobFile(f) {
    const printing = this.busy ? this.jobFile : "";
    const path = f.path ? `${f.path}/${f.filename}` : f.filename;
    const self = this;
    return {
      key: path,
      path,
      filename: f.filename,
      title: jobTitle(f.filename),
      facts: jobFacts(f),
      get thumbnail() {
        return self.jobPictureUrl(f);
      },
      thumbnailKey: this.jobPictureKey(f),
      printed: printedBefore(f),
      printing: !!printing && printing === path,
      modified: f.modified,
      size: f.size,
      estimated_time: f.estimated_time,
      history: f.history,
      print_start_time: f.print_start_time,
      file: f
    };
  }
  /**
   * The picture of a job: an address on this network, or, over the remote
   * route (where there is no address to link), the bytes read through the
   * transport and shown from an object URL.
   */
  jobPictureUrl(f) {
    const path = jobThumbnailPath(f, f.path);
    if (!path) return "";
    const apiUrl = this.$store.state.config.apiUrl;
    if (!isManagedApiUrl(apiUrl)) return `${apiUrl}${path}?date=${f.modified || Date.now()}`;
    return remoteJobThumbnail(
      this.remotePrinterKey,
      path,
      f.modified,
      async (p) => (await this.$httpClient.get(p, { responseType: "blob" })).data
    );
  }
  /** The remote read's key for a file's picture, or '' when it has none or is read by address. */
  jobPictureKey(f) {
    const path = jobThumbnailPath(f, f.path);
    if (!path || !isManagedApiUrl(this.$store.state.config.apiUrl)) return "";
    return thumbnailKey(this.remotePrinterKey, path, f.modified);
  }
  get remotePrinterKey() {
    return `${cloudState.account?.id ?? ""}|${cloudState.activePrinterId ?? ""}`;
  }
  get folders() {
    return this.entries.filter((e) => e.type === "directory" && e.name !== "..").length;
  }
  get freeSpace() {
    const usage = this.$store.getters["files/getUsage"];
    const free = usage?.free;
    if (!free) return null;
    return free > 1e9 ? `${(free / 1e9).toFixed(1)} GB free` : `${Math.round(free / 1e6)} MB free`;
  }
  get canQueue() {
    return this.$store.getters["server/componentSupport"]("job_queue");
  }
  /** Print now, or into the queue when the printer is busy and it has one. */
  async printOrQueue(job) {
    if (!this.controlReady) return;
    if (this.busy) {
      if (this.canQueue) await this.addToQueue(job);
      return;
    }
    await this.printAgain(job.path);
  }
  async addToQueue(job) {
    if (!this.controlReady || !this.canQueue) return;
    await SocketActions.serverJobQueuePostJob([job.path]);
  }
  async removeJob(job) {
    const target = this.commandTarget;
    const ok = await this.$confirm(`It's removed from ${this.printerName}. This can't be undone.`, { title: `Delete ${job.title}?`, buttonTrueText: "Delete", danger: true });
    if (!ok || target !== this.commandTarget || !this.controlReady) return false;
    SocketActions.serverFilesDeleteFile(`${this.root}/${job.path}`);
    return true;
  }
  downloadJob(job) {
    this.downloadFile(job.filename, job.file.path ? `${this.root}/${job.file.path}` : this.root);
  }
};
JobsMixin = __decorateClass([
  Component
], JobsMixin);
export {
  JobsMixin as default
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImpvYnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHsgQ29tcG9uZW50LCBNaXhpbnMgfSBmcm9tICd2dWUtcHJvcGVydHktZGVjb3JhdG9yJ1xuaW1wb3J0IE92ZXJ2aWV3TWl4aW4gZnJvbSAnLi9vdmVydmlldydcbmltcG9ydCB7IFNvY2tldEFjdGlvbnMgfSBmcm9tICdAL2FwaS9zb2NrZXRBY3Rpb25zJ1xuaW1wb3J0IHR5cGUgeyBBcHBGaWxlV2l0aE1ldGEsIEZpbGVCcm93c2VyRW50cnkgfSBmcm9tICdAL3N0b3JlL2ZpbGVzL3R5cGVzJ1xuaW1wb3J0IHsgY2xvdWRTdGF0ZSB9IGZyb20gJ0Avc2VydmljZXMvbXVvbi1jbG91ZC9zdGF0ZSdcbmltcG9ydCB7IGlzTWFuYWdlZEFwaVVybCB9IGZyb20gJ0Avc2VydmljZXMvbXVvbi1jbG91ZC9vcmlnaW4nXG5pbXBvcnQgeyBqb2JUaHVtYm5haWxQYXRoLCByZW1vdGVKb2JUaHVtYm5haWwsIHRodW1ibmFpbEtleSB9IGZyb20gJ0Avc2VydmljZXMvam9icy90aHVtYm5haWwnXG5pbXBvcnQgeyBqb2JGYWN0cywgam9iVGl0bGUsIGlzR2NvZGVGaWxlLCBwcmludGVkQmVmb3JlIH0gZnJvbSAnQC9zZXJ2aWNlcy9qb2JzL21vZGVsJ1xuXG4vKiogQSBHLWNvZGUgZmlsZSBvbiB0aGUgcHJpbnRlciwgYXMgSm9icyBzaG93cyBpdC4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgSm9iRmlsZSB7XG4gIGtleTogc3RyaW5nO1xuICAvKiogSXRzIHBhdGggaW4gZ2NvZGVzLywgYXMgdGhlIHByaW50ZXIgcHJpbnRzIGl0LiAqL1xuICBwYXRoOiBzdHJpbmc7XG4gIGZpbGVuYW1lOiBzdHJpbmc7XG4gIHRpdGxlOiBzdHJpbmc7XG4gIGZhY3RzOiBzdHJpbmc7XG4gIC8qKlxuICAgKiBUaGUgcGljdHVyZSdzIGFkZHJlc3MuIFJlYWQgb25seSB3aGVyZSBpdCBpcyBkcmF3bjogb3ZlciB0aGUgcmVtb3RlIHJvdXRlXG4gICAqIGVhY2ggcmVhZCBvcGVucyBhIHN0cmVhbSwgc28gYSBmaWxlIHRoYXQgaXNuJ3Qgc2hvd24gKGZpbHRlcmVkIG91dCwgaW5cbiAgICogYW5vdGhlciBmb2xkZXIpIG5ldmVyIGFza3MgZm9yIGl0cyBwaWN0dXJlLlxuICAgKi9cbiAgcmVhZG9ubHkgdGh1bWJuYWlsOiBzdHJpbmc7XG4gIC8qKiBOYW1lcyB0aGUgcGljdHVyZSdzIHJlYWQgb3ZlciB0aGUgcmVtb3RlIHJvdXRlLCBzbyBhIHJvdyB0aGF0IGlzIGdvbmUgY2FuIGRyb3AgaXQ7ICcnIHdoZW4gaXQgaGFzIG5vbmUuICovXG4gIHRodW1ibmFpbEtleTogc3RyaW5nO1xuICBwcmludGVkOiBib29sZWFuO1xuICBwcmludGluZzogYm9vbGVhbjtcbiAgbW9kaWZpZWQ6IG51bWJlcjtcbiAgc2l6ZTogbnVtYmVyO1xuICBlc3RpbWF0ZWRfdGltZT86IG51bWJlcjtcbiAgLyoqIEl0cyBsYXN0IHByaW50LCB3aGVuIGl0IGhhcyBvbmU6IHRoZSBzdG9yZSBnaXZlcyBhbiBlbXB0eSBvbmUgd2hlbiBpdCBoYXNuJ3QuICovXG4gIGhpc3Rvcnk/OiB7IGpvYl9pZD86IHN0cmluZyB9O1xuICBwcmludF9zdGFydF90aW1lPzogbnVtYmVyIHwgbnVsbDtcbiAgZmlsZTogQXBwRmlsZVdpdGhNZXRhO1xufVxuXG4vKipcbiAqIFdoYXQgSm9icycgcGFuZWxzIHNoYXJlOiB0aGUgRy1jb2RlIGZpbGVzIG9uIHRoZSBwcmludGVyIChsb2FkZWQgd2hlblxuICogdGhlIHBhZ2Ugb3BlbnMpLCB0aGVpciBwaWN0dXJlcyBhbmQgZmFjdHMsIGFuZCBwcmludGluZywgcXVldWVpbmcgYW5kXG4gKiByZW1vdmluZyB0aGVtLiBQcmludGluZyBnb2VzIHRoZSB3YXkgdGhlIGZpbGUgYnJvd3NlcidzIGRvZXMsIFNwb29sbWFuXG4gKiBkaWFsb2cgaW5jbHVkZWQuXG4gKi9cbkBDb21wb25lbnRcbmV4cG9ydCBkZWZhdWx0IGNsYXNzIEpvYnNNaXhpbiBleHRlbmRzIE1peGlucyhPdmVydmlld01peGluKSB7XG4gIGdldCByb290ICgpOiBzdHJpbmcge1xuICAgIHJldHVybiAnZ2NvZGVzJ1xuICB9XG5cbiAgbG9hZEZpbGVzICgpIHtcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlckZpbGVzR2V0RGlyZWN0b3J5KHRoaXMucm9vdCwgdGhpcy5yb290KVxuICB9XG5cbiAgZ2V0IGVudHJpZXMgKCk6IEZpbGVCcm93c2VyRW50cnlbXSB7XG4gICAgcmV0dXJuICh0aGlzLiRzdG9yZS5nZXR0ZXJzWydmaWxlcy9nZXREaXJlY3RvcnknXSh0aGlzLnJvb3QpIGFzIEZpbGVCcm93c2VyRW50cnlbXSB8IHVuZGVmaW5lZCkgPz8gW11cbiAgfVxuXG4gIGdldCBsb2FkZWQgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiAhIXRoaXMuJHN0b3JlLmdldHRlcnNbJ2ZpbGVzL2dldERpcmVjdG9yeSddKHRoaXMucm9vdClcbiAgfVxuXG4gIGdldCBqb2JGaWxlcyAoKTogSm9iRmlsZVtdIHtcbiAgICByZXR1cm4gdGhpcy5lbnRyaWVzXG4gICAgICAuZmlsdGVyKChlKTogZSBpcyBBcHBGaWxlV2l0aE1ldGEgPT4gZS50eXBlID09PSAnZmlsZScgJiYgaXNHY29kZUZpbGUoZS5maWxlbmFtZSkpXG4gICAgICAubWFwKGYgPT4gdGhpcy50b0pvYkZpbGUoZikpXG4gIH1cblxuICAvKiogQSBHLWNvZGUgZmlsZSBmcm9tIGFueSBmb2xkZXIncyBsaXN0aW5nLCBhcyBKb2JzIHNob3dzIGl0LiAqL1xuICB0b0pvYkZpbGUgKGY6IEFwcEZpbGVXaXRoTWV0YSk6IEpvYkZpbGUge1xuICAgIGNvbnN0IHByaW50aW5nID0gdGhpcy5idXN5ID8gdGhpcy5qb2JGaWxlIDogJydcbiAgICBjb25zdCBwYXRoID0gZi5wYXRoID8gYCR7Zi5wYXRofS8ke2YuZmlsZW5hbWV9YCA6IGYuZmlsZW5hbWVcbiAgICAvLyBlc2xpbnQtZGlzYWJsZS1uZXh0LWxpbmUgQHR5cGVzY3JpcHQtZXNsaW50L25vLXRoaXMtYWxpYXNcbiAgICBjb25zdCBzZWxmID0gdGhpc1xuICAgIHJldHVybiB7XG4gICAgICBrZXk6IHBhdGgsXG4gICAgICBwYXRoLFxuICAgICAgZmlsZW5hbWU6IGYuZmlsZW5hbWUsXG4gICAgICB0aXRsZTogam9iVGl0bGUoZi5maWxlbmFtZSksXG4gICAgICBmYWN0czogam9iRmFjdHMoZiksXG4gICAgICBnZXQgdGh1bWJuYWlsICgpIHsgcmV0dXJuIHNlbGYuam9iUGljdHVyZVVybChmKSB9LFxuICAgICAgdGh1bWJuYWlsS2V5OiB0aGlzLmpvYlBpY3R1cmVLZXkoZiksXG4gICAgICBwcmludGVkOiBwcmludGVkQmVmb3JlKGYgYXMgbmV2ZXIpLFxuICAgICAgcHJpbnRpbmc6ICEhcHJpbnRpbmcgJiYgcHJpbnRpbmcgPT09IHBhdGgsXG4gICAgICBtb2RpZmllZDogZi5tb2RpZmllZCxcbiAgICAgIHNpemU6IGYuc2l6ZSxcbiAgICAgIGVzdGltYXRlZF90aW1lOiBmLmVzdGltYXRlZF90aW1lLFxuICAgICAgaGlzdG9yeTogZi5oaXN0b3J5IGFzIHsgam9iX2lkPzogc3RyaW5nIH0gfCB1bmRlZmluZWQsXG4gICAgICBwcmludF9zdGFydF90aW1lOiAoZiBhcyB7IHByaW50X3N0YXJ0X3RpbWU/OiBudW1iZXIgfCBudWxsIH0pLnByaW50X3N0YXJ0X3RpbWUsXG4gICAgICBmaWxlOiBmXG4gICAgfVxuICB9XG5cbiAgLyoqXG4gICAqIFRoZSBwaWN0dXJlIG9mIGEgam9iOiBhbiBhZGRyZXNzIG9uIHRoaXMgbmV0d29yaywgb3IsIG92ZXIgdGhlIHJlbW90ZVxuICAgKiByb3V0ZSAod2hlcmUgdGhlcmUgaXMgbm8gYWRkcmVzcyB0byBsaW5rKSwgdGhlIGJ5dGVzIHJlYWQgdGhyb3VnaCB0aGVcbiAgICogdHJhbnNwb3J0IGFuZCBzaG93biBmcm9tIGFuIG9iamVjdCBVUkwuXG4gICAqL1xuICBqb2JQaWN0dXJlVXJsIChmOiBBcHBGaWxlV2l0aE1ldGEpOiBzdHJpbmcge1xuICAgIGNvbnN0IHBhdGggPSBqb2JUaHVtYm5haWxQYXRoKGYsIGYucGF0aClcbiAgICBpZiAoIXBhdGgpIHJldHVybiAnJ1xuICAgIGNvbnN0IGFwaVVybCA9IHRoaXMuJHN0b3JlLnN0YXRlLmNvbmZpZy5hcGlVcmwgYXMgc3RyaW5nXG4gICAgaWYgKCFpc01hbmFnZWRBcGlVcmwoYXBpVXJsKSkgcmV0dXJuIGAke2FwaVVybH0ke3BhdGh9P2RhdGU9JHtmLm1vZGlmaWVkIHx8IERhdGUubm93KCl9YFxuICAgIHJldHVybiByZW1vdGVKb2JUaHVtYm5haWwoXG4gICAgICB0aGlzLnJlbW90ZVByaW50ZXJLZXksXG4gICAgICBwYXRoLFxuICAgICAgZi5tb2RpZmllZCxcbiAgICAgIGFzeW5jIHAgPT4gKGF3YWl0IHRoaXMuJGh0dHBDbGllbnQuZ2V0KHAsIHsgcmVzcG9uc2VUeXBlOiAnYmxvYicgfSkpLmRhdGEgYXMgQmxvYlxuICAgIClcbiAgfVxuXG4gIC8qKiBUaGUgcmVtb3RlIHJlYWQncyBrZXkgZm9yIGEgZmlsZSdzIHBpY3R1cmUsIG9yICcnIHdoZW4gaXQgaGFzIG5vbmUgb3IgaXMgcmVhZCBieSBhZGRyZXNzLiAqL1xuICBqb2JQaWN0dXJlS2V5IChmOiBBcHBGaWxlV2l0aE1ldGEpOiBzdHJpbmcge1xuICAgIGNvbnN0IHBhdGggPSBqb2JUaHVtYm5haWxQYXRoKGYsIGYucGF0aClcbiAgICBpZiAoIXBhdGggfHwgIWlzTWFuYWdlZEFwaVVybCh0aGlzLiRzdG9yZS5zdGF0ZS5jb25maWcuYXBpVXJsIGFzIHN0cmluZykpIHJldHVybiAnJ1xuICAgIHJldHVybiB0aHVtYm5haWxLZXkodGhpcy5yZW1vdGVQcmludGVyS2V5LCBwYXRoLCBmLm1vZGlmaWVkKVxuICB9XG5cbiAgZ2V0IHJlbW90ZVByaW50ZXJLZXkgKCk6IHN0cmluZyB7XG4gICAgcmV0dXJuIGAke2Nsb3VkU3RhdGUuYWNjb3VudD8uaWQgPz8gJyd9fCR7Y2xvdWRTdGF0ZS5hY3RpdmVQcmludGVySWQgPz8gJyd9YFxuICB9XG5cbiAgZ2V0IGZvbGRlcnMgKCk6IG51bWJlciB7XG4gICAgcmV0dXJuIHRoaXMuZW50cmllcy5maWx0ZXIoZSA9PiBlLnR5cGUgPT09ICdkaXJlY3RvcnknICYmIGUubmFtZSAhPT0gJy4uJykubGVuZ3RoXG4gIH1cblxuICBnZXQgZnJlZVNwYWNlICgpOiBzdHJpbmcgfCBudWxsIHtcbiAgICBjb25zdCB1c2FnZSA9IHRoaXMuJHN0b3JlLmdldHRlcnNbJ2ZpbGVzL2dldFVzYWdlJ10gYXMgeyBmcmVlPzogbnVtYmVyIH0gfCB1bmRlZmluZWRcbiAgICBjb25zdCBmcmVlID0gdXNhZ2U/LmZyZWVcbiAgICBpZiAoIWZyZWUpIHJldHVybiBudWxsXG4gICAgcmV0dXJuIGZyZWUgPiAxZTkgPyBgJHsoZnJlZSAvIDFlOSkudG9GaXhlZCgxKX0gR0IgZnJlZWAgOiBgJHtNYXRoLnJvdW5kKGZyZWUgLyAxZTYpfSBNQiBmcmVlYFxuICB9XG5cbiAgZ2V0IGNhblF1ZXVlICgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy4kc3RvcmUuZ2V0dGVyc1snc2VydmVyL2NvbXBvbmVudFN1cHBvcnQnXSgnam9iX3F1ZXVlJykgYXMgYm9vbGVhblxuICB9XG5cbiAgLyoqIFByaW50IG5vdywgb3IgaW50byB0aGUgcXVldWUgd2hlbiB0aGUgcHJpbnRlciBpcyBidXN5IGFuZCBpdCBoYXMgb25lLiAqL1xuICBhc3luYyBwcmludE9yUXVldWUgKGpvYjogSm9iRmlsZSkge1xuICAgIGlmICghdGhpcy5jb250cm9sUmVhZHkpIHJldHVyblxuICAgIGlmICh0aGlzLmJ1c3kpIHtcbiAgICAgIGlmICh0aGlzLmNhblF1ZXVlKSBhd2FpdCB0aGlzLmFkZFRvUXVldWUoam9iKVxuICAgICAgcmV0dXJuXG4gICAgfVxuICAgIGF3YWl0IHRoaXMucHJpbnRBZ2Fpbihqb2IucGF0aClcbiAgfVxuXG4gIGFzeW5jIGFkZFRvUXVldWUgKGpvYjogSm9iRmlsZSkge1xuICAgIGlmICghdGhpcy5jb250cm9sUmVhZHkgfHwgIXRoaXMuY2FuUXVldWUpIHJldHVyblxuICAgIGF3YWl0IFNvY2tldEFjdGlvbnMuc2VydmVySm9iUXVldWVQb3N0Sm9iKFtqb2IucGF0aF0pXG4gIH1cblxuICBhc3luYyByZW1vdmVKb2IgKGpvYjogSm9iRmlsZSk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICAgIGNvbnN0IHRhcmdldCA9IHRoaXMuY29tbWFuZFRhcmdldFxuICAgIGNvbnN0IG9rID0gYXdhaXQgdGhpcy4kY29uZmlybShgSXQncyByZW1vdmVkIGZyb20gJHt0aGlzLnByaW50ZXJOYW1lfS4gVGhpcyBjYW4ndCBiZSB1bmRvbmUuYCwgeyB0aXRsZTogYERlbGV0ZSAke2pvYi50aXRsZX0/YCwgYnV0dG9uVHJ1ZVRleHQ6ICdEZWxldGUnLCBkYW5nZXI6IHRydWUgfSlcbiAgICBpZiAoIW9rIHx8IHRhcmdldCAhPT0gdGhpcy5jb21tYW5kVGFyZ2V0IHx8ICF0aGlzLmNvbnRyb2xSZWFkeSkgcmV0dXJuIGZhbHNlXG4gICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJGaWxlc0RlbGV0ZUZpbGUoYCR7dGhpcy5yb290fS8ke2pvYi5wYXRofWApXG4gICAgcmV0dXJuIHRydWVcbiAgfVxuXG4gIGRvd25sb2FkSm9iIChqb2I6IEpvYkZpbGUpIHtcbiAgICB0aGlzLmRvd25sb2FkRmlsZShqb2IuZmlsZW5hbWUsIGpvYi5maWxlLnBhdGggPyBgJHt0aGlzLnJvb3R9LyR7am9iLmZpbGUucGF0aH1gIDogdGhpcy5yb290KVxuICB9XG59XG4iXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7QUFBQSxTQUFTLFdBQVcsY0FBYztBQUNsQyxPQUFPLG1CQUFtQjtBQUMxQixTQUFTLHFCQUFxQjtBQUU5QixTQUFTLGtCQUFrQjtBQUMzQixTQUFTLHVCQUF1QjtBQUNoQyxTQUFTLGtCQUFrQixvQkFBb0Isb0JBQW9CO0FBQ25FLFNBQVMsVUFBVSxVQUFVLGFBQWEscUJBQXFCO0FBb0MvRCxJQUFxQixZQUFyQixjQUF1QyxPQUFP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