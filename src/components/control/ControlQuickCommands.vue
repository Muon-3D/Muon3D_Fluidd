<template>
  <control-card
    title="Quick commands"
    icon="bolt"
    :locked="controlLock"
    data-tid="control-quick"
  >
    <template #aside>
      <button
        v-if="commands.length > shownDefault.length"
        type="button"
        class="qc__all"
        :aria-expanded="all ? 'true' : 'false'"
        data-tid="quick-all"
        @click="all = !all"
      >
        {{ all ? 'Fewer' : 'All commands' }}
      </button>
      <a
        class="qc__arrange"
        :href="arrangeLink"
        title="Choose which quick commands show here and on Overview, on the Macros page"
        data-tid="quick-manage"
        @click.prevent="$router.push(arrangeLink)"
      >Manage in Macros</a>
    </template>

    <div
      class="qc"
      role="list"
    >
      <button
        v-for="c in shown"
        :key="c.name"
        type="button"
        role="listitem"
        class="qc__row"
        :class="{ 'qc__row--off': !!c.reason }"
        :aria-disabled="c.reason ? 'true' : undefined"
        :title="c.tooltip"
        :data-tid="`qc-${c.name}`"
        @click="runCommand(c)"
      >
        <frame-icon
          :name="c.icon"
          small
        />
        <span class="qc__text">
          <b>{{ c.label }}</b>
          <small
            v-if="c.reason"
            :data-tid="`qc-${c.name}-reason`"
          >{{ c.reason }}</small>
          <small v-else-if="c.params.length">Asks for {{ c.params.join(', ') }}</small>
        </span>
        <kbd>{{ c.name }}</kbd>
      </button>
      <p
        v-if="!commands.length"
        class="qc__none"
      >
        No macros to show here. Quick actions and Filament have the everyday ones.
      </p>
      <div
        class="qc__rule"
        role="separator"
      />
      <!-- With Klipper not running the row is no button, so that its line can hold the link to System (KAN-15025). -->
      <component
        :is="r.notRunning ? 'div' : 'button'"
        v-for="r in restarts"
        :key="r.name"
        :type="r.notRunning ? undefined : 'button'"
        role="listitem"
        class="qc__row qc__row--danger"
        :class="{ 'qc__row--off': !!r.reason }"
        :aria-disabled="r.reason ? 'true' : undefined"
        :data-tid="`qc-${r.name}`"
        @click="restartWith(r)"
      >
        <frame-icon
          name="refresh"
          small
        />
        <span class="qc__text">
          <b>{{ r.label }}</b>
          <!-- Whenever a reason shows, it has the room of the longer words, and keeps it once they have shown: no row below moves under a finger. -->
          <small
            v-if="r.reason || roomKept"
            class="qc__restart-reason"
            :data-room="notRunningWords"
          >
            <span v-if="r.notRunning">Klipper isn't running. Restart it under <a
              class="qc__system"
              :href="systemLink"
              data-tid="quick-system"
              @click.prevent.stop="$router.push(systemLink)"
            >System</a>, with "Restart Klipper service".</span>
            <span v-else>{{ r.reason }}</span>
          </small>
        </span>
        <kbd>{{ r.name }}</kbd>
      </component>
    </div>
    <p
      v-if="commandRefusal"
      class="qc__refusal"
      role="alert"
    >
      {{ commandRefusal }}
    </p>

    <form
      v-if="selected"
      class="macros__values"
      data-tid="macro-send"
      aria-label="Quick command values"
      @submit.prevent="submitMacro"
    >
      <h3>{{ selected.title }}</h3>
      <p>{{ selected.description }}</p>
      <label
        v-for="field in fields"
        :key="field.name"
        class="macros__field"
      >
        <span>{{ field.name }} · {{ field.optional ? `optional${field.defaultValue ? ` · default ${field.defaultValue}` : ' · uses the command’s own value'}` : 'required' }}</span>
        <textarea
          v-model="values[field.name]"
          rows="1"
          :aria-label="`Value ${field.name}`"
          autocomplete="off"
        />
      </label>
      <p>Sends <code>{{ preview || 'check the values' }}</code></p>
      <p
        v-if="formError"
        role="alert"
      >
        {{ formError }}
      </p>
      <button
        type="button"
        class="cbtn"
        @click="selected = null"
      >
        Cancel
      </button>
      <button
        type="submit"
        class="cbtn cbtn--primary"
        :disabled="!controlReady"
      >
        Run
      </button>
    </form>
  </control-card>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import MacroRunMixin from '@/mixins/macro-run'
import type { ShownMacro } from '@/mixins/macros'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { restartReason } from '@/services/quick-actions/model'
import { KLIPPER_NOT_RUNNING } from '@/mixins/typed-commands'
import {
  RESTART_COMMANDS, coveredElsewhere, quickCommandIcon, quickCommandLabel, quickCommandReason
} from '@/services/control/quick-commands'
import { quickCommandEligible } from '@/services/control/quick-command-picks'
import ControlCard from './ControlCard.vue'

interface QuickCommand {
  name: string
  label: string
  icon: string
  reason: string
  tooltip: string
  params: string[]
  macro: ShownMacro
}

/**
 * Quick commands: the printer's macros as rows in the top bar's Quick
 * actions style: an icon, a plain-words name, the macro as a muted hint,
 * the reason when it can't run, and the firmware restart in red below a
 * rule. What Quick actions or the Filament tile already do is left out
 * (services/control/quick-commands). Hidden macros and groups follow
 * Settings › Macros. A macro that needs values opens the values form; a
 * restart asks first, as everywhere (TypedCommandsMixin).
 */
@Component({ components: { ControlCard } })
export default class ControlQuickCommands extends Mixins(MacroRunMixin) {
  readonly TOP = 5
  all = false
  readonly notRunningWords = KLIPPER_NOT_RUNNING
  roomKept = false

  get commands (): QuickCommand[] {
    const byScore = (a: ShownMacro, b: ShownMacro) => b.score - a.score || a.name.localeCompare(b.name)
    return this.offeredMacros
      // One rule with the Overview tile and the Macros page's tick list: never the print controls (quick-command-picks).
      .filter(m => quickCommandEligible(m) && !coveredElsewhere(m.name) && !RESTART_COMMANDS.some(r => r.name === m.name.toUpperCase()))
      .sort((a, b) => Number(!!b.userGroup) - Number(!!a.userGroup) || byScore(a, b))
      .map(m => ({
        name: m.name,
        label: quickCommandLabel(m.name, m.description),
        icon: quickCommandIcon(m.group, m.name),
        reason: quickCommandReason({ controlLock: this.controlLock, busy: this.busy, printLocked: this.printLocked, disabledWhilePrinting: m.disabledWhilePrinting }),
        tooltip: this.tooltipOf(m),
        params: m.params,
        macro: m
      }))
  }

  /**
   * What shows before All commands: the ones ticked on the Macros page's Quick
   * commands section (KAN-2122), in that order, else the first few.
   */
  get shownDefault (): QuickCommand[] {
    const picks = this.quickCommandPicks
    if (picks === null) return this.commands.slice(0, this.TOP)
    const byName = new Map(this.commands.map(c => [c.name.toUpperCase(), c]))
    return picks.map(p => byName.get(p)).filter((c): c is QuickCommand => !!c)
  }

  get shown (): QuickCommand[] {
    return this.all ? this.commands : this.shownDefault
  }

  get restarts () {
    const reason = restartReason(this.restartRefusal)
    return RESTART_COMMANDS.map(r => ({ ...r, reason, notRunning: reason === KLIPPER_NOT_RUNNING }))
  }

  get systemLink (): string {
    return scopedPath('/system', activeSlug())
  }

  @Watch('restarts', { immediate: true })
  onRestarts () {
    if (this.restarts.some(r => r.notRunning)) this.roomKept = true
  }

  runCommand (c: QuickCommand) {
    // Disabled in words, not by the browser, so the reason stays readable and focusable.
    if (c.reason) return
    this.run(c.macro)
  }

  restartWith (r: { name: string, reason: string }) {
    if (r.reason) return
    this.sendTypedGcode(r.name)
  }

  get arrangeLink (): string {
    return `${scopedPath('/settings', activeSlug())}#macros`
  }
}
</script>

<style lang="scss" scoped>
  .qc {
    display: flex;
    flex-direction: column;
    margin: 0 -18px -10px;
  }

  .qc__row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 7px 18px;
    border-top: 1px solid var(--m3d-border);
    color: var(--m3d-text);
    text-align: left;

    &:first-child { border-top: 0; }
    &:hover:not(.qc__row--off) { background: var(--m3d-surface-2); }

    .frame-icon { color: var(--m3d-text-muted); }

    kbd {
      color: var(--m3d-text-subtle);
      font-family: var(--m3d-font-mono);
      font-size: 11px;
      background: none;
      box-shadow: none;
    }
  }

  .qc__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;

    b { font-weight: 600; }

    small {
      color: var(--m3d-text-subtle);
      font-size: 12px;
    }
  }

  .qc__row--off {
    cursor: default;

    b, .frame-icon { opacity: 0.55; }
  }

  .qc__rule {
    height: 0;
    margin: 0 18px;
    border-top: 1px solid var(--m3d-border-strong);
  }

  .qc__rule + .qc__row { border-top: 0; }

  // The words shown and the longer ones share one cell, so the line is as tall as the taller.
  .qc__restart-reason[data-room] {
    display: grid;

    > span, &::after { grid-area: 1 / 1; }

    &::after {
      content: attr(data-room);
      visibility: hidden;
    }
  }

  .qc__system {
    color: var(--m3d-accent);
    text-decoration: underline;
  }

  .qc__row--danger {
    b, .frame-icon { color: var(--m3d-danger); }
  }

  .qc__all,
  .qc__arrange {
    color: var(--m3d-accent);
    font-size: 13px;
    text-decoration: none;
  }

  .qc__none,
  .qc__refusal {
    margin: 8px 18px;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .qc__refusal { color: var(--m3d-danger); }

  .macros__values { border-top: 1px solid var(--m3d-border); margin-top: 12px; padding-top: 12px; }
  .macros__field { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; margin: 10px 0; font-size: 13px; }
  .macros__field textarea { background: var(--m3d-surface-2); color: var(--m3d-text); padding: 6px 10px; border-radius: 8px; width: 140px; resize: none; }
</style>
