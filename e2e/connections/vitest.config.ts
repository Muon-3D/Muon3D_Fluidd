// The unit half of the connections suite (CONNECTIONS.md): the usual setup, and every test must reach an expectation.
import { defineConfig, mergeConfig } from 'vitest/config'
import base from '../../vitest.config'

export default mergeConfig(base, defineConfig({
  test: { setupFiles: ['./e2e/connections/unit-setup.ts'] }
}))
