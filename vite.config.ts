/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Served from https://<user>.github.io/zzt-game-creator/ on GitHub Pages.
export default defineConfig({
  base: '/zzt-game-creator/',
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    // Fuzz and property tests run several seconds each; under parallel load they need headroom.
    testTimeout: 30_000,
  },
})
