/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Served from https://<user>.github.io/zzt-game-creator/ on GitHub Pages.
export default defineConfig({
  base: '/zzt-game-creator/',
  plugins: [react()],
  build: {
    // What is left in the entry chunk (~585 kB) is the always-visible editor UI (shell, board, tools,
    // palette, inspector, boards tab, status bar). The Code panel, Help, the world map, the playtest
    // overlay, every dialog but confirm and the bottom-drawer views are lazy chunks (q-2, r4-2); moving
    // more of the first paint into another static chunk would not download less. Raised from 500 so a
    // real regression (a lazy panel pulled back into the entry through a barrel import) still warns.
    chunkSizeWarningLimit: 640,
    rolldownOptions: {
      output: {
        // Long-term cacheable vendor chunks; the app's own heavy panels (Code panel, Help, world map,
        // playtest overlay), the dialogs and the drawer views are split by React.lazy at their leaf
        // modules (BUILD-PLAN §7.1 Stage 4, §7.2 Stage 5).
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
