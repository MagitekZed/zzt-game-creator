# UI build plan — ownership and integration rules

Companion to `docs/UI-SPEC.md` §24 and `docs/DESIGN.md`. Every UI work package (WP) owns exactly the paths listed here and must not edit anyone else's files. Cross-WP needs go through the contracts below; if a contract must change, say so in your report instead of editing it.

## 1. Folder ownership

| WP | Owns |
|---|---|
| WP0a State & app scaffolding | `src/state/store.ts`, `src/state/slices/{doc,history,editor,view,pointer}.ts`, `src/state/selectors.ts`, `src/state/commands.ts` (registry), `src/state/keymaps.ts`, `src/state/types.ts`, `src/ui/input/**`, `src/app/**`, `src/main.tsx`, `src/App.tsx` (delete or re-export), the **initial stubs** of every other WP's `index.ts` + `commands.ts` (WPs then own and replace them) |
| WP0b Design system | `src/ui/primitives/**`, `src/ui/styles/**` (`tokens.css`, `global.css`, fonts), `src/ui/icons/**`, `scripts/gen-web437.mjs`, `src/ui/fonts/**` (generated CP437 web font) |
| WP1 Shell | `src/ui/shell/**`, `src/state/slices/prefs.ts` |
| WP2 Board canvas | `src/ui/board/**` |
| WP3 Tools & services | `src/ui/tools/**` (tool modules, keyboard drawing, placement prompt, clipboard, selection services) |
| WP4 Brush & palette | `src/ui/palette/**` |
| WP5 Inspector | `src/ui/inspector/**` |
| WP6 Code | `src/ui/code/**`, `src/state/slices/code.ts` |
| WP7 Boards & map | `src/ui/boards/**` |
| WP8 Files & persistence | `src/ui/files/**`, `src/state/slices/files.ts`, `src/state/persistence/**` |
| WP9 Validation | `src/ui/validation/**`, `src/state/slices/validation.ts`, `src/state/validation/**` |
| WP10 Playtest | `src/ui/playtest/**`, `src/state/slices/playtest.ts` (core builder in `src/core/playtest`, iframe host in `src/playtest` already exist) |
| WP11 Help & onboarding | `src/ui/help/**` |

`src/core/**`, `src/render/**`, `src/editor/**`, `src/playtest/**` and `public/**` are finished Stage 2 packages: read them, do not edit them (report bugs instead).

## 2. Integration contracts (created by WP0a, stable afterwards)

1. **Store** (`src/state/store.ts`): one Zustand store built from slice creators, using `subscribeWithSelector`. Every slice lives in its own file and exports `createXSlice` plus its state/action types. WP0a creates **every** slice file listed in UI-SPEC §24.2 with complete types and working simple actions; slices owned by later WPs (prefs, code, files, validation, playtest) are created as typed stubs that those WPs then complete. `useStore` hook + `getState()` for imperative code. The `pointer` store is a separate vanilla store.
2. **Document changes** only through `doc.apply(label, fn, opts)` or `doc.begin / update / commit / cancel` (strokes). History stores World snapshots (structural sharing) with a view snapshot for undo navigation. `doc.rev` and `doc.boardRevs[]` increase on every change.
3. **Commands** (`src/state/commands.ts`): `Command` and `KeySpec` exactly as UI-SPEC §24.1 C3; a registry with `register(cmd)`, `get(id)`, `all()`, `run(id, ctx?)`, `keysFor(id, preset)`. Each WP folder has `commands.ts` exporting `registerCommands(registry): void`; `src/app/registerAll.ts` calls all of them (WP0a writes it once; it never changes). Command IDs are namespaced: `file.save`, `edit.undo`, `tool.pencil`, `board.next`, `view.zoomIn`, `playtest.world`, …
4. **Components**: each WP folder has an `index.ts` exporting its top-level components under the names used in UI-SPEC §24.3 (e.g. `src/ui/board/index.ts` exports `BoardViewport`). WP0a writes placeholder implementations so the app renders from day one; the owning WP replaces them keeping the export names. `AppShell` (WP1) composes them.
5. **Styling**: global design tokens as CSS custom properties in `src/ui/styles/tokens.css` (UI-SPEC §3); components use CSS Modules (`Foo.module.css`) referencing tokens only — no hard-coded colours except EGA palette values via `PALETTE_RGB`. Icons from `lucide-react`. Fonts: `@fontsource-variable/inter`, `@fontsource/jetbrains-mono`, and the generated CP437 web font from WP0b.
6. **Primitives** (`src/ui/primitives`): the list in UI-SPEC §24.3 WP0 plus `Glyph` (draws a CP437 cell with the EGA 8x14 font at integer scale using `src/render`). Every WP uses them instead of ad-hoc controls.
7. **Diagnostics feed**: `UiDiagnostic` (UI-SPEC §24.1 C6) is defined in `src/state/types.ts` by WP0a; WP9 produces it.

## 3. Engineering rules

- Core logic is never re-implemented in UI code: call `src/core/**` (format, ops, validate, oop, render, playtest).
- Workers are optional in V1. Put validation / thumbnails / autosave behind async service interfaces; run them on the main thread if they stay within budget (validateBoard < 5 ms). Move to workers later without changing callers.
- Cursor/hover state must not cause React re-renders (pointer store + imperative canvas drawing).
- Tests: Vitest. Pure logic (slices, services, tool state machines, keymap matching, layout maths) gets unit tests (`environment: 'node'`; component tests may use `// @vitest-environment jsdom` at the top of the file with `@testing-library/react` (installed); canvas is not available in jsdom, so test canvas code through pure buffer functions).
- Every WP must leave `npx tsc --noEmit -p tsconfig.json` clean for its files and `npm run build` working.
- V1 scope: UI-SPEC §26 lists what is out of scope. Within scope, prefer complete, working, tested flows over breadth; if something must be cut, cut the least important sub-feature, stub it visibly ("coming soon" is not allowed in menus — hide it instead) and list it in your report.
