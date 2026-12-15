import { defineConfig } from 'vitest/config'

export default defineConfig({
  server: {
    allowedHosts: ["dev.ares.uy"],
  },
  build: {
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules/,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'happy-dom',
    setupFiles: ['src/test/setup.ts'],
    env: { VITE_API_URL: 'https://api.test', VITE_NOMINATIM_URL: 'https://nominatim.test/search' },
    restoreMocks: true,
    unstubGlobals: true,
  },
  // Silence Bootstrap's Sass deprecation warnings
  css: {
    preprocessorOptions: {
      scss: {
        silenceDeprecations: [
          'import',
          'if-function',
          'color-functions',
          'global-builtin',
        ],
      } as object,
    },
  },
})