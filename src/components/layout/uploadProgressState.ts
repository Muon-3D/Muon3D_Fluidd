import Vue from 'vue'

/**
 * How many upload dialogs are open. The file browser (Configure) shows its own
 * dialog for the uploads it starts; the page-wide strip stays out of its way.
 */
export const uploadDialogs = Vue.observable({ open: 0 })
