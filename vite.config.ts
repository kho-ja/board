import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

const config = defineConfig({
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
                { name: 'base-ui', test: /node_modules[\\/]@base-ui[\\/]/ },
                { name: 'markdown', test: /node_modules[\\/]@tanstack[\\/]markdown[\\/]/ },
                { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/](react-router|router-core|react-query|query-core)[\\/]/ },
              ],
            },
          },
        },
      },
    },
  },
  plugins: [
    devtools({ consolePiping: { enabled: false } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
  resolve: {
    alias: {
      // Match the `@/*` tsconfig path so dev SSR (Node module runner) too.
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})

export default config
