/**
 * TutorialEngine (UI-SPEC §18.3–18.5): headless. Mounted once by the shell
 * (floating layer); it starts the store subscriptions in ./engine (first-run
 * Welcome sheet, session count, tour step detectors, tips) and renders the
 * tip card. The coach card, spotlight and celebration are separate exports.
 */

import { useEffect, type ReactElement } from 'react'
import { appStore } from '../../../state/store'
import { startTutorialEngine } from './engine'
import type { EngineOptions } from './engine'
import { TipCard } from './TipCard'
import { tutorialStore } from './tutorialStore'

let refs = 0
let stopEngine: (() => void) | null = null

export interface TutorialEngineProps {
  /** Test hook: engine timings (read when the first instance mounts). */
  readonly options?: EngineOptions
}

export function TutorialEngine({ options }: TutorialEngineProps = {}): ReactElement {
  useEffect(() => {
    // One engine per app, however often the shell mounts this (StrictMode, layout changes).
    refs++
    if (refs === 1) stopEngine = startTutorialEngine(appStore, tutorialStore, options)
    return () => {
      refs--
      if (refs === 0 && stopEngine) {
        stopEngine()
        stopEngine = null
      }
    }
  }, [options])
  return <TipCard />
}
