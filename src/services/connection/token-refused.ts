import Vue from 'vue'

/**
 * The socket client has stopped trying because the one-shot token was refused (401): nothing more happens by itself, so
 * the connecting screen says so at once (KAN-15084). Cleared by whatever starts or ends a connection.
 */
export const tokenRefused = Vue.observable({ now: false })
