/**
 * The app's PlaytestHost (bound to the app store) and a React context so
 * tests can provide their own host (with a fake session).
 */

import { createContext, useContext } from 'react'
import { appStore } from '../../state/store'
import { PlaytestHost } from './host'

let appHost: PlaytestHost | null = null

/** The app's host, created on first use. */
export function appPlaytestHost(): PlaytestHost {
  appHost ??= new PlaytestHost({ store: appStore })
  return appHost
}

/** null = use the app host. */
export const PlaytestHostContext = createContext<PlaytestHost | null>(null)

export function usePlaytestHost(): PlaytestHost {
  return useContext(PlaytestHostContext) ?? appPlaytestHost()
}
