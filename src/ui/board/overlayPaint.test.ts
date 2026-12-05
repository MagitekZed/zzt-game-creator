import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { placeElement } from '../../core/ops'
import { rectSelection } from '../../state/slices/editor'
import { DEFAULT_OVERLAYS } from '../../state/slices/view'
import { worldWithBoards, withTile } from '../../state/testUtils'
import { CHROME_COLORS, OVERLAY_TOKENS } from '../styles/tokens'
import type { OverlayInput, Paint2D } from './overlayPaint'
import { NO_EFFECTS, drawPill, liveEffects, locateDuration, paintOverlay, pillSize, previewLabelAnchor } from './overlayPaint'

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

/** A recorder that notes the fill/stroke style of every fillRect/strokeRect/stroke call. */
function styledRecorder(): Paint2D & { calls: string[] } {
  const ctx = recorder()
  const wrap = (name: 'fillRect' | 'strokeRect' | 'stroke' | 'fill', styleKey: 'fillStyle' | 'strokeStyle'): void => {
    const orig = ctx[name] as (...a: unknown[]) => void
    ;(ctx as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      ctx.calls.push(`${name}[${String(ctx[styleKey])}]`)
      orig(...args)
    }
  }
  wrap('fillRect', 'fillStyle')
  wrap('strokeRect', 'strokeStyle')
  wrap('stroke', 'strokeStyle')
  wrap('fill', 'fillStyle')
  return ctx
}

describe('tool previews: blocked and labelAt (§7.0.6, WP3 contract)', () => {
  const ghost = [{ x: 3, y: 3 }, { x: 4, y: 3 }]

  it('draws a refused-as-a-whole preview in --block, a normal one in the accent', () => {
    const normal = styledRecorder()
    paintOverlay(normal, input({ preview: { ghost, label: '2 tiles' } }), NO_EFFECTS, 0, () => null, SIZE)
    expect(normal.calls).toContain(`fillRect[${OVERLAY_TOKENS.fillPreview}]`)
    expect(normal.calls).toContain(`stroke[${OVERLAY_TOKENS.fillPreviewEdge}]`)
    expect(normal.calls.some((c) => c.includes(CHROME_COLORS.block))).toBe(false)

    const blocked = styledRecorder()
    paintOverlay(blocked, input({ preview: { ghost, label: 'Needs 2 stats · 1 free', blocked: true } }), NO_EFFECTS, 0, () => null, SIZE)
    expect(blocked.calls).toContain(`fillRect[${CHROME_COLORS.block}]`)
    expect(blocked.calls).toContain(`stroke[${CHROME_COLORS.block}]`)
    expect(blocked.calls).not.toContain(`fillRect[${OVERLAY_TOKENS.fillPreview}]`)
  })

  it('tints glyph ghosts and turns the shape outline --block when blocked', () => {
    const ctx = styledRecorder()
    paintOverlay(
      ctx,
      input({ preview: { ghost: [{ x: 3, y: 3, char: 234, attr: 0x0c }], outline: { x: 3, y: 3, w: 4, h: 2 }, blocked: true } }),
      NO_EFFECTS,
      0,
      () => ({}) as CanvasImageSource,
      SIZE,
    )
    expect(ctx.calls.filter((c) => c === `fillRect[${CHROME_COLORS.block}]`).length).toBeGreaterThanOrEqual(1)
    expect(ctx.calls.filter((c) => c === `stroke[${CHROME_COLORS.block}]`).length).toBeGreaterThanOrEqual(2)
  })

  it('anchors the label at labelAt, else the hover cell, else the cursor', () => {
    const p = { label: '5×4' }
    expect(previewLabelAnchor({ ...p, labelAt: { x: 7, y: 9 } }, { x: 40, y: 20 }, { x: 1, y: 1 })).toEqual({ x: 7, y: 9 })
    expect(previewLabelAnchor(p, { x: 40, y: 20 }, { x: 1, y: 1 })).toEqual({ x: 40, y: 20 })
    expect(previewLabelAnchor(p, null, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 })
  })

  it('draws the label pill beside labelAt (keyboard shape) even while the mouse hovers elsewhere', () => {
    const ctx = recorder()
    // labelAt (10,10) at step 2: pill x = 32 + 9·16 + 16 + 12 = 204; hover (50,20) would give 844.
    paintOverlay(ctx, input({ modality: 'mouse', hover: { x: 50, y: 20 }, preview: { outline: { x: 5, y: 5, w: 6, h: 6 }, label: '6×6', labelAt: { x: 10, y: 10 } } }), NO_EFFECTS, 0, () => null, SIZE)
    const text = ctx.calls.filter((c) => c.startsWith('fillText(string'))
    expect(text.length).toBe(1)
    // fillText(text, x + w/2, …): w = 3·6 + 8 = 26 → centre 204 + 13 = 217.
    expect(text[0]).toMatch(/^fillText\(string,217,/)
  })

  it('renders a blocked label as a refusal pill (solid --block border)', () => {
    const ctx = styledRecorder()
    drawPill(ctx, 'Needs 9 stats · 1 free', 0, 0, 1, 'block')
    expect(ctx.calls).toContain(`stroke[${CHROME_COLORS.block}]`)
    const warn = styledRecorder()
    drawPill(warn, '→ 4', 0, 0, 1, true)
    expect(warn.calls).toContain(`stroke[${CHROME_COLORS.warn}]`)
  })
})

describe('blink wall ray preview (§10.2)', () => {
  function blinkWorld(stepX: number, stepY: number) {
    let w = worldWithBoards(2)
    const boards = w.boards.slice()
    let b = placeElement(boards[1], 10, 5, E.BLINK_WALL, 0x0e, { exactColor: true, template: { stepX, stepY, p1: 4, p2: 4, p3: 0 } }).board
    b = placeElement(b, 15, 5, E.GEM, 0x0b, { exactColor: true }).board
    b = placeElement(b, 18, 5, E.SOLID, 0x0f, { exactColor: true }).board
    boards[1] = b
    w = { ...w, boards }
    return w
  }

  it('draws dashed --accent cells from the inspected wall to the first blocking tile', () => {
    const w = blinkWorld(1, 0)
    const ctx = styledRecorder()
    paintOverlay(ctx, input({ world: w, board: w.boards[1], inspected: { x: 10, y: 5 } }), NO_EFFECTS, 0, () => null, SIZE)
    // Cells 11..17 (the gem at 15 is destroyed by the ray; the solid wall at 18 stops it).
    expect(ctx.calls.filter((c) => c === `strokeRect[${CHROME_COLORS.accent}]`).length).toBe(7)
  })

  it('draws nothing when the inspected cell is not a blink wall or nothing is inspected', () => {
    const w = blinkWorld(1, 0)
    for (const inspected of [null, { x: 15, y: 5 }]) {
      const ctx = styledRecorder()
      paintOverlay(ctx, input({ world: w, board: w.boards[1], inspected }), NO_EFFECTS, 0, () => null, SIZE)
      expect(ctx.calls.filter((c) => c === `strokeRect[${CHROME_COLORS.accent}]`).length).toBe(0)
    }
  })
})
