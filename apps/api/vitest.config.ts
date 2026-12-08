import { defineConfig } from 'vitest/config'

try {
  process.loadEnvFile('../../.env')
} catch {
  // CI passes env vars directly.
}

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Uploads from tests go to a throwaway directory.
    env: { NODE_ENV: 'test', STORAGE_DRIVER: 'local', FILE_DIR: '/tmp/fabrikasi-test-files' },
  },
})
