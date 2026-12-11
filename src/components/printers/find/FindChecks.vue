<template>
  <ol
    class="checks"
    data-tid="find-checks"
  >
    <li
      v-for="(check, i) in checks"
      :key="check.id"
      class="checks__item"
      :data-tid="`find-check-${check.id}`"
    >
      <span
        class="checks__n"
        aria-hidden="true"
      >{{ i + 1 }}</span>
      <div class="checks__text">
        <b class="checks__title">{{ check.title }}</b>
        <span class="checks__fix">{{ check.fix }}</span>

        <span
          v-if="check.extra === 'browsers'"
          class="checks__chips"
        >
          <span class="checks__chip">Chrome</span>
          <span class="checks__chip">Edge</span>
          <span class="checks__chip checks__chip--no">Safari</span>
          <a
            class="checks__link"
            :href="appUrl"
            target="_blank"
            rel="noopener"
            data-tid="find-get-app-hint"
          >Get the app</a>
        </span>

        <form
          v-else-if="check.extra === 'address'"
          class="checks__addr"
          novalidate
          @submit.prevent="submitAddress"
        >
          <input
            v-model="address"
            class="checks__field"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="192.168.1.42"
            aria-label="The printer's IP address"
            data-tid="find-address"
            @input="problem = ''"
          >
          <button
            type="submit"
            class="checks__btn"
            data-tid="find-address-connect"
          >
            Connect
          </button>
          <span
            v-if="problem"
            class="checks__problem"
            role="alert"
            data-tid="find-address-problem"
          >{{ problem }}</span>
        </form>

        <button
          v-else-if="check.extra === 'setup'"
          type="button"
          class="checks__link"
          data-tid="find-setup"
          @click="$emit('setup')"
        >
          Start setup ›
        </button>
      </div>
    </li>
  </ol>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { APP_LANDING_URL } from '@/services/suite/app-links'
import { addressProblem, checkAddress, FIND_CHECKS } from './find-state'

/** The seven checks, in one vertical list: quiet numbered rows with a hairline between them. */
@Component({})
export default class FindChecks extends Vue {
  address = ''
  problem = ''

  readonly checks = FIND_CHECKS
  readonly appUrl = APP_LANDING_URL

  submitAddress () {
    const result = checkAddress(this.address)
    if (!result.ok) {
      this.problem = addressProblem(result.reason)
      return
    }
    this.$emit('address', result.host)
  }
}
</script>

<style lang="scss" scoped>
  .checks {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .checks__item {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 10px 0;
    border-top: 1px solid var(--m3d-border);

    &:first-child { border-top: 0; }
  }

  .checks__n {
    display: grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-weight: 600;
  }

  .checks__text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .checks__title { font-size: 14px; font-weight: 600; }

  .checks__fix {
    color: var(--m3d-text-muted);
    font-size: 13px;
    line-height: 18px;
  }

  .checks__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin-top: 4px;
  }

  .checks__chip {
    padding: 2px 10px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    font-size: 12px;

    &--no { color: var(--m3d-text-muted); text-decoration: line-through; }
  }

  .checks__link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--m3d-accent);
    font: inherit;
    font-size: 13px;
    text-align: left;
    text-decoration: underline;
    cursor: pointer;
  }

  .checks__addr {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-top: 4px;
  }

  .checks__field {
    flex: 1;
    min-width: 0;
    max-width: 220px;
    height: 32px;
    padding: 0 12px;
    border-radius: 10px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 13px;
    outline-offset: 2px;
  }

  .checks__btn {
    height: 32px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;

    &:hover { background: var(--m3d-hover); }
  }

  .checks__problem {
    flex-basis: 100%;
    color: var(--m3d-danger);
    font-size: 12px;
  }
</style>
