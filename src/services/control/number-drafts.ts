// Only the field being edited needs to hear about commands sent by the page.
export const numberDrafts: { active?: { refuse: () => void } } = {}
