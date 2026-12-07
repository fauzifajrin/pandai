import { defineConfig } from 'vitest/config'

try {
  process.loadEnvFile('../../.env')
} catch {
  // CI passes env vars directly.
}

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], env: { NODE_ENV: 'test' } },
})
