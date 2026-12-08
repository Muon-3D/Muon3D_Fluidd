<template>
  <div
    class="or-divider"
    role="separator"
    aria-label="or"
  >
    or
  </div>
</template>

<style scoped>
.or-divider {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--m3d-text-muted);
  font-size: 12px;
}

.or-divider::before,
.or-divider::after {
  flex: 1;
  height: 1px;
  background: var(--m3d-border-strong);
  content: '';
}
</style>
