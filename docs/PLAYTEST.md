# Playtest host: the real ZZT engine in the browser

ZZT Game Creator playtests by running the Reconstruction of ZZT's `ZZT.EXE` (byte-identical to 3.2, MIT) in the Zeta 1.2.0 HTML5 emulator (MIT), in a same-origin iframe. Research background: `docs/research/05-ecosystem-and-playtest.md` B.3–B.5.

| Piece | File | Role |
|---|---|---|
| Playtest page | `public/playtest/index.html`, `public/playtest/playtest.js` | Static page (no bundling) that boots Zeta with the world and talks to the editor over `postMessage`. |
| Vendored engine | `public/playtest/zeta/*`, `public/playtest/engine/ZZT.EXE`, `ZZT.DAT` | Do not edit. Zeta version is pinned because key injection uses its internals. |
| Protocol | `src/playtest/protocol.ts` | Message types and guards. **Source of truth**; `playtest.js` mirrors it by hand. |
| Host session | `src/playtest/session.ts` | `PlaytestSession`: creates the iframe, runs playtests, events. DOM only, no React. |
| Key reference | `src/playtest/keys.ts` | Zeta scan codes, ready-made key strokes, in-game key and `?` cheat tables for the UI. |
| World builder | `src/core/playtest/` (separate work package) | Builds `worldBytes` / `cfgBytes` / `stem` per 05 B.3.5. |

## Using the session (UI side)

```ts
import { PlaytestSession } from '../playtest/session'
import { KEYS, debugCommandKeys } from '../playtest/keys'

const session = new PlaytestSession()              // options: bootTimeoutMs, requestTimeoutMs, autoFocus
session.mount(containerDiv, import.meta.env.BASE_URL) // creates <iframe src="<base>playtest/index.html">
session.on('ready', ({ canInjectKeys, canReadScreen }) => {}) // ZZT.EXE is running (title screen)
session.on('started', ({ confirmed }) => {})       // P was pressed; confirmed = "Pausing..." seen on screen
session.on('paused', ({ paused, state }) => {})    // what ZZT shows: state 'playing' | 'paused' | 'title' | 'busy'
session.on('error', ({ message }) => {})
session.on('focusLost', () => {})                  // show "Click the game to play"
session.on('focusGained', () => {})
session.on('hotkey', ({ action }) => {})           // 'return' (Ctrl+Enter, Alt+T) or 'restart' (F5) typed in the game

const built = buildPlaytest(world, { startBoard })   // core/playtest
session.start({ ...built, autoPlay: true, pDelayMs: 2000 })
session.restart()                                  // same world, fresh iframe
session.pressKey(KEYS.P)                           // a "Press P" button (false if keys cannot be injected)
await session.typeKeys(debugCommandKeys('HEALTH'), (done, total) => {}) // '?' HEALTH Enter, with progress;
                                                   // only while playing, not paused
await session.getFile('SAVED.SAV')                 // Uint8Array | null; listFiles() shows what ZZT wrote
session.stop()                                     // end the run (iframe removed), stay mounted
session.destroy()
```

`start()` throws when the payload cannot work, notably when the world header Name is not the stem: on the title screen **P reloads the world by its header Name** (`GAME.PAS › GameTitleLoop` 'P', 05 B.3.3). It also throws when the header is not a ZZT 3.2 header (first int16 must be -1, or Name is not at offset 29), when BoardCount is outside 0–100, or when CurrentBoard is outside 0–BoardCount (P starts play on CurrentBoard; `GAME.PAS › WorldLoad`, `BoardOpen`).

If the page reloads itself during a run, the session sends the run again and rejects the old run's pending `getFile`/`listFiles`/`typeKeys` promises. A listener that throws is logged and does not stop the other listeners.

Every `start()`/`restart()` replaces the iframe, because Zeta installs global listeners and has no teardown. `restart()` is a full reload on purpose: ZZT's own "Esc, Y, P" replays from memory when play was never unpaused, and after a game over with a score it ends in the high-score name prompt (`EDITOR.PAS › HighScoresAdd`).

## Protocol

All messages are plain objects with a `type`. Both sides post with `targetOrigin = location.origin` and drop messages whose `origin` is not their own origin or whose `source` is not the expected window (host: the iframe's `contentWindow`; page: `window.parent`). Typed arrays are copied, never transferred. Zeta itself posts the string `"zzt_tick"` to its own window many times per second; the page ignores non-objects first.

### Host → page

| Message | Fields | Effect |
|---|---|---|
| `zgc:start` | `worldBytes: Uint8Array`, `stem: string` (1–8 of `A-Z 0-9 _ -`), `cfgBytes: Uint8Array`, `autoPlay: boolean`, `pDelayMs: number` (0–60000), `volume?: number` (0–1), `blink?: number` | Boots Zeta once per page load. Files: `ZZT.EXE`, `ZZT.DAT` (from `./engine/`), `ZZT.CFG` = `cfgBytes`, `<STEM>.ZZT` = `worldBytes`; `arg` = `<STEM>.ZZT`; `engine.skip_kc` (K, C, Enter); no `storage` (RAM only). `blink` → `render.blink_cycle_duration`. A second start gets `zgc:error`. |
| `zgc:getFile` | `requestId`, `name` | Answers `zgc:file`. Names are case-insensitive. |
| `zgc:listFiles` | `requestId` | Answers `zgc:fileList`. |
| `zgc:key` | `charCode`, `scanCode` (bytes, not both 0), `requestId?` | Queues one key press (see "Keys" below). With `requestId`, answers `zgc:keyDone` once delivered. |
| `zgc:setVolume` | `volume` (0–1) | `emulator.setVolume`. |
| `zgc:focus` | — | Focuses the game canvas. |

### Page → host

| Message | Fields | Meaning |
|---|---|---|
| `zgc:hello` | — | The page script is loaded and listening. The session posts `zgc:start` only after this (and again if the page reloads itself). |
| `zgc:ready` | `canInjectKeys`, `canReadScreen` (booleans) | Zeta booted `ZZT.EXE`. `canInjectKeys` is the capability check for Zeta's internal `emu._zzt_key`; when false, ask the player to type (UI-SPEC §17.3). |
| `zgc:started` | `confirmed: boolean` | Auto-play pressed P. `confirmed` is true when "Pausing..." appeared on the emulated screen (play started, paused, on the header's CurrentBoard). |
| `zgc:paused` | `paused: boolean`, `state: 'playing' \| 'paused' \| 'title' \| 'busy'` | What ZZT is doing, read from the screen on every watch tick (`playtest.js` `readGameState`). Checked in this order: **busy** when a text window is fully open (`TXTWIND.PAS` `TextWindowInit(5, 3, 50, 18)`: scrolls, object messages, help, high scores, file lists) or the high-score name popup frame is drawn; **paused** = `Pausing...` at (64, 5); **title** = `Pick a command:` at (62, 5); **playing** = the player's sidebar (` Health:` at (64, 7)), sidebar row 5 clear (`SidebarClearLine`) and no prompt arrow on row 4; anything else is **busy** (sidebar prompts such as `End this game?`, the save name, `?`, `Saving...`, `Loading.....`). `paused` = `state !== 'playing'`. Sent on change only; never before play is first seen paused, never before `zgc:started` with auto play, and `playing` only after 200 ms of emulated time (`PLAYING_SETTLE_MS`). |
| `zgc:error` | `message` | Boot failure (download, missing Zeta, watchdog), invalid start, or a key-injection problem. |
| `zgc:file` | `requestId`, `data: Uint8Array \| null` | Answer to `zgc:getFile`. |
| `zgc:fileList` | `requestId`, `names: string[]` | Answer to `zgc:listFiles`. |
| `zgc:keyDone` | `requestId` | That key was pressed, released, and its gap has passed. |
| `zgc:hotkey` | `action: 'return' \| 'restart'` | Ctrl+Enter / Alt+T (Cmd counts as Ctrl) or F5 typed while the game had the keyboard. Caught on `window` in the capture phase, so ZZT never sees them and F5 does not reload; all other keys, Esc included, go to ZZT (UI-SPEC §17.2, §20.4). Not installed when the page is top-level (demo). |
| `zgc:focus-lost` / `zgc:focus-gained` | — | The canvas lost/regained keyboard focus (sent after boot, on change only). |

## How the page starts play

1. Zeta's `skip_kc` answers the controller and video prompts and dismisses the about screen (K, C, Enter; 05 B.3.1).
2. With `autoPlay`, the page waits `pDelayMs`, then reads the emulated text screen (`_zzt_get_ram() + 0xB8000`, as Zeta's own renderer does) until the title screen shows `Pick a command:` at (62, 5) (`GAME.PAS › GamePlayLoop`), waits 300 ms more so a stray buffered key goes first, and presses P.
3. ZZT reloads `<Name>.ZZT` and starts paused; the page watches for `Pausing...` at (64, 5) and posts `zgc:started`. If `Pick a command:` stays intact for 1.5 s after P, ZZT never saw the key (processing P immediately overwrites it with `Loading.....`, `GAME.PAS › WorldLoad`), so the page presses P again, at most 3 presses in all.
4. If the screen cannot be read (another Zeta build), it falls back to "P after `pDelayMs`" and `confirmed: false`.

Play always starts paused: the first arrow key touches the target tile and, if it is walkable, moves the player one step and resumes (05 B.3.3).

### What the editor does with it

- The playtest slice keeps `PlaytestState.gameState` (`playtest.setGameState(runId, state)`, fed by `ui/playtest/host.ts` from the session's `'paused'` event; without a state it falls back to `setGamePaused`). `'title'` (the game ended and ZZT is back on its title screen) moves the step back to `'title'` (the Press P pill returns) and resets `gamePaused` and `gameKeyPressed`; `'playing'` or `'paused'` seen while the step is `'title'` moves it to `'playing'`; `'busy'` never moves the step, because windows open over the title screen too.
- The cheat sheet's **Type it** is disabled on the title screen, while ZZT shows a prompt or window (`'busy'`) and while it is paused; `injectCheat` refuses `'busy'` and `'title'` with a toast, so typed keys never answer `End this game?` or a save prompt.
- Saved games (`.SAV`) written during a run are offered when the run ends or restarts. Several files download **one per click**: the toast's action is `Download A.SAV (1 of n)`, and each click posts the next one, so every download has its own user gesture and none is lost to the browser's multiple-downloads limit. A second Restart or a Stop during the collection joins it, and only the first caller offers the files.

### Keys

ZZT's `InputUpdate` drains the whole BIOS keyboard buffer and keeps only one of several buffered keys (05 B.3.2), so the page feeds injected keys one at a time: press, release after 50 ms, then at least 200 ms of **emulated** time before the next key (ZZT polls once per game cycle, at most 160 ms at the slowest speed).

Waits are measured in emulated time using the BIOS tick count at `0040:006C`. Zeta's main loop stops while the page is not rendered (it waits on `requestAnimationFrame`), for example in a background tab or a hidden panel; measuring emulated time means keys never pile up in the buffer and auto-play neither retries nor gives up while the emulator is frozen. A wall-clock cap of 120 s ends the screen waits.

**The iframe must be visible for the game to run.** Keep it rendered while a playtest is active (do not start a run inside a `display: none` panel and expect it to progress).

### Focus and mouse

Zeta only reads keyboard events whose target is its canvas. The page focuses the canvas after boot and on `zgc:focus`, and clicking anywhere in the page focuses it. Zeta requests pointer lock on every canvas click; the page disables that, because ZZT runs in keyboard mode here and a locked pointer is released with Esc, which ZZT would also receive. Sound plays only while the iframe document has focus (Zeta checks `document.hasFocus()`), and browsers start audio only after a user gesture inside the iframe.

## Manual testing

1. `npm run dev`.
2. Open `http://localhost:5173/zzt-game-creator/playtest/index.html?demo=1`. The page loads `../samples/DEMO.ZZT` (stem `DEMO`, `ZZT.CFG` = `*DEMO\r\nREGISTERED\r\n`) and plays it. Options: `&autoplay=0` stays on the title screen; `&pdelay=<ms>` changes the delay before P.
3. Expected: Zeta's loading screen, then the DEMO title screen for about 2 s, then the first board with "Pausing..." in the sidebar. Click the game, use the arrows to unpause and move.
4. Console helpers on the page: `ZgcPlaytest.page.getState()`, `ZgcPlaytest.page.getEmulator()` (the Zeta object: `getFile`, `listFiles`, `setVolume`).
5. Session from the app's console (Vite serves the TS modules):

```js
const { PlaytestSession } = await import('/zzt-game-creator/src/playtest/session.ts')
const div = Object.assign(document.createElement('div'), { style: 'position:fixed;inset:0;z-index:9999' })
document.body.append(div)
const s = new PlaytestSession(); s.on('started', e => console.log('started', e))
s.mount(div, '/zzt-game-creator/')
const world = new Uint8Array(await (await fetch('/zzt-game-creator/samples/DEMO.ZZT')).arrayBuffer())
s.start({ worldBytes: world, stem: 'DEMO', cfgBytes: new TextEncoder().encode('*DEMO\r\nREGISTERED\r\n'), autoPlay: true, pDelayMs: 2000 })
```

Then try `s.pressKey({ charCode: 0, scanCode: 0x50 })` (Down, unpauses), `s.pressKeys((await import('/zzt-game-creator/src/playtest/keys.ts')).debugCommandKeys('AMMO'))` (sidebar ammo +5), `s.pressKeys([{charCode:115,scanCode:0x1f},{charCode:13,scanCode:0x1c}])` (S, Enter saves), `await s.getFile('SAVED.SAV')`, `s.restart()`, `s.destroy()`.

## Automated tests

`npx vitest run src/playtest`: protocol guards and payload checks, the key tables (including a check that the keymap matches the vendored `zeta.min.js`), the session against a fake iframe and window, and `playtest.js` itself, evaluated without a document and driven with a fake Zeta whose RAM holds the text screen and the BIOS tick count.
