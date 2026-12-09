<template>
  <div
    v-if="visible"
    class="org-switcher"
    role="group"
    aria-label="Organisation"
    data-tid="org-switcher"
    @click.stop
  >
    <div class="acct-menu__rule" />
    <span class="acct-menu__caps">Organisation</span>

    <button
      v-if="failed"
      type="button"
      class="acct-menu__item"
      role="menuitem"
      data-tid="org-retry"
      @click="retry"
    >
      Couldn't load organisations. Retry
    </button>

    <template v-else-if="orgs.length === 1">
      <div
        class="acct-menu__item org-switcher__static"
        data-tid="org-row-static"
      >
        <span class="org-switcher__name">{{ orgs[0].name }}</span>
        <span class="acct-menu__val">{{ orgs[0].my_role.label }}</span>
      </div>
    </template>

    <template v-else>
      <div
        v-if="tabOrg"
        class="org-switcher__tab-note"
        data-tid="org-tab-note"
      >
        <span>This tab: {{ tabOrg.name }}</span>
        <button
          type="button"
          class="org-switcher__link"
          data-tid="org-tab-reset"
          @click="resetTab"
        >
          Reset to default
        </button>
      </div>

      <div
        v-for="org in shown"
        :key="org.id"
        class="org-switcher__row"
      >
        <button
          type="button"
          class="acct-menu__item org-switcher__pick"
          :class="{ 'acct-menu__item--disabled': org.status === 'suspended' }"
          role="menuitemradio"
          :aria-checked="org.id === active ? 'true' : 'false'"
          :aria-disabled="org.status === 'suspended' || pending !== null ? 'true' : undefined"
          :data-tid="`org-row-${org.id}`"
          @click="pick(org.id)"
        >
          <span class="org-switcher__name">{{ org.name }}</span>
          <span class="acct-menu__val">{{ org.status === 'suspended' ? 'Suspended' : pending === org.id ? 'Switching…' : org.my_role.label }}</span>
          <frame-icon
            v-if="org.id === active"
            name="check"
            small
          />
          <span
            v-else
            class="org-switcher__check-gap"
            aria-hidden="true"
          />
        </button>
        <button
          v-if="org.id !== active && org.status !== 'suspended'"
          type="button"
          class="org-switcher__link org-switcher__tab-only"
          :aria-label="`Use ${org.name} in this tab only`"
          :data-tid="`org-tab-only-${org.id}`"
          @click="pick(org.id, true)"
        >
          This tab only
        </button>
      </div>

      <template v-if="orgs.length > LIMIT">
        <input
          v-if="expanded && orgs.length > SEARCH_OVER"
          v-model="query"
          type="search"
          class="org-switcher__search"
          placeholder="Search organisations"
          aria-label="Search organisations"
          data-tid="org-search"
        >
        <button
          type="button"
          class="acct-menu__item"
          role="menuitem"
          :aria-expanded="expanded ? 'true' : 'false'"
          data-tid="org-all"
          @click="expanded = !expanded"
        >
          {{ expanded ? 'Show fewer' : 'All organisations…' }}
        </button>
      </template>
    </template>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { EventBus } from '@/eventBus'
import { fleetOwnerEnabled, orgConsoleEnabled } from '@/services/flags'
import { loadActiveOrg, orgState, resetTabOrg, switchOrg } from '@/services/org/active'
import type { OrgBrief } from '@/services/org/types'

/** KAN-9602: the organisation switcher in Control's account menu. Draws nothing until the account has an org. */
@Component
export default class OrgSwitcher extends Vue {
  readonly LIMIT = 5
  readonly SEARCH_OVER = 7
  expanded = false
  query = ''
  pending: string | null = null

  get orgs (): OrgBrief[] {
    return orgState.orgs
  }

  get active (): string | null {
    return orgState.active
  }

  get tabOrg (): OrgBrief | undefined {
    return orgState.tab ? orgState.orgs.find(org => org.id === orgState.tab) : undefined
  }

  /** A load that failed for a reason other than "the console has no organisations route yet". */
  get failed (): boolean {
    const error = orgState.error as { status?: number } | null
    return error !== null && orgState.orgs.length === 0 && ![404, 405, 501].includes(error.status ?? 0)
  }

  get visible (): boolean {
    return (orgConsoleEnabled() || fleetOwnerEnabled()) && (orgState.orgs.length > 0 || this.failed)
  }

  get shown (): OrgBrief[] {
    if (!this.expanded) {
      // Keep the active org in view even when it sits past the limit.
      const first = this.orgs.slice(0, this.LIMIT)
      const current = this.orgs.find(org => org.id === this.active)
      return current && !first.includes(current) ? [...first.slice(0, this.LIMIT - 1), current] : first
    }
    const needle = this.query.trim().toLowerCase()
    return needle ? this.orgs.filter(org => org.name.toLowerCase().includes(needle)) : this.orgs
  }

  created () {
    loadActiveOrg()
  }

  retry () {
    loadActiveOrg()
  }

  resetTab () {
    resetTabOrg()
  }

  notify (text: string, type: 'success' | 'error') {
    EventBus.bus.$emit('flashMessage', { text, type, open: true })
  }

  async pick (id: string, tabOnly = false) {
    const org = this.orgs.find(o => o.id === id)
    if (!org || org.status === 'suspended' || this.pending !== null) return
    if (id === this.active && !(tabOnly && !this.tabOrg)) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.notify("You're offline.", 'error')
      return
    }
    this.pending = id
    try {
      await switchOrg(id, { tabOnly })
      this.notify(`Switched to ${org.name}.`, 'success')
    } catch {
      this.notify("Couldn't switch. Try again.", 'error')
    } finally {
      this.pending = null
    }
  }
}
</script>

<style lang="scss" scoped>
.org-switcher__row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.org-switcher__pick {
  flex: 1 1 auto;
  min-width: 0;
}

.org-switcher__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.org-switcher__static {
  cursor: default;
}

.org-switcher__check-gap {
  flex: none;
  width: 16px;
}

.org-switcher__tab-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 12px;
  color: var(--m3d-text-muted);
  font-size: 12px;
}

.org-switcher__link {
  flex: none;
  padding: 4px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--m3d-text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: var(--m3d-hover, var(--m3d-surface-2));
    color: var(--m3d-text);
    outline: none;
  }
}

.org-switcher__search {
  box-sizing: border-box;
  width: calc(100% - 24px);
  margin: 4px 12px;
  padding: 6px 10px;
  border: 1px solid var(--m3d-border);
  border-radius: 8px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font: inherit;
  font-size: 13px;
}

@media (max-width: 599px) {
  .org-switcher__pick {
    min-height: 56px;
  }
}
</style>
