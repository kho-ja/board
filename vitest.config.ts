import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const alias = {
  '#': fileURLToPath(new URL('./src', import.meta.url)),
  '@': fileURLToPath(new URL('./src', import.meta.url)),
}

const domUnitTests = [
  'src/lib/ai/selection.test.ts',
  'src/lib/auth/auth.client.test.ts',
  'src/lib/chat/history.test.ts',
  'src/lib/chat/approval-expiry.test.ts',
]

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'node',
          environment: 'node',
          isolate: false,
          include: ['src/**/*.test.ts'],
          exclude: domUnitTests,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx', ...domUnitTests],
        },
      },
    ],
  },
})
