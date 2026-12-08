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
    // No real email either: tests that send one plug in their own sender.
    env: {
      NODE_ENV: 'test',
      STORAGE_DRIVER: 'local',
      FILE_DIR: '/tmp/fabrikasi-test-files',
      EMAIL_TRANSPORT: 'resend',
      RESEND_API_KEY: '',
      EMAIL_FROM: '',
    },
  },
})
