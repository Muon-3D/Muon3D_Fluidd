<template>
  <span
    class="last-used-badge"
    aria-hidden="true"
  >Last used</span>
</template>

<style scoped>
.last-used-badge {
  position: absolute;
  z-index: 2;
  top: 0;
  right: 16px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px 0 7px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-accent);
  color: var(--m3d-on-accent);
  box-shadow: 0 0 0 3px var(--m3d-bg);
  transform: translateY(-50%);
  font: 600 11px / 20px var(--m3d-font-sans);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  white-space: nowrap;
}

.last-used-badge::before {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.75;
  content: '';
}
</style>
