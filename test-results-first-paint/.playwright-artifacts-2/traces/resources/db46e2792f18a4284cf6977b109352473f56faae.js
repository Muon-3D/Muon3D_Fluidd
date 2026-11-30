import { lanLinkAvailability, nearbyHost, sameLanPrinter, sameNamedPrinter } from "/src/services/muon-cloud/discovery.ts";
import { isPrinter } from "/src/services/muon-ble/nearby.ts";
function cloudRow(key, name, host, linked, mine, cloudId, lan) {
  const status = !linked ? "not linked to an account" : mine ? "in your account" : "linked to another account";
  return {
    key,
    name,
    host,
    meta: `${host ?? "address unknown"} · ${status}`,
    status,
    linked,
    canLink: !linked,
    cloudId,
    lan,
    action: "open"
  };
}
function heardAs(p) {
  return p.display || p.localName;
}
function nearbyNote(p, what) {
  const busy = p.advert?.busy ? " · busy with another device" : "";
  return `${what ? `${what} · ` : ""}nearby${busy}`;
}
export function searchRows(sources) {
  const { found, cloud, nearby, account, email } = sources;
  const isMine = (id) => account.some((p) => p.id === id);
  const rows = [];
  for (const l of found) {
    const c = cloud.find((x) => sameLanPrinter(l, x.printerId, x.name));
    if (c) {
      rows.push(cloudRow(c.printerId, l.name, l.host, c.linked, isMine(c.printerId), c.printerId, l));
      continue;
    }
    const linked = l.link.phase === "linked";
    const mine = linked && !!l.link.account && l.link.account === email;
    const { canShow, note } = lanLinkAvailability(l.link);
    rows.push({
      key: l.host,
      name: l.name,
      host: l.host,
      meta: `${l.host} · ${linked ? mine ? "in your account" : "linked to an account" : note}`,
      status: note,
      linked,
      canLink: canShow,
      lan: l,
      action: "open"
    });
  }
  for (const c of cloud) {
    if (found.some((l) => sameLanPrinter(l, c.printerId, c.name))) continue;
    rows.push(cloudRow(c.printerId, c.name, nearbyHost(c.localAddrs), c.linked, isMine(c.printerId), c.printerId));
  }
  for (const p of nearby) {
    const same = rows.find((r) => r.cloudId && isPrinter(p, r.cloudId) || !!r.lan?.endpointId && isPrinter(p, r.lan.endpointId) || !r.cloudId && !!r.lan && !r.lan.endpointId && !!p.localName && sameNamedPrinter(p.localName, r.lan.name));
    if (same) {
      if (!same.nearby) {
        same.nearby = p;
        same.meta = `${same.meta} · nearby`;
        if (!same.host && same.cloudId && isMine(same.cloudId)) same.action = "open-bluetooth";
      }
      continue;
    }
    const owned = account.find((a) => isPrinter(p, a.id));
    if (owned) {
      rows.push({
        key: owned.id,
        name: owned.name,
        host: null,
        meta: nearbyNote(p, "In your account"),
        status: "in your account",
        linked: true,
        canLink: false,
        cloudId: owned.id,
        nearby: p,
        // Online: the relay, which leaves the printer's one Bluetooth slot free.
        action: owned.online ? "open-cloud" : "open-bluetooth"
      });
      continue;
    }
    const setUp = p.advert ? !p.advert.unclaimed : null;
    rows.push({
      key: `ble:${p.deviceId}`,
      name: heardAs(p),
      host: null,
      meta: nearbyNote(p, setUp === null ? null : setUp ? "Set up" : "New"),
      status: setUp ? "set up, and not on this network" : setUp === null ? "nearby" : "not set up yet",
      linked: false,
      canLink: false,
      nearby: p,
      // Unknown (no advertisement) is tried as new: the printer refuses a
      // stranger once it is set up, and the setup flow says so.
      action: setUp ? "nearby-info" : "set-up",
      // No advertisement (a chooser pick): not known to be new, so Connect over Bluetooth first (KAN-4828).
      ...setUp === null ? { checkFirst: true } : {}
    });
  }
  return rows;
}

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbInNlYXJjaFJvd3MudHMiXSwic291cmNlc0NvbnRlbnQiOlsiLyoqXG4gKiBXZWxjb21lJ3Mgb25lIHByaW50ZXIgbGlzdCAoQURSIDAwMzI7IEtBTi00MzQpOiB3aGF0IHRoZSBMQU4gc3dlZXAgZm91bmQsXG4gKiB3aGF0IHRoZSBNdW9uM0Qgc2VydmljZSBzZWVzIG9uIHRoaXMgbmV0d29yaywgYW5kIHdoYXQgdGhpcyBwYWdlIGhlYXJkIG92ZXJcbiAqIEJsdWV0b290aCwgb25lIHJvdyBwZXIgcHJpbnRlci5cbiAqXG4gKiBCZWZvcmUgaXRzIFdpLUZpIGlzIHNldCwgYW4gTTEgaXMgb24gbm9ib2R5J3MgbmV0d29yazogdGhpcyBwYWdlIGZpbmRzIGl0XG4gKiBvdmVyIEJsdWV0b290aCBvciBub3QgYXQgYWxsLiBTbyBhIHByaW50ZXIgaGVhcmQgbmVhcmJ5IGxpc3RzIHdpdGggdGhlIHJlc3QsXG4gKiBhbmQgdGhlIGxpbmUgdW5kZXIgaXRzIG5hbWUgc2F5cyB3aGVyZSBpdCB3YXMgZm91bmQuIEEgcHJpbnRlciBib3RoIG9uIHRoaXNcbiAqIG5ldHdvcmsgYW5kIG5lYXJieSBsaXN0cyBvbmNlLlxuICpcbiAqIEpvaW5zOiB0aGUgc2VydmljZSdzIHByaW50ZXIgaWQgaXMgdGhlIHByaW50ZXIncyBFbmRwb2ludElkLCB3aGljaCBgSU5GT2BcbiAqIG5hbWVzLCB0aGUgYWR2ZXJ0aXNlbWVudCBzdGFydHMgYW5kIGAvc2VydmVyL211b24vaWRlbnRpdHlgIHB1Ymxpc2hlc1xuICogKEtBTi00MDMpLiBBIHByaW50ZXIgd2hvc2Ugc29mdHdhcmUgcHJlZGF0ZXMgdGhhdCBoYXMgb25seSBhIG5hbWUsIGFuZCB0aGVcbiAqIHByaW50ZXIgYWR2ZXJ0aXNlcyB0aGUgc2FtZSBuYW1lIGl0cyBzY3JlZW4gc2hvd3MgKGB3YWxudXQtODk4N2AgaXNcbiAqIFwiV2FsbnV0IMK3IDg5ODdcIiwgQURSIDAwMzIgRDYpLlxuICovXG5pbXBvcnQgdHlwZSB7IENsb3VkUHJpbnRlciB9IGZyb20gJy4vYXBpJ1xuaW1wb3J0IHsgbGFuTGlua0F2YWlsYWJpbGl0eSwgbmVhcmJ5SG9zdCwgc2FtZUxhblByaW50ZXIsIHNhbWVOYW1lZFByaW50ZXIsIHR5cGUgQ2xvdWROZWFyYnlQcmludGVyLCB0eXBlIExhblByaW50ZXIgfSBmcm9tICcuL2Rpc2NvdmVyeSdcbmltcG9ydCB7IGlzUHJpbnRlciwgdHlwZSBOZWFyYnlQcmludGVyIH0gZnJvbSAnQC9zZXJ2aWNlcy9tdW9uLWJsZS9uZWFyYnknXG5cbi8qKlxuICogV2hhdCBhIHJvdydzIG1haW4gYnV0dG9uIGRvZXM6XG4gKiAtIGBvcGVuYDogdGhpcyBuZXR3b3JrLCBhdCBgaG9zdGAuXG4gKiAtIGBvcGVuLWNsb3VkYDogYSBwcmludGVyIG9uIHRoZSBhY2NvdW50LCB0aHJvdWdoIHRoZSBzZXJ2aWNlJ3MgcmVsYXkuXG4gKiAtIGBvcGVuLWJsdWV0b290aGA6IGEgcHJpbnRlciBvbiB0aGUgYWNjb3VudCB3aXRoIG5vIFdpLUZpLCBvdmVyIEJsdWV0b290aC5cbiAqIC0gYHNldC11cGA6IGEgbmV3IHByaW50ZXIgaGVhcmQgbmVhcmJ5LlxuICogLSBgbmVhcmJ5LWluZm9gOiBhIHNldC11cCBwcmludGVyIGhlYXJkIG5lYXJieSB0aGF0IHRoaXMgcGFnZSBjYW5ub3Qgb3Blbi5cbiAqL1xuZXhwb3J0IHR5cGUgUm93QWN0aW9uID0gJ29wZW4nIHwgJ29wZW4tY2xvdWQnIHwgJ29wZW4tYmx1ZXRvb3RoJyB8ICdzZXQtdXAnIHwgJ25lYXJieS1pbmZvJ1xuXG5leHBvcnQgaW50ZXJmYWNlIFNlYXJjaFJvdyB7XG4gIC8qKiBBIG5lYXJieSBwcmludGVyIHdpdGggbm8gYWR2ZXJ0aXNlbWVudDogYXNrIHRoZSBwcmludGVyIHdoZXRoZXIgaXQgaXMgc2V0IHVwIGJlZm9yZSBvZmZlcmluZyBzZXR1cC4gKi9cbiAgY2hlY2tGaXJzdD86IGJvb2xlYW47XG4gIGtleTogc3RyaW5nO1xuICBuYW1lOiBzdHJpbmc7XG4gIC8qKiBJdHMgYWRkcmVzcyBvbiB0aGlzIG5ldHdvcmssIHdoZW4ga25vd24uICovXG4gIGhvc3Q6IHN0cmluZyB8IG51bGw7XG4gIG1ldGE6IHN0cmluZztcbiAgLyoqIFdoeSBpdCBjYW4gb3IgY2Fubm90IGJlIGxpbmtlZCwgaW4gd29yZHMuICovXG4gIHN0YXR1czogc3RyaW5nO1xuICBsaW5rZWQ6IGJvb2xlYW47XG4gIGNhbkxpbms6IGJvb2xlYW47XG4gIC8qKiBTZXQgd2hlbiB0aGUgc2VydmljZSBzZWVzIGl0OiB0aGUgY29kZSBpcyB0aGVuIGFza2VkIGZvciB0aHJvdWdoIHRoZSBzZXJ2aWNlLiAqL1xuICBjbG91ZElkPzogc3RyaW5nO1xuICBsYW4/OiBMYW5QcmludGVyO1xuICAvKiogU2V0IHdoZW4gdGhpcyBwYWdlIGhlYXJkIGl0IG92ZXIgQmx1ZXRvb3RoLiAqL1xuICBuZWFyYnk/OiBOZWFyYnlQcmludGVyO1xuICBhY3Rpb246IFJvd0FjdGlvbjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBTZWFyY2hTb3VyY2VzIHtcbiAgZm91bmQ6IExhblByaW50ZXJbXTtcbiAgY2xvdWQ6IENsb3VkTmVhcmJ5UHJpbnRlcltdO1xuICBuZWFyYnk6IE5lYXJieVByaW50ZXJbXTtcbiAgLyoqIFRoZSBzaWduZWQtaW4gYWNjb3VudCdzIHByaW50ZXJzLiAqL1xuICBhY2NvdW50OiBDbG91ZFByaW50ZXJbXTtcbiAgZW1haWw6IHN0cmluZyB8IG51bGw7XG59XG5cbmZ1bmN0aW9uIGNsb3VkUm93IChrZXk6IHN0cmluZywgbmFtZTogc3RyaW5nLCBob3N0OiBzdHJpbmcgfCBudWxsLCBsaW5rZWQ6IGJvb2xlYW4sIG1pbmU6IGJvb2xlYW4sIGNsb3VkSWQ6IHN0cmluZywgbGFuPzogTGFuUHJpbnRlcik6IFNlYXJjaFJvdyB7XG4gIGNvbnN0IHN0YXR1cyA9ICFsaW5rZWRcbiAgICA/ICdub3QgbGlua2VkIHRvIGFuIGFjY291bnQnXG4gICAgOiBtaW5lID8gJ2luIHlvdXIgYWNjb3VudCcgOiAnbGlua2VkIHRvIGFub3RoZXIgYWNjb3VudCdcbiAgcmV0dXJuIHtcbiAgICBrZXksXG4gICAgbmFtZSxcbiAgICBob3N0LFxuICAgIG1ldGE6IGAke2hvc3QgPz8gJ2FkZHJlc3MgdW5rbm93bid9IMK3ICR7c3RhdHVzfWAsXG4gICAgc3RhdHVzLFxuICAgIGxpbmtlZCxcbiAgICBjYW5MaW5rOiAhbGlua2VkLFxuICAgIGNsb3VkSWQsXG4gICAgbGFuLFxuICAgIGFjdGlvbjogJ29wZW4nXG4gIH1cbn1cblxuZnVuY3Rpb24gaGVhcmRBcyAocDogTmVhcmJ5UHJpbnRlcik6IHN0cmluZyB7XG4gIHJldHVybiBwLmRpc3BsYXkgfHwgcC5sb2NhbE5hbWVcbn1cblxuLyoqIFwiU2V0IHVwIMK3IG5lYXJieVwiLCB3aXRoIHRoZSBidXN5IGZsYWcgd2hlbiBhbm90aGVyIGRldmljZSBob2xkcyB0aGUgcHJpbnRlcidzIG9uZSBzbG90LiAqL1xuZnVuY3Rpb24gbmVhcmJ5Tm90ZSAocDogTmVhcmJ5UHJpbnRlciwgd2hhdDogc3RyaW5nIHwgbnVsbCk6IHN0cmluZyB7XG4gIGNvbnN0IGJ1c3kgPSBwLmFkdmVydD8uYnVzeSA/ICcgwrcgYnVzeSB3aXRoIGFub3RoZXIgZGV2aWNlJyA6ICcnXG4gIHJldHVybiBgJHt3aGF0ID8gYCR7d2hhdH0gwrcgYCA6ICcnfW5lYXJieSR7YnVzeX1gXG59XG5cbmV4cG9ydCBmdW5jdGlvbiBzZWFyY2hSb3dzIChzb3VyY2VzOiBTZWFyY2hTb3VyY2VzKTogU2VhcmNoUm93W10ge1xuICBjb25zdCB7IGZvdW5kLCBjbG91ZCwgbmVhcmJ5LCBhY2NvdW50LCBlbWFpbCB9ID0gc291cmNlc1xuICBjb25zdCBpc01pbmUgPSAoaWQ6IHN0cmluZykgPT4gYWNjb3VudC5zb21lKHAgPT4gcC5pZCA9PT0gaWQpXG4gIGNvbnN0IHJvd3M6IFNlYXJjaFJvd1tdID0gW11cblxuICBmb3IgKGNvbnN0IGwgb2YgZm91bmQpIHtcbiAgICBjb25zdCBjID0gY2xvdWQuZmluZCh4ID0+IHNhbWVMYW5QcmludGVyKGwsIHgucHJpbnRlcklkLCB4Lm5hbWUpKVxuICAgIGlmIChjKSB7XG4gICAgICByb3dzLnB1c2goY2xvdWRSb3coYy5wcmludGVySWQsIGwubmFtZSwgbC5ob3N0LCBjLmxpbmtlZCwgaXNNaW5lKGMucHJpbnRlcklkKSwgYy5wcmludGVySWQsIGwpKVxuICAgICAgY29udGludWVcbiAgICB9XG4gICAgY29uc3QgbGlua2VkID0gbC5saW5rLnBoYXNlID09PSAnbGlua2VkJ1xuICAgIGNvbnN0IG1pbmUgPSBsaW5rZWQgJiYgISFsLmxpbmsuYWNjb3VudCAmJiBsLmxpbmsuYWNjb3VudCA9PT0gZW1haWxcbiAgICBjb25zdCB7IGNhblNob3csIG5vdGUgfSA9IGxhbkxpbmtBdmFpbGFiaWxpdHkobC5saW5rKVxuICAgIHJvd3MucHVzaCh7XG4gICAgICBrZXk6IGwuaG9zdCxcbiAgICAgIG5hbWU6IGwubmFtZSxcbiAgICAgIGhvc3Q6IGwuaG9zdCxcbiAgICAgIG1ldGE6IGAke2wuaG9zdH0gwrcgJHtsaW5rZWQgPyAobWluZSA/ICdpbiB5b3VyIGFjY291bnQnIDogJ2xpbmtlZCB0byBhbiBhY2NvdW50JykgOiBub3RlfWAsXG4gICAgICBzdGF0dXM6IG5vdGUsXG4gICAgICBsaW5rZWQsXG4gICAgICBjYW5MaW5rOiBjYW5TaG93LFxuICAgICAgbGFuOiBsLFxuICAgICAgYWN0aW9uOiAnb3BlbidcbiAgICB9KVxuICB9XG4gIGZvciAoY29uc3QgYyBvZiBjbG91ZCkge1xuICAgIGlmIChmb3VuZC5zb21lKGwgPT4gc2FtZUxhblByaW50ZXIobCwgYy5wcmludGVySWQsIGMubmFtZSkpKSBjb250aW51ZVxuICAgIHJvd3MucHVzaChjbG91ZFJvdyhjLnByaW50ZXJJZCwgYy5uYW1lLCBuZWFyYnlIb3N0KGMubG9jYWxBZGRycyksIGMubGlua2VkLCBpc01pbmUoYy5wcmludGVySWQpLCBjLnByaW50ZXJJZCkpXG4gIH1cblxuICBmb3IgKGNvbnN0IHAgb2YgbmVhcmJ5KSB7XG4gICAgLy8gQWxyZWFkeSBsaXN0ZWQgZnJvbSB0aGlzIG5ldHdvcms6IHNheSBpdCBpcyBuZWFyYnkgdG9vLlxuICAgIGNvbnN0IHNhbWUgPSByb3dzLmZpbmQociA9PlxuICAgICAgKHIuY2xvdWRJZCAmJiBpc1ByaW50ZXIocCwgci5jbG91ZElkKSkgfHxcbiAgICAgICghIXIubGFuPy5lbmRwb2ludElkICYmIGlzUHJpbnRlcihwLCByLmxhbi5lbmRwb2ludElkKSkgfHxcbiAgICAgICghci5jbG91ZElkICYmICEhci5sYW4gJiYgIXIubGFuLmVuZHBvaW50SWQgJiYgISFwLmxvY2FsTmFtZSAmJiBzYW1lTmFtZWRQcmludGVyKHAubG9jYWxOYW1lLCByLmxhbi5uYW1lKSkpXG4gICAgaWYgKHNhbWUpIHtcbiAgICAgIGlmICghc2FtZS5uZWFyYnkpIHtcbiAgICAgICAgc2FtZS5uZWFyYnkgPSBwXG4gICAgICAgIHNhbWUubWV0YSA9IGAke3NhbWUubWV0YX0gwrcgbmVhcmJ5YFxuICAgICAgICAvLyBUaGUgc2VydmljZSBzZWVzIGl0IGJ1dCB0aGlzIHBhZ2UgaGFzIG5vIGFkZHJlc3MgZm9yIGl0OiB0aGUgcmFkaW8gaXMgdGhlIHdheSBpbi5cbiAgICAgICAgaWYgKCFzYW1lLmhvc3QgJiYgc2FtZS5jbG91ZElkICYmIGlzTWluZShzYW1lLmNsb3VkSWQpKSBzYW1lLmFjdGlvbiA9ICdvcGVuLWJsdWV0b290aCdcbiAgICAgIH1cbiAgICAgIGNvbnRpbnVlXG4gICAgfVxuICAgIGNvbnN0IG93bmVkID0gYWNjb3VudC5maW5kKGEgPT4gaXNQcmludGVyKHAsIGEuaWQpKVxuICAgIGlmIChvd25lZCkge1xuICAgICAgcm93cy5wdXNoKHtcbiAgICAgICAga2V5OiBvd25lZC5pZCxcbiAgICAgICAgbmFtZTogb3duZWQubmFtZSxcbiAgICAgICAgaG9zdDogbnVsbCxcbiAgICAgICAgbWV0YTogbmVhcmJ5Tm90ZShwLCAnSW4geW91ciBhY2NvdW50JyksXG4gICAgICAgIHN0YXR1czogJ2luIHlvdXIgYWNjb3VudCcsXG4gICAgICAgIGxpbmtlZDogdHJ1ZSxcbiAgICAgICAgY2FuTGluazogZmFsc2UsXG4gICAgICAgIGNsb3VkSWQ6IG93bmVkLmlkLFxuICAgICAgICBuZWFyYnk6IHAsXG4gICAgICAgIC8vIE9ubGluZTogdGhlIHJlbGF5LCB3aGljaCBsZWF2ZXMgdGhlIHByaW50ZXIncyBvbmUgQmx1ZXRvb3RoIHNsb3QgZnJlZS5cbiAgICAgICAgYWN0aW9uOiBvd25lZC5vbmxpbmUgPyAnb3Blbi1jbG91ZCcgOiAnb3Blbi1ibHVldG9vdGgnXG4gICAgICB9KVxuICAgICAgY29udGludWVcbiAgICB9XG4gICAgY29uc3Qgc2V0VXAgPSBwLmFkdmVydCA/ICFwLmFkdmVydC51bmNsYWltZWQgOiBudWxsXG4gICAgcm93cy5wdXNoKHtcbiAgICAgIGtleTogYGJsZToke3AuZGV2aWNlSWR9YCxcbiAgICAgIG5hbWU6IGhlYXJkQXMocCksXG4gICAgICBob3N0OiBudWxsLFxuICAgICAgbWV0YTogbmVhcmJ5Tm90ZShwLCBzZXRVcCA9PT0gbnVsbCA/IG51bGwgOiBzZXRVcCA/ICdTZXQgdXAnIDogJ05ldycpLFxuICAgICAgc3RhdHVzOiBzZXRVcCA/ICdzZXQgdXAsIGFuZCBub3Qgb24gdGhpcyBuZXR3b3JrJyA6IHNldFVwID09PSBudWxsID8gJ25lYXJieScgOiAnbm90IHNldCB1cCB5ZXQnLFxuICAgICAgbGlua2VkOiBmYWxzZSxcbiAgICAgIGNhbkxpbms6IGZhbHNlLFxuICAgICAgbmVhcmJ5OiBwLFxuICAgICAgLy8gVW5rbm93biAobm8gYWR2ZXJ0aXNlbWVudCkgaXMgdHJpZWQgYXMgbmV3OiB0aGUgcHJpbnRlciByZWZ1c2VzIGFcbiAgICAgIC8vIHN0cmFuZ2VyIG9uY2UgaXQgaXMgc2V0IHVwLCBhbmQgdGhlIHNldHVwIGZsb3cgc2F5cyBzby5cbiAgICAgIGFjdGlvbjogc2V0VXAgPyAnbmVhcmJ5LWluZm8nIDogJ3NldC11cCcsXG4gICAgICAvLyBObyBhZHZlcnRpc2VtZW50IChhIGNob29zZXIgcGljayk6IG5vdCBrbm93biB0byBiZSBuZXcsIHNvIENvbm5lY3Qgb3ZlciBCbHVldG9vdGggZmlyc3QgKEtBTi00ODI4KS5cbiAgICAgIC4uLihzZXRVcCA9PT0gbnVsbCA/IHsgY2hlY2tGaXJzdDogdHJ1ZSB9IDoge30pXG4gICAgfSlcbiAgfVxuICByZXR1cm4gcm93c1xufVxuIl0sIm1hcHBpbmdzIjoiQUFpQkEsU0FBUyxxQkFBcUIsWUFBWSxnQkFBZ0Isd0JBQWtFO0FBQzVILFNBQVMsaUJBQXFDO0FBeUM5QyxTQUFTLFNBQVUsS0FBYSxNQUFjLE1BQXFCLFFBQWlCLE1BQWUsU0FBaUIsS0FBNkI7QUFDL0ksUUFBTSxTQUFTLENBQUMsU0FDWiw2QkFDQSxPQUFPLG9CQUFvQjtBQUMvQixTQUFPO0FBQUEsSUFDTDtBQUFBLElBQ0E7QUFBQSxJQUNBO0FBQUEsSUFDQSxNQUFNLEdBQUcsUUFBUSxpQkFBaUIsTUFBTSxNQUFNO0FBQUEsSUFDOUM7QUFBQSxJQUNBO0FBQUEsSUFDQSxTQUFTLENBQUM7QUFBQSxJQUNWO0FBQUEsSUFDQTtBQUFBLElBQ0EsUUFBUTtBQUFBLEVBQ1Y7QUFDRjtBQUVBLFNBQVMsUUFBUyxHQUEwQjtBQUMxQyxTQUFPLEVBQUUsV0FBVyxFQUFFO0FBQ3hCO0FBR0EsU0FBUyxXQUFZLEdBQWtCLE1BQTZCO0FBQ2xFLFFBQU0sT0FBTyxFQUFFLFFBQVEsT0FBTyxnQ0FBZ0M7QUFDOUQsU0FBTyxHQUFHLE9BQU8sR0FBRyxJQUFJLFFBQVEsRUFBRSxTQUFTLElBQUk7QUFDakQ7QUFFTyxnQkFBUyxXQUFZLFNBQXFDO0FBQy9ELFFBQU0sRUFBRSxPQUFPLE9BQU8sUUFBUSxTQUFTLE1BQU0sSUFBSTtBQUNqRCxRQUFNLFNBQVMsQ0FBQyxPQUFlLFFBQVEsS0FBSyxPQUFLLEVBQUUsT0FBTyxFQUFFO0FBQzVELFFBQU0sT0FBb0IsQ0FBQztBQUUzQixhQUFXLEtBQUssT0FBTztBQUNyQixVQUFNLElBQUksTUFBTSxLQUFLLE9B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