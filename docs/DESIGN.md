# ZZT Game Creator — Architecture

ZZT Game Creator is a static web app (GitHub Pages) for authoring worlds that the **original ZZT 3.2 engine** plays. We never reimplement gameplay. We read and write the engine's file format exactly, show tiles exactly as the engine draws them, validate against the engine's real limits and quirks, and playtest by running the real `ZZT.EXE` in an embedded emulator.

Authoritative references (read the relevant ones before touching a module):

| Topic | Document |
|---|---|
| Research index, key numbers, contradictions resolved | `docs/research/00-index.md` |
| Byte layout, reader/writer rules, preserve vs clean | `docs/research/01-file-format.md` |
| Element table, renderer, editor placement defaults, palette | `docs/research/02-elements.md` |
| ZZT-OOP grammar, quirks, lint rules | `docs/research/03-zzt-oop.md` |
| Limits, invariants, validation checklist (§12 is authoritative for severity) | `docs/research/04-limits-and-quirks.md` |
| Existing editors, author conventions, playtest in Zeta, fonts | `docs/research/05-ecosystem-and-playtest.md` |
| UI/UX specification | `docs/UI-SPEC.md` |
| Engine source (local only, gitignored) | `reference/reconstruction-of-zzt/SRC/*.PAS` |

When a document and the Pascal source disagree, **the source wins**. Fix the document and note it.

## 1. Principles

1. **Engine fidelity over convenience.** Anything the editor writes must load and behave in ZZT 3.2 exactly as the author expects. When the engine has a quirk, the editor explains it; it never "fixes" engine behaviour.
2. **Never lose data.** Everything a file can contain is representable in the model, including invalid values. The parser never normalizes. Preserve-mode saving writes untouched bytes back unchanged (`01 §10.1`).
3. **Pure core, thin UI.** `src/core/**` is framework-free TypeScript with no DOM access, fully unit-tested. React components call core functions; they never re-implement format or engine rules.
4. **Immutable documents.** Edits are pure functions `World -> World` with structural sharing. Undo/redo is a stack of World snapshots.
5. **Validate continuously, block rarely.** Only BLOCK-level rules (`04 §12`) stop a save; everything else is a diagnostic with an explanation and, where possible, a one-click fix.

## 2. Stack

- Vite + React 19 + TypeScript (strict), Vitest for tests.
- Zustand for application state.
- CodeMirror 6 for the ZZT-OOP editor.
- Canvas 2D software blitter for CP437 cells (EGA 8x14 font from `pcface`, CC BY-SA 4.0, credited).
- Playtest: Zeta web build (MIT) + the Reconstruction's `ZZT.EXE`/`ZZT.DAT` (MIT), vendored as static assets under `public/playtest/`, run in a same-origin iframe reloaded per playtest.
- No backend. Persistence: IndexedDB (autosave, recent worlds), File System Access API where available, download fallback.

## 3. Source layout and module contracts

```
src/
  core/                      pure TypeScript, no DOM
    model.ts                 types + engine constants (owned by the architect; change only via the orchestrator)
    bytes.ts                 ByteReader / ByteWriter, bytesToBStr / bstrToBytes
    cp437.ts                 CP437 <-> Unicode, lossless
    elements.ts              the 54-entry element table, editor defaults, colour rules
    create.ts                createWorld() / createBoard() mirroring WorldCreate / BoardCreate
    format/                  parse/serialize .ZZT, .BRD; RLE; board size
    render/                  tile glyph + attribute computation (no canvas)
    ops/                     editing operations (tiles, stats, regions, boards, world)
    validate/                diagnostics per 04 §12, budgets, auto-fixes
    oop/                     ZZT-OOP lexer, analyzer, linter, completion vocabulary
    playtest/                build the temporary playtest world + ZZT.CFG
  render/                    DOM: font loading, canvas blitter, blink clock
  state/                     Zustand store, history, persistence (IndexedDB, files)
  editor/                    CodeMirror language support for ZZT-OOP
  playtest/                  iframe host + postMessage protocol
  ui/                        React components (per UI-SPEC)
public/playtest/             playtest page, vendored Zeta web build, ZZT.EXE, ZZT.DAT, licences
```

### 3.1 `core/model.ts`
Already written. Read it first. Key points: `ByteString` (one CP437 byte per UTF-16 code unit) for all text; tiles are two `Uint8Array(1500)` indexed `(y-1)*60+(x-1)` with 1-based x/y; `stats[0]` is the player; `bindIndex` = k means `DataLen = -k` on disk; `raw` fields enable preserve mode; `parseError` marks an opaque board. `Stat.id` / `Stat.pid` are editor identities (of the stat, and of the program a code owner runs) that the state layer mints and core only carries: spreads keep them, code-ownership transitions move or drop `pid` (`ops/binds.takeProgram` / `dropProgram`), copies never have them, and no writer reads them (BUILD-PLAN §7.3).

### 3.2 `core/bytes.ts`, `core/cp437.ts`
- `bytesToBStr(u8: Uint8Array): ByteString`, `bstrToBytes(s: ByteString): Uint8Array`.
- `ByteReader` (little-endian `u8`, `i16`, `u16`, `bytes(n)`, `offset`, `remaining`) and `ByteWriter` (`u8`, `i16`, `bytes`, `toUint8Array`). Readers never throw on truncation without a clear `FormatError`.
- `CP437_TO_UNICODE: readonly string[]` (256 entries, injective so it is lossless: 0x00 maps to a distinct visible placeholder, 0x01–0x1F to ☺☻♥… , 0x7F to ⌂, 0xFF to U+00A0).
- `bstrToUnicode(s, { crAsNewline? })` and `unicodeToBstr(s, { newlineAsCr? }) -> { value: ByteString, unmappable: string[] }`.

### 3.3 `core/elements.ts`
- `E` object of element IDs (`E.EMPTY = 0 … E.TEXT_WHITE = 53`), `ELEMENTS: readonly ElementDef[]` (index = ID; entry 46 exists with `defined: false`).
- `ElementDef`: `id, constName, name, char, color, destructible, pushable, visibleInDark, placeableOnTop, walkable, hasDrawProc, cycle, scoreValue, editorCategory (0 none, 1 item, 2 creature, 3 terrain), editorShortcut, categoryName, param1Name, param2Name, paramBulletTypeName, paramBoardName, paramDirName, paramTextName, defined`.
- `EDITOR_STAT_DEFAULTS[id] = { p1, p2, p3, stepX, stepY }` (`InitEditorStatSettings`).
- Colour constants `COLOR_CHOICE_ON_BLACK = 0xFF`, `COLOR_WHITE_ON_CHOICE = 0xFE`, `COLOR_CHOICE_ON_CHOICE = 0xFD`, `COLOR_SPECIAL_MIN = 0xF0`.
- Helpers: `getElement(id)` (safe for 0..255), `elementUsesStat(id)` (the editor adds a stat when `cycle >= 0`), `isTextElement(id)`, `textElementAttr(id)`, `editorPlacementColor(id, chosen)` implementing `02 §13`'s colour rules, `PALETTE_RGB` (16 hex colours), `COLOR_NAMES` (ZZT-OOP colour words).

### 3.4 `core/create.ts`
- `createBoard(title?: ByteString): Board` — `BoardCreate` exactly: yellow `$0E` Normal border, player at (30,12) with colour `$1F`, stat 0 canonical (step 0/0, cycle 1, P 0, follower/leader −1, under 0/0, dataPos 0, no code), board info defaults (maxShots 255, exits 0, not dark, time 0, empty message).
- `createWorld(): World` — `WorldCreate`: one board titled `Title screen`, health 100, everything else 0, flags empty, name ''.

### 3.5 `core/format/`
- `parseWorld(bytes: Uint8Array): { world: World; issues: FormatIssue[] }`. Throws `FormatError` only when the file cannot be a ZZT world (shorter than 512 bytes, first int16 < −1, Super ZZT marker −2 with a specific message). Every anomaly (Count-0 runs, overshoot, truncated board, surplus bytes, legacy header, stats at (0,0), lengths over capacity, …) becomes a `FormatIssue`, never a crash. Truncated or undecodable boards become opaque (`parseError`).
- `serializeWorld(world: World, opts: { mode: 'preserve' | 'clean' }): Uint8Array`.
  - **preserve**: overlay semantic fields on `raw` bytes; reuse the original RLE bytes when the decoded tiles are unchanged; keep surplus and trailing bytes; keep the legacy header layout if the world was legacy; opaque boards verbatim.
  - **clean**: canonical writer (`01 §10`): zeroed tails, pointers and pads; canonical greedy RLE; `−1` header; bind owner = lowest index; no surplus/trailing.
  - Acceptance: `serializeWorld(parseWorld(DEMO).world, {mode:'preserve'})` is byte-identical to `DEMO.ZZT`; clean output re-parses to the same semantic model.
- `parseBoardBlock(block: Uint8Array)`, `serializeBoard(board, mode): Uint8Array` (block without length prefix), `boardByteSize(board, mode = 'clean'): number` (exactly the BoardLen the writer would produce).
- `encodeRle(elements, colors): Uint8Array` (exactly `BoardClose`), `decodeRle(bytes, offset)` (exactly `BoardOpen`, Count 0 = 256, overshoot tolerated, reports issues).
- `parseBrd(bytes)`, `serializeBrd(board, mode)` (`01 §8.1`; import zeroes the four exits like ZZT does).
- `FormatIssue = { severity: 'error' | 'warning' | 'info'; code: string; message: string; board?: number; stat?: number }`.

### 3.6 `core/render/`
- `tileGlyph(board: Board, x: number, y: number, opts: RenderOptions): { char: number; attr: number }` implementing `BoardDrawTile` and every DrawProc in `02 §10–§16`, for the **editor view** (tick 0 frames, Invisible as ░, darkness off) and optionally the **game preview** view (`opts.mode: 'editor' | 'game'`, `opts.tick`, `opts.dark`, torch position). Never mutates data.
- `renderBoardCells(board, opts): Uint16Array` — 1500 cells, `(attr << 8) | char`.

### 3.7 `render/` (DOM)
- `font.ts`: `EGA_8X14: Uint8Array(256*14)` (bit 7 = leftmost pixel) from `pcface`'s `oldschool-ega-8x14`.
- `canvas.ts`: `blitCellsToBuffer(px, widthPx, cells, cols, rows, font, cellW, cellH, blinkOn, palette, opts)` draws into a 32-bit pixel buffer (VGA 9th-column rule for `cellW` 9). `blitCells(ctx, cells, cols, rows, font?, cellW?, cellH?, blinkOn?, palette?, opts?)` puts the result on a canvas. With `opts.image` and `opts.prev` only changed cells (and blinking cells on a phase flip) are redrawn, and the dirty rectangle is returned. `CellBlitter` keeps that state for one grid. `opts.highBackground` is the non-authentic bright-background preview.
- `blink.ts`: `BlinkClock` (0.534 s full cycle, Zeta's default `blink_cycle_duration`), computed from elapsed time so late timers never drift. One `sharedBlinkClock()` drives every canvas.
- `thumbnail.ts`: `renderBoardThumbnail(board)`, one pixel per cell in the cell's dominant colour, for board lists and the world map.
- `support.ts`: `canUseCanvas()`, the single feature check every canvas user calls.

### 3.8 `core/ops/`
Pure functions returning new objects; each mirrors the engine routine named in parentheses where one exists.
- Stats: `addStat` (`AddStat`), `removeStat` (`RemoveStat`: later indices shift down, leader/follower references renumbered, bind references renumbered, code ownership moves to the first remaining sharer), `moveStat` (`MoveStat` colour rules), `statAt(board, x, y)` (`GetStatIdAt`, lowest index).
- Tiles: `placeElement(board, x, y, element, color, template?)` (the editor's placement incl. `BoardPrepareTileForPlacement`, stat creation with `EDITOR_STAT_DEFAULTS`, colour rules), `eraseTile`, `drawLine`, `drawRect`, `floodFill` (ZZT-compatible and element-only modes).
- Regions: `copyRegion(board, rect) -> Clip`, `pasteClip(board, clip, x, y, opts) -> { board, report }` (stats and code travel with tiles; binds inside the clip are re-pointed; binds to outside stats become owned copies; leader/follower links outside the clip are cut; the stats' editor identities are recorded and written back, the editor strips them for copies).
- Player: `movePlayer(board, x, y)` (F1-Z semantics).
- Boards: `addBoard`, `duplicateBoard`, `deleteBoard`, `moveBoard` — all fix up every board reference in the world (exits, passage P3, `info.currentBoard`); `setExit`, `makeReciprocalExit`.
- Text: `typeText(board, x, y, text, colorElement)` (text elements store the character in the colour byte).

### 3.9 `core/validate/`
- `validateWorld(world): Diagnostic[]`, `validateBoard(world, boardIndex): Diagnostic[]`.
- `Diagnostic = { rule: string /* stable ID from 04, e.g. 'B-SIZE-1' */; severity: 'block' | 'autofix' | 'warn' | 'info'; message: string; explanation: string; location: { board?: number; stat?: number; x?: number; y?: number }; fixId?: string }`.
- `applyFix(world, diagnostic): World`, `autoFixAll(world): World` (every AUTO-FIX rule; used for clean export and playtest).
- `boardBudget(board): { bytes: number; maxBytes: 20000; stats: number; maxStats: 151 }`, `worldBudget(world)`.

### 3.10 `core/oop/`
- `analyzeCode(code: ByteString): Program` — lines classified by first byte exactly as `OopExecute` dispatches (`@`, `#`, `:`, `'`, `/`, `?`, `!`, `$`, text), with token spans for highlighting.
- `lintStat(world, boardIndex, statIndex): OopDiagnostic[]` implementing `03 §16` (ERROR / WARNING / STYLE). Never flag valid code as an error.
- Vocabulary exports for highlighting and completion (`03 §18`): commands, directions, modifiers, conditions, counters, colours, kinds, built-in labels.
- Board-level analysis: object names, labels, `#send` targets, flags used (`findReferences`).

### 3.11 `core/playtest/`
- `buildPlaytest(world, opts: { startBoard?: number; startAt?: { x: number; y: number }; inventory?: Partial<WorldInfo>; flags?: string[] }) -> { stem: 'ZGCTEST'; worldBytes: Uint8Array; cfgBytes: Uint8Array; notes: string[] }` per `05 B.3.5`: clone, auto-fix, Name = stem, IsSave 0, CurrentBoard, optional `movePlayer`, clean serialize, `ZZT.CFG` = `*ZGCTEST\r\nREGISTERED\r\n`.

### 3.12 `state/`, `editor/`, `playtest/`, `ui/`
Specified in `docs/UI-SPEC.md`. The store holds `world`, history (`past`, `future`, transaction for strokes), editor UI state and persistence. All document changes go through one `apply(label, fn)` / transaction API so undo works for everything. That single funnel (`history.worldChange`) is also where stats get their identity (`state/identity.ts`), so editor metadata about a stat or program (ignores, line suppressions, code tabs, the inspected stat) follows it by construction (BUILD-PLAN §7.3).

## 4. Conventions

- TypeScript strict; no `any` (use `unknown` and narrow). No default exports. Named, small modules.
- Coordinates are **1-based** board coordinates everywhere in core (`x` 1..60, `y` 1..25), matching the engine. Convert at the UI boundary only.
- Bytes vs text: model text is `ByteString`. Convert with `cp437.ts` only at the UI boundary.
- Tests live next to the code (`foo.test.ts`). Every core module has tests that cite the Pascal routine or research section they check.
- Do not import from `src/ui` or `src/state` inside `src/core`. Do not touch the DOM in `src/core`.
- Do not edit files owned by another work package. If you need a change in a shared file (`model.ts`, `package.json`), state it in your report.
- Licensing: do not copy KevEdit (GPL) code or assets. Credit the Reconstruction (MIT), Zeta (MIT) and the EGA font (CC BY-SA 4.0, VileR/int10h via pcface) in `THIRD_PARTY_NOTICES.md`. Epic's original worlds (TOWN, CAVES, DUNGEONS, CITY, TOUR) are linked (Museum of ZZT, UI-SPEC §15.1), never bundled: Epic's 1997 licence allows passing them on only as the complete, unaltered archive and forbids derivative works, so no bytes, text, programs or snapshots of them go in `src/`, `public/`, `docs/` or tests. Tests may read a local reference copy (`reference/zzt-32-registered/files`, gitignored) and must skip when it is absent.

## 5. Build stages

1. **Foundation:** `bytes`, `cp437`, `format` (with DEMO.ZZT byte-identical preserve round-trip and synthetic edge cases), `elements`, `create`.
2. **Engine-aware core + infrastructure (parallel):** `render` (core + DOM), `ops`, `validate`, `oop` (+ CodeMirror language), `playtest` (builder + Zeta host page), `state` (store, history, persistence).
3. **UI (parallel, per UI-SPEC component breakdown).**
4. **Integration, adversarial review (engine fidelity, UX, code quality), fix loop, browser verification, deploy.**
