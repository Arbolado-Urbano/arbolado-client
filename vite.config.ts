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
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    env: {
      VITE_API_URL: 'https://api.test',
      VITE_NOMINATIM_URL: 'https://nominatim.test/search',
      VITE_GOOGLE_MAPS_STREET_VIEW_URL: 'https://streetview.test/embed?mode=streetview',
      VITE_GOOGLE_MAPS_API_KEY: 'test-key',
    },
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
  },
  // Silence Bootstrap's Sass deprecation warnings (src/styles/bootstrap.scss)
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