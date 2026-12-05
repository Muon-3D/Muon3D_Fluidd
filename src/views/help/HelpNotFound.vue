<template>
  <section class="help-not-found">
    <h1>We couldn’t find that help page.</h1>
    <p>It may have moved.</p>
    <router-link
      class="cbtn cbtn--primary"
      to="/help"
    >
      Go to Help
    </router-link>
  </section>
</template>

<style scoped>
.help-not-found {
  max-width: 1180px;
  margin: 0 auto;
  padding: 22px 24px;
  border-radius: var(--m3d-radius-md);
  color: var(--m3d-text);
  background: var(--m3d-surface);
}

.help-not-found h1 {
  font-size: 17px;
  font-weight: 600;
}

.help-not-found p {
  margin: 6px 0 16px;
  color: var(--m3d-text-muted);
  font-size: 14px;
}

.help-not-found .cbtn--primary {
  /* Control's theme may choose white for the accent at a 3:1 ratio. */
  color: #000 !important;
  color: contrast-color(var(--m3d-accent)) !important;
}

@media (max-width: 599px) {
  .help-not-found {
    padding: 18px 16px;
  }
}
</style>
