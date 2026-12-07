/**
 * Home (UI-SPEC §15.1; no world open, app mark click): recovery banner,
 * hero (tutorial / New world / Open a .ZZT file / demo world / the original
 * worlds on the Museum of ZZT, "What is ZZT?", attract board), Continue card,
 * the example game card (Play Inkwell / Open Inkwell in the editor), Recent
 * worlds grid (arrow keys + Enter; ⋯ menu: Open, Download .ZZT, Remove
 * from list, Delete from this browser), credits.
 */

import { useEffect, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import { Button, Kbd, MenuButton } from '../primitives'
import type { MenuEntry } from '../primitives'
import { BlockerIcon, ExternalLinkIcon, FilePlusIcon, FolderOpenIcon, HomeIcon, LinkIcon, MoreIcon, PlayIcon, WarningIcon } from '../icons'
import { useCommandKeyLabel, useRegistryVersion, useRunCommand } from '../input'
import { useCommandRegistry } from '../../state/commands'
import { appStore, getState, useStore, useStoreShallow } from '../../state/store'
import { startPersistence } from '../../state/persistence/runtime'
import type { RecentEntry } from '../../state/slices/files'
import { clockTime, recentMeta, relativeTime } from './format'
import { Cp437Box, HeroAttract } from './HeroAttract'
import { WorldThumb } from './WorldThumb'
import { openStorageSettings } from './FileNotices'
import styles from './HomeScreen.module.css'

const TUTORIAL_COMMAND = 'help.restartTutorial'
const LICENCES_COMMAND = 'help.licences'
/** The world the tutorial runs in (UI-SPEC §18.3; same name as the Welcome sheet's TUTORIAL_WORLD_NAME). */
export const HOME_TUTORIAL_WORLD = 'MYFIRST'
/**
 * The Museum of ZZT page for ZZT 3.2 (Registered): Epic's archive with Town,
 * Caves, Dungeons, Underground City and the Tour (UI-SPEC §15.1). Linked, not
 * bundled: Epic's 1997 licence allows passing it on only as the complete,
 * unaltered archive (THIRD_PARTY_NOTICES.md).
 */
export const ORIGINAL_WORLDS_URL = 'https://museumofzzt.com/file/view/zzt/'

/**
 * Home "Start the 5-minute tutorial" (§18.3/§18.4): a fresh MYFIRST world, then
 * the tour (help.restartTutorial resets and starts it). Never the world that
 * happens to be in memory (e.g. the one just closed): the tour draws, places
 * and saves.
 */
export function startTutorialFromHome(run: (id: string) => unknown): void {
  const s = getState()
  s.files.newWorld({ name: HOME_TUTORIAL_WORLD })
  const o = getState().prefs.onboarding
  if (!o.welcomeDone) getState().prefs.set('onboarding', { ...o, welcomeDone: true })
  run(TUTORIAL_COMMAND)
}

function displayName(e: { readonly name: string }): string {
  return e.name || 'Untitled'
}

function RecoveryBanner() {
  const recovery = useStore((s) => s.files.recovery)
  if (!recovery) return null
  const files = () => getState().files
  return (
    <div className={styles.recovery} role="alert" data-testid="RecoveryBanner">
      <WarningIcon />
      <span className={styles.recoveryText}>
        <strong>{displayName(recovery)}</strong> has changes from {clockTime(recovery.editedAt)} that were never saved to a file.
      </span>
      <span className={styles.recoveryActions}>
        <Button size="sm" variant="primary" onClick={() => void files().recover()}>
          Restore
        </Button>
        {recovery.hasLastSaved && (
          <Button size="sm" onClick={() => void files().openLastSaved()}>
            Open last saved file
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => void files().discardRecovery()}>
          Discard
        </Button>
      </span>
    </div>
  )
}

/**
 * §15.5 storage full, on Home too (ba-1): autosave is paused, and the world
 * just left may have changes that exist only in this tab. Continue brings
 * that document back (files.openRecent resumes it); Manage storage opens
 * Settings › Storage.
 */
function StorageFullBanner({ run }: { readonly run: (id: string) => boolean }) {
  const full = useStore((s) => s.files.notices.some((n) => n.kind === 'storageFull'))
  const unstoredKey = useStore((s) => s.files.unstoredKey)
  const unstoredName = useStore((s) => (s.files.unstoredKey ? s.files.recent.find((r) => r.id === s.files.unstoredKey)?.name || 'Untitled' : null))
  if (!full && !unstoredKey) return null
  return (
    <div className={[styles.recovery, styles.storageFull].join(' ')} role="alert" data-testid="StorageFullBanner">
      <BlockerIcon />
      <span className={styles.recoveryText}>
        {unstoredKey ? (
          <>
            Browser storage is full. The latest changes to <strong>{unstoredName}</strong> are only in this tab: continue it and save a .ZZT before you
            open another world or close the tab.
          </>
        ) : (
          'Browser storage is full — autosave is paused. Free some space, or save your worlds as .ZZT files.'
        )}
      </span>
      <span className={styles.recoveryActions}>
        {unstoredKey && (
          <Button size="sm" variant="primary" onClick={() => void getState().files.openRecent(unstoredKey)}>
            Continue {unstoredName}
          </Button>
        )}
        <Button size="sm" onClick={() => openStorageSettings(run)}>
          Manage storage
        </Button>
      </span>
    </div>
  )
}

/** The Continue card's state line: where the latest changes are (ba-1: never "kept in this browser" when they could not be stored). */
export function continueStateText(entry: RecentEntry, unstoredKey: string | null): string {
  if (entry.id === unstoredKey) return 'latest changes only in this tab (browser storage is full)'
  return entry.unsaved ? 'changes kept in this browser' : 'saved to a file'
}

function ContinueCard({ entry }: { readonly entry: RecentEntry }) {
  const unstoredKey = useStore((s) => s.files.unstoredKey)
  return (
    <section className={styles.continue} aria-label="Continue where you left off">
      <WorldThumb thumb={entry.thumb} width={120} height={50} />
      <p className={styles.continueText}>
        Continue <strong className={styles.mono}>{displayName(entry)}</strong> · edited {relativeTime(entry.editedAt)} · {continueStateText(entry, unstoredKey)}
      </p>
      <Button variant="primary" onClick={() => void getState().files.openRecent(entry.id)}>
        Continue
      </Button>
    </section>
  )
}

/** The bundled example game (public/samples/INKWELL.ZZT, built from src/examples/inkwell). */
export const EXAMPLE_GAME_TITLE = 'Inkwell: The Unfinished Map'
const PLAY_WORLD_COMMAND = 'playtest.world'

/**
 * Home "Play Inkwell": opens the example game, then plays it from the start in
 * the real engine, exactly like Play world from start in the editor.
 */
export async function playExampleFromHome(run: (id: string) => unknown): Promise<void> {
  if (await getState().files.openSample('example')) run(PLAY_WORLD_COMMAND)
}

function ExampleCard({ run }: { readonly run: (id: string) => unknown }) {
  return (
    <section className={styles.example} aria-labelledby="zgc-example-heading" data-testid="ExampleCard">
      <div className={styles.exampleText}>
        <h2 id="zgc-example-heading" className={styles.sectionTitle}>
          Example game
        </h2>
        <p className={styles.exampleTitle}>{EXAMPLE_GAME_TITLE}</p>
        <p className={styles.exampleLead}>
          A cartographer's apprentice steps inside a living map to win back its four Cardinal Points from the Blot. Fourteen boards and about 25
          minutes of play, made in this editor with every ZZT element and ZZT-OOP command. Play it, then open it in the editor to see how it works.
        </p>
      </div>
      <div className={styles.exampleActions}>
        <Button variant="primary" icon={<PlayIcon />} onClick={() => void playExampleFromHome(run)}>
          Play Inkwell
        </Button>
        <Button onClick={() => void getState().files.openSample('example')}>Open Inkwell in the editor</Button>
      </div>
    </section>
  )
}

function cardItems(e: RecentEntry): MenuEntry[] {
  const files = () => getState().files
  const items: MenuEntry[] = [
    { id: 'open', label: 'Open', onSelect: () => void files().openRecent(e.id) },
    { id: 'download', label: 'Download .ZZT', onSelect: () => void files().downloadRecent(e.id) },
  ]
  // Removing from the list only makes sense when the file on disk holds everything.
  if (e.source === 'file' && !e.unsaved) items.push({ id: 'remove', label: 'Remove from list', onSelect: () => void files().removeRecent(e.id) })
  items.push({ type: 'separator' }, { id: 'delete', label: 'Delete from this browser…', danger: true, onSelect: () => files().requestDelete(e.id) })
  return items
}

/** Index of the card to focus for an arrow key in a wrapping grid of `n` cards with `cols` columns. */
export function gridMove(index: number, key: string, n: number, cols: number): number {
  switch (key) {
    case 'ArrowRight':
      return Math.min(n - 1, index + 1)
    case 'ArrowLeft':
      return Math.max(0, index - 1)
    case 'ArrowDown':
      return index + cols < n ? index + cols : index
    case 'ArrowUp':
      return index - cols >= 0 ? index - cols : index
    case 'Home':
      return 0
    case 'End':
      return n - 1
    default:
      return index
  }
}

function RecentGrid({ entries }: { readonly entries: readonly RecentEntry[] }) {
  const listRef = useRef<HTMLUListElement | null>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>): void => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const list = listRef.current
    if (!list) return
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('[data-card-main]'))
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (index < 0) return
    e.preventDefault()
    const top = buttons[0]?.getBoundingClientRect().top ?? 0
    const cols = Math.max(1, buttons.filter((b) => b.getBoundingClientRect().top === top).length || 4)
    buttons[gridMove(index, e.key, buttons.length, cols)]?.focus()
  }

  return (
    <ul ref={listRef} className={styles.grid} aria-label="Recent worlds" onKeyDown={onKeyDown}>
      {entries.map((e, i) => (
        <li key={e.id} className={styles.card}>
          <button
            type="button"
            data-card-main
            className={styles.cardMain}
            tabIndex={i === 0 ? 0 : -1}
            onFocus={(ev) => {
              // Roving tab stop: the focused card is the one Tab returns to.
              for (const b of listRef.current?.querySelectorAll<HTMLButtonElement>('[data-card-main]') ?? []) b.tabIndex = b === ev.currentTarget ? 0 : -1
            }}
            onClick={() => void getState().files.openRecent(e.id)}
            aria-label={`Open ${displayName(e)}. ${recentMeta(e)}. ${e.source === 'file' ? 'Linked to a file on disk.' : 'Stored only in this browser.'}`}
          >
            <WorldThumb thumb={e.thumb} width={240} height={175} className={styles.cardThumb} />
            <span className={styles.cardName}>{displayName(e)}</span>
            <span className={styles.cardMeta}>{recentMeta(e)}</span>
          </button>
          <span className={styles.cardSource} title={e.source === 'file' ? 'Linked to a file on disk' : 'Stored only in this browser'}>
            {e.source === 'file' ? <LinkIcon /> : <HomeIcon />}
          </span>
          <span className={styles.cardMore}>
            <MenuButton iconOnly icon={<MoreIcon />} label={`More actions for ${displayName(e)}`} items={cardItems(e)} iconSize="sm" placement="bottom-end" />
          </span>
        </li>
      ))}
    </ul>
  )
}

export function HomeScreen() {
  useEffect(() => {
    startPersistence(appStore)
  }, [])
  const run = useRunCommand()
  const registry = useCommandRegistry()
  useRegistryVersion()
  const recent = useStoreShallow((s) => s.files.recent)
  const ready = useStore((s) => s.files.ready)
  const storage = useStore((s) => s.files.storage)
  const lastKey = useStore((s) => s.files.lastKey)
  const recoveryKey = useStore((s) => s.files.recovery?.key ?? null)
  const firstRun = useStore((s) => !s.prefs.onboarding.welcomeDone)
  const newKeys = useCommandKeyLabel('file.new').split(', ')[0]
  const openKeys = useCommandKeyLabel('file.open').split(', ')[0]
  const continueEntry = lastKey && lastKey !== recoveryKey ? recent.find((r) => r.id === lastKey) : undefined
  const hasTutorial = registry.has(TUTORIAL_COMMAND)
  const hasLicences = registry.has(LICENCES_COMMAND)

  return (
    // data-scope="global": Home is not the board, so board keys (tools, cursor) stay off here.
    <div className={styles.home} data-testid="HomeScreen" data-scope="global">
      <div className={styles.container}>
        <RecoveryBanner />
        <StorageFullBanner run={run} />
        {storage === 'memory' && (
          <p className={styles.storageNote} role="note">
            This browser isn't letting the editor keep worlds (a private window?). Your work lasts only until this tab closes, so save .ZZT files.
          </p>
        )}
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <h1 className={styles.title}>ZZT Game Creator</h1>
            <p className={styles.lead}>Build worlds for ZZT, the 1991 classic. Play them in the real ZZT engine, right here.</p>
            <div className={styles.actions}>
              {hasTutorial && (
                <Button variant="primary" size="xl" fullWidth className={firstRun ? styles.ring : undefined} onClick={() => startTutorialFromHome(run)}>
                  Start the 5-minute tutorial
                </Button>
              )}
              <Button
                variant={hasTutorial ? 'secondary' : 'primary'}
                size="xl"
                fullWidth
                icon={<FilePlusIcon />}
                iconEnd={newKeys ? <Kbd combo={newKeys} /> : undefined}
                onClick={() => run('file.new')}
              >
                New world
              </Button>
              <Button size="xl" fullWidth icon={<FolderOpenIcon />} iconEnd={openKeys ? <Kbd combo={openKeys} /> : undefined} onClick={() => void getState().files.openPicker()}>
                Open a .ZZT file…
              </Button>
              <button type="button" className={styles.link} onClick={() => void getState().files.openSample()}>
                Open the demo world
              </button>
              {/* The name starts with the visible text (label in name) and says it leaves the app in a new tab. */}
              <a
                className={[styles.link, styles.extLink].join(' ')}
                href={ORIGINAL_WORLDS_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Get the original ZZT worlds from the Museum of ZZT (external site, opens in a new tab)"
              >
                Get the original ZZT worlds
                <ExternalLinkIcon aria-hidden="true" />
              </a>
            </div>
            <details className={styles.what}>
              <summary>What is ZZT?</summary>
              <p>
                ZZT is a 1991 MS-DOS adventure game by Tim Sweeney of Epic MegaGames, drawn entirely with text-mode characters. It came with its own world
                editor, and players built and shared thousands of their own worlds. This editor writes .ZZT files that the original ZZT 3.2 runs unchanged, and
                lets you test them in the real engine inside the browser.
              </p>
              <p>
                ZZT's original worlds (Town, Caves, Dungeons and Underground City, plus a Tour) are distributed by Epic at no cost, and the Museum of ZZT
                hosts Epic's complete archive. Download the archive and unzip it, then choose Open a .ZZT file here and pick TOWN.ZZT or any of the others.
              </p>
            </details>
          </div>
          <div className={styles.heroArt}>
            <HeroAttract />
          </div>
        </section>

        {continueEntry && <ContinueCard entry={continueEntry} />}

        <ExampleCard run={run} />

        <section className={styles.recent} aria-labelledby="zgc-recent-heading">
          <h2 id="zgc-recent-heading" className={styles.sectionTitle}>
            Recent worlds
          </h2>
          {recent.length > 0 ? (
            <RecentGrid entries={recent} />
          ) : ready ? (
            <Cp437Box
              className={styles.emptyBox}
              lines={hasTutorial ? ['No worlds yet.', 'Start with the tutorial; it takes about 5 minutes.'] : ['No worlds yet.', 'Start a new world, or open a .ZZT file.']}
            />
          ) : null}
        </section>

        <footer className={styles.footer}>
          <span>
            ZZT by Tim Sweeney / Epic MegaGames · engine source: the Reconstruction of ZZT · emulator: Zeta · fonts: VileR / int10h
          </span>
          {hasLicences && (
            <button type="button" className={styles.link} onClick={() => run(LICENCES_COMMAND)}>
              Licences
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
