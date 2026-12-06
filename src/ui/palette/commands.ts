/**
 * WP4 Brush & palette commands (BUILD-PLAN §5, UI-SPEC §6.3, §6.4, §9.1,
 * §20.2). Keys per preset:
 *
 * | Command                  | Modern  | ZZT 3.2          | KevEdit |
 * |--------------------------|---------|------------------|---------|
 * | brush.nextFg             | C       | C (9–15 only)    | c       |
 * | brush.nextBg             | Shift+C | —                | C       |
 * | brush.swapColours        | X       | —                | r       |
 * | brush.toggleBlink        | K       | —                | v       |
 * | brush.colourMatrix       | Shift+K | —                | k       |
 * | brush.toggleZztColours   | D       | D                | d       |
 * | brush.nextSlot           | P       | P (6 entries)    | p       |
 * | brush.prevSlot           | Shift+P | —                | P       |
 * | brush.slot0 … slot9      | 0–9     | —                | 0–9     |
 * | brush.acquire            | A       | —                | a       |
 * | brush.lockSlots          | (pin)   | —                | /       |
 * | palette.focusSearch      | /       | —                | —       |
 * | palette.toggleFavourite  | —       | —                | —       |
 * | palette.toggleDock       | —       | —                | —       |
 *
 * KevEdit's upper-case keys are Shift chords (keymaps.ts: case never implies
 * Shift). Digit 1–5 select patterns 1–5 (█ ▓ ▒ empty ╬), 6–9 and 0 the five
 * visible slots (chip indices 5..9). The ZZT-preset differences of C and P
 * (colours 9–15 only; 5 patterns + the copied tile) live in the editor
 * slice (`cycleFg`, `cycleSlot`).
 */

import type { Command, CommandContext, CommandRegistry } from '../../state/commands'
import { keys } from '../../state/keymaps'
import { PATTERN_COUNT } from '../../state/types'
import { appStore } from '../../state/store'
import { elementLabel } from './catalog'
import { paletteStore } from './paletteStore'
import { revealLeftDock } from '../shell/dockAccess'
import { installRecentTracker, isFavourite, toggleFavourite } from './placement'

/** Unified chip index for a digit key: 1–5 → patterns 0..4, 6–9 → slots 5..8, 0 → slot 9 (§6.4). */
export function slotIndexForDigit(d: number): number {
  return d === 0 ? 9 : d - 1
}

const PATTERN_NAMES = ['Solid', 'Normal', 'Breakable', 'Empty', 'Line wall'] as const

function slotTitle(d: number): string {
  const i = slotIndexForDigit(d)
  if (i < PATTERN_COUNT) return `Brush: pattern ${d} (${PATTERN_NAMES[i]})`
  return `Brush: slot ${d}`
}

/**
 * Make sure the LeftDock is visible (palette.focusSearch, matrix without a
 * host): un-collapsed, out of Focus mode, and as the left flyout when it
 * can't be laid out (Code panel squeeze or < 1280 px; ux-3).
 */
function showDock(ctx: CommandContext): void {
  revealLeftDock(ctx.get)
}

export function paletteCommands(): Command[] {
  const cmds: Command[] = [
    {
      id: 'brush.nextFg',
      title: 'Next foreground colour',
      category: 'Brush',
      scope: 'board',
      description: 'Cycles the colour the next element is placed in (ZZT 3.2 preset: Blue … White only).',
      keywords: ['colour', 'color', 'cycle'],
      keys: { modern: keys('C'), zzt: keys('C'), kevedit: keys('C') },
      run: (ctx) => ctx.get().editor.cycleFg(1),
    },
    {
      id: 'brush.nextBg',
      title: 'Next background colour',
      category: 'Brush',
      scope: 'board',
      keywords: ['colour', 'color', 'background'],
      keys: { modern: keys('Shift+C'), zzt: [], kevedit: keys('Shift+C') },
      run: (ctx) => ctx.get().editor.cycleBg(1),
    },
    {
      id: 'brush.swapColours',
      title: 'Swap foreground and background',
      category: 'Brush',
      scope: 'board',
      keywords: ['colour', 'color', 'swap', 'invert'],
      keys: { modern: keys('X'), zzt: [], kevedit: keys('R') },
      run: (ctx) => ctx.get().editor.swapColours(),
    },
    {
      id: 'brush.toggleBlink',
      title: 'Blink',
      category: 'Brush',
      scope: 'board',
      description: 'Toggles the blink bit of the chosen colour.',
      keywords: ['colour', 'color', 'flash'],
      keys: { modern: keys('K'), zzt: [], kevedit: keys('V') },
      checked: (ctx) => ctx.get().editor.choice.blink,
      run: (ctx) => ctx.get().editor.toggleBlink(),
    },
    {
      id: 'brush.colourMatrix',
      title: 'Colour matrix…',
      category: 'Brush',
      scope: 'board',
      description: 'All 128 foreground/background combinations drawn with the brush.',
      keywords: ['colour', 'color', 'picker', 'palette'],
      keys: { modern: keys('Shift+K'), zzt: [], kevedit: keys('K') },
      run: (ctx) => {
        if (paletteStore.getState().matrixHosts.length === 0) showDock(ctx)
        paletteStore.getState().requestMatrix(ctx.source === 'key' ? 'keyboard' : 'mouse')
      },
    },
    {
      id: 'brush.toggleZztColours',
      title: 'ZZT colours',
      category: 'Brush',
      scope: 'board',
      description: "On: new elements get the colour ZZT's own editor would give them. Off: exactly the colour you chose.",
      keywords: ['colour', 'color', 'default', 'exact'],
      keys: { modern: keys('D'), zzt: keys('D'), kevedit: keys('D') },
      checked: (ctx) => ctx.get().editor.zztColours,
      run: (ctx) => ctx.get().editor.toggleZztColours(),
    },
    {
      id: 'brush.nextSlot',
      title: 'Next pattern or slot',
      category: 'Brush',
      scope: 'board',
      keywords: ['pattern', 'slot', 'brush'],
      keys: { modern: keys('P'), zzt: keys('P'), kevedit: keys('P') },
      run: (ctx) => ctx.get().editor.cycleSlot(1),
    },
    {
      id: 'brush.prevSlot',
      title: 'Previous pattern or slot',
      category: 'Brush',
      scope: 'board',
      keywords: ['pattern', 'slot', 'brush'],
      keys: { modern: keys('Shift+P'), zzt: [], kevedit: keys('Shift+P') },
      run: (ctx) => ctx.get().editor.cycleSlot(-1),
    },
    {
      id: 'brush.acquire',
      title: 'Add tile at cursor to slots',
      category: 'Brush',
      scope: 'board',
      description: 'Copies the tile under the keyboard cursor into the brush slots, even when they are locked.',
      keywords: ['acquire', 'slot', 'copy', 'pick'],
      keys: { modern: keys('A'), zzt: [], kevedit: keys('A') },
      run: (ctx) => ctx.get().editor.acquire(),
    },
    {
      id: 'brush.lockSlots',
      title: 'Lock brush slots',
      category: 'Brush',
      scope: 'board',
      description: 'Locked slots keep their brushes: new picks no longer push into them.',
      keywords: ['slot', 'pin', 'freeze'],
      keys: { modern: [], zzt: [], kevedit: keys('/') },
      checked: (ctx) => ctx.get().editor.slotsLocked,
      run: (ctx) => ctx.get().editor.toggleSlotLock(),
    },
    {
      id: 'palette.focusSearch',
      title: 'Search elements',
      category: 'Brush',
      scope: 'board',
      keywords: ['element', 'find', 'palette'],
      keys: { modern: keys('/'), zzt: [], kevedit: [] },
      run: (ctx) => {
        showDock(ctx)
        if (ctx.get().view.layout.leftTab !== 'elements') ctx.get().view.setLayout({ leftTab: 'elements' })
        paletteStore.getState().requestSearchFocus()
      },
    },
    {
      id: 'palette.toggleFavourite',
      title: 'Favourite the brush element',
      category: 'Brush',
      scope: 'global',
      description: 'Adds the current brush element to (or removes it from) the ★ tab.',
      keywords: ['star', 'favorite', 'element'],
      keys: { modern: [], zzt: [], kevedit: [] },
      checked: (ctx) => isFavourite(ctx.get(), ctx.get().editor.brush.element),
      run: (ctx) => {
        const s = ctx.get()
        const el = s.editor.brush.element
        const was = isFavourite(s, el)
        // Refused in a read-only tab: keep doc.setMeta's lock HUD (r1-5).
        if (!toggleFavourite(ctx.get, el)) return
        s.view.showHud({ text: `${elementLabel(el)} ${was ? 'removed from' : 'added to'} favourites`, kind: 'info', durationMs: 1600 })
      },
    },
    {
      id: 'palette.toggleDock',
      title: 'Left dock (elements, boards, brush)',
      category: 'View',
      scope: 'global',
      keywords: ['panel', 'sidebar', 'palette', 'collapse'],
      keys: { modern: [], zzt: [], kevedit: [] },
      checked: (ctx) => !ctx.get().view.layout.leftCollapsed && !ctx.get().view.layout.focusMode,
      run: (ctx) => {
        const l = ctx.get().view.layout
        const hidden = l.leftCollapsed || l.focusMode
        ctx.get().view.setLayout(hidden ? { leftCollapsed: false, focusMode: false } : { leftCollapsed: true })
        const p = ctx.get().prefs
        p.set('layout', { ...p.layout, leftCollapsed: !hidden })
      },
    },
  ]
  for (let d = 0; d <= 9; d++) {
    const index = slotIndexForDigit(d)
    const pattern = index < PATTERN_COUNT
    cmds.push({
      id: `brush.slot${d}`,
      title: slotTitle(d),
      category: 'Brush',
      scope: 'board',
      keywords: pattern ? ['pattern', PATTERN_NAMES[index].toLowerCase()] : ['slot'],
      palette: pattern,
      keys: { modern: keys(String(d)), zzt: [], kevedit: keys(String(d)) },
      enabled: (ctx) => pattern || ctx.get().editor.slots[index - PATTERN_COUNT] !== null,
      checked: (ctx) => ctx.get().editor.slotIndex === index,
      run: (ctx) => ctx.get().editor.selectSlot(index),
    })
  }
  return cmds
}

export function registerCommands(registry: CommandRegistry): void {
  registry.registerAll(paletteCommands())
  // "Recent" in the ★ tab follows placements in the app's document (§9.1).
  installRecentTracker(appStore)
}
