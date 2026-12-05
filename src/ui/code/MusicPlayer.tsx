/**
 * MusicPlayer (UI-SPEC §11.8, §23 Audio): the visible #play control — ▶ / ■
 * for the line at the caret (Alt+P) and a mute toggle for the #play volume
 * (Settings › Code). Audio only starts from a user gesture.
 */

import { useSyncExternalStore } from 'react'
import { IconButton } from '../primitives'
import { MusicIcon, MuteIcon, SquareFilledIcon, VolumeIcon } from '../icons'
import { useStore, getState } from '../../state/store'
import { musicPlayer } from './music'
import styles from './CodePanel.module.css'

export interface MusicPlayerProps {
  /** Play (or stop) the #play line at the caret. */
  readonly onToggle: () => void
  /** The caret is on a #play line. */
  readonly canPlay: boolean
  readonly shortcut?: string
}

let lastVolume = 0.2

export function MusicPlayer({ onToggle, canPlay, shortcut }: MusicPlayerProps) {
  const player = musicPlayer()
  const playing = useSyncExternalStore(
    (cb) => player.subscribe(cb),
    () => player.current.playing,
    () => false,
  )
  const volume = useStore((s) => s.prefs.playVolume)
  const muted = volume <= 0
  const toggleMute = (): void => {
    if (muted) getState().prefs.set('playVolume', lastVolume > 0 ? lastVolume : 0.2)
    else {
      lastVolume = volume
      getState().prefs.set('playVolume', 0)
      player.stop()
    }
  }
  return (
    <span className={styles.music} data-testid="MusicPlayer">
      <IconButton
        size="sm"
        icon={playing ? <SquareFilledIcon /> : <MusicIcon />}
        label={playing ? 'Stop the music' : 'Play the #play line at the caret'}
        shortcut={shortcut}
        pressed={playing}
        disabled={!playing && (!canPlay || muted)}
        disabledReason={muted ? '#play preview is muted' : 'Put the caret on a #play line'}
        onClick={onToggle}
      />
      <IconButton
        size="sm"
        icon={muted ? <MuteIcon /> : <VolumeIcon />}
        label={muted ? 'Unmute #play preview' : `Mute #play preview (volume ${Math.round(volume * 100)}%)`}
        pressed={muted}
        onClick={toggleMute}
      />
    </span>
  )
}
