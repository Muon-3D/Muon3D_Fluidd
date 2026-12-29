import Vue from 'vue'

// Readers on sign-in and sign-out screens need no profile client.
export const ownAvatar = Vue.observable({
  /** A blob URL for your photo, or null: the initials stand in. */
  url: null as string | null,
  /** The service has answered (a photo, or none): don't ask again. */
  loaded: false
})
