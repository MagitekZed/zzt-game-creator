/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Served from https://<user>.github.io/zzt-game-creator/ on GitHub Pages.
export default defineConfig({
  base: '/zzt-game-creator/',
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        // Long-term cacheable vendor chunks; the app's own heavy panels (Code panel, Help, world map,
        // playtest overlay) are split by React.lazy at their leaf modules (BUILD-PLAN §7, Stage 4).
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'codemirror', test: /node_modules[\\/](@codemirror|@lezer|crelt|style-mod|w3c-keyname)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    // Fuzz and property tests run several seconds each; under parallel load they need headroom.
    testTimeout: 30_000,
  },
})
