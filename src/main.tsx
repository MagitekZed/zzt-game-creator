import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { bootstrap } from './app/bootstrap'

// Design-system styles (WP0b): tokens, fonts, base styles. Loaded through a
// glob so the app still builds if the styles entry is absent or renamed.
const styleModules = import.meta.glob<{ preloadDosFont?: () => Promise<boolean> }>(['./ui/styles/index.ts', './ui/styles/global.css'], { eager: true })
for (const mod of Object.values(styleModules)) void mod.preloadDosFont?.()

bootstrap()

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Missing #root element')

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
