import { beforeEach, expect } from 'vitest'

// A test that returns before it checks anything is not a passed test.
beforeEach(() => { expect.hasAssertions() })
