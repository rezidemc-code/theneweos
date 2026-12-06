import { defineConfig } from 'vitest/config'

// Unit tests for EOS's money, hire and safeguard logic. No network, no database.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
})
