import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { placeElement } from '../../core/ops'
import { rectSelection } from '../../state/slices/editor'
import { DEFAULT_OVERLAYS } from '../../state/slices/view'
import { worldWithBoards, withTile } from '../../state/testUtils'
import type { OverlayInput, Paint2D } from './overlayPaint'
import { NO_EFFECTS, drawPill, liveEffects, locateDuration, paintOverlay, pillSize } from './overlayPaint'

/** A 2D context that records calls (jsdom/node have no canvas). */
function recorder(): Paint2D & { calls: string[] } {
  const calls: string[] = []
  const rec =
    (name: string) =>
    (...args: unknown[]): void => {
      calls.push(`${name}(${args.map((a) => (typeof a === 'number' ? Math.round(a * 10) / 10 : typeof a)).join(',')})`)
    }
  return {
    calls,
    save: rec('save'),
    restore: rec('restore'),
    clearRect: rec('clearRect'),
    fillRect: rec('fillRect'),
    strokeRect: rec('strokeRect'),
    beginPath: rec('beginPath'),
    closePath: rec('closePath'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    rect: rec('rect'),
    arc: rec('arc'),
    ellipse: rec('ellipse'),
    fill: rec('fill'),
    stroke: rec('stroke'),
    clip: rec('clip'),
    setLineDash: rec('setLineDash'),
    fillText: rec('fillText'),
    measureText: (t: string) => ({ width: t.length * 6 }) as TextMetrics,
    drawImage: rec('drawImage'),
    translate: rec('translate'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineDashOffset: 0,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
  } as unknown as Paint2D & { calls: string[] }
}

function input(over: Partial<OverlayInput> = {}): OverlayInput {
  const world = over.world ?? worldWithBoards(2)
  return {
    world,
    boardIndex: 1,
    board: world.boards[1],
    cells: null,
    overlays: DEFAULT_OVERLAYS,
    expert: false,
    step: 2,
    dpr: 1,
    margin: 32,
    cursor: { x: 30, y: 12 },
    mode: 'normal',
    modality: 'keyboard',
    zztCursor: false,
    textCaret: null,
    shapeAnchor: null,
    hover: null,
    selection: null,
    float: null,
    preview: null,
    diagnostics: [],
    ignored: [],
    readOnly: false,
    reducedMotion: false,
    ...over,
  }
}

const SIZE = { width: 960 + 64, height: 700 + 64 }

describe('paintOverlay', () => {
  it('draws the keyboard cursor as two 1 px rings outside the cell (§3.3) and is static', () => {
    const ctx = recorder()
    const next = paintOverlay(ctx, input(), NO_EFFECTS, 0, () => null, SIZE)
    expect(next).toBeNull()
    // Cell (30,12) at step 2: x = 32 + 29·16 = 496, y = 32 + 11·28 = 340.
    expect(ctx.calls).toContain('strokeRect(494.5,338.5,19,31)')
    expect(ctx.calls).toContain('strokeRect(495.5,339.5,17,29)')
  })

  it('animates marching ants while a selection exists, statically under reduced motion', () => {
    const sel = rectSelection({ x: 2, y: 2 }, { x: 5, y: 4 })
    expect(paintOverlay(recorder(), input({ selection: sel }), NO_EFFECTS, 100, () => null, SIZE)).toBe(0)
    expect(paintOverlay(recorder(), input({ selection: sel, reducedMotion: true }), NO_EFFECTS, 100, () => null, SIZE)).toBeNull()
  })

  it('draws stat markers, the player ring and passage/object labels without throwing', () => {
    let w = worldWithBoards(2)
    const boards = w.boards.slice()
    boards[1] = placeElement(boards[1], 10, 10, E.LION, 0x0c, { exactColor: true }).board
    w = { ...w, boards }
    w = withTile(w, 1, 4, 4, 77, 0x0f)
    const ctx = recorder()
    paintOverlay(ctx, input({ world: w, board: w.boards[1], expert: true, step: 3, modality: 'mouse', hover: { x: 10, y: 10 } }), NO_EFFECTS, 0, () => null, SIZE)
    // invalid "?" for element 77
    expect(ctx.calls.some((c) => c.startsWith('fillText(string'))).toBe(true)
    expect(ctx.calls.some((c) => c.startsWith('ellipse('))).toBe(true)
  })

  it('draws tool previews: ghosts with sprites, fill tint, refused X and a label', () => {
    const ctx = recorder()
    let sprites = 0
    paintOverlay(
      ctx,
      input({ preview: { ghost: [{ x: 3, y: 3, char: 219, attr: 0x0e }, { x: 4, y: 3 }], refused: [{ x: 5, y: 5 }], label: '12 tiles' } }),
      NO_EFFECTS,
      0,
      () => {
        sprites++
        return {} as CanvasImageSource
      },
      SIZE,
    )
    expect(sprites).toBe(1)
    expect(ctx.calls.filter((c) => c.startsWith('drawImage')).length).toBe(1)
    expect(ctx.calls.some((c) => c.startsWith('fillText(string'))).toBe(true)
  })

  it('runs flashes and expires effects', () => {
    const effects = { ...NO_EFFECTS, flashes: [{ rect: { x: 2, y: 2, w: 3, h: 1 }, kind: 'locate' as const, start: 0 }] }
    expect(paintOverlay(recorder(), input(), effects, 10, () => null, SIZE)).toBe(0)
    expect(liveEffects(effects, locateDuration(false) + 1, false).flashes).toHaveLength(0)
    expect(liveEffects(effects, 10, false)).toBe(effects)
    const undo = { ...NO_EFFECTS, flashes: [{ rect: { x: 1, y: 1, w: 1, h: 1 }, kind: 'undo' as const, start: 0 }] }
    expect(liveEffects(undo, 500, false).flashes).toHaveLength(0)
  })

  it('blinks the text caret and the ZZT cursor on timers', () => {
    const caret = paintOverlay(recorder(), input({ mode: 'text', textCaret: { x: 5, y: 5, startX: 5 } }), NO_EFFECTS, 100, () => null, SIZE)
    expect(caret).toBe(530 - 100)
    const zzt = paintOverlay(recorder(), input({ zztCursor: true }), NO_EFFECTS, 100, () => null, SIZE)
    expect(zzt).toBe(267 - 100)
  })

  it('sizes label pills from the text', () => {
    const ctx = recorder()
    expect(pillSize(ctx, '@guard', 1)).toEqual({ w: 44, h: 14 })
    drawPill(ctx, '→ 4', 0, 0, 1, true)
    expect(ctx.calls).toContain('setLineDash(object)')
  })
})
