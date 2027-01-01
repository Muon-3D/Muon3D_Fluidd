import Vue from 'vue'

// Drafts belong to the inputs. Only the open bubble and local target changes
// are shared, including between a heater tile and the temperatures table.
export const numberDrafts = new Vue({ data: { active: '' } })
