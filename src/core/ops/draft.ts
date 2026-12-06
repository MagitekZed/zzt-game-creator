/**
 * BoardDraft: a private, mutable working copy of one Board on which the
 * engine routines run exactly as the Pascal code runs them on the global
 * `Board` (GAME.PAS AddStat, RemoveStat, GetStatIdAt,
 * BoardPrepareTileForPlacement, MoveStat). Every public operation opens a
 * draft, applies one or many routine calls, and `finish()`es it into a new
 * immutable Board plus an EditReport.
 *
 * Immutability: the draft copies the two tile arrays and the stats array.
 * Stat records are never edited; a changed stat is replaced by a new object.
 * `board.raw` and every untouched stat's `raw` are kept, because the format
 * layer overlays the semantic fields on them (01 §10.1); stats created here
 * have no `raw`.
 *
 * Internal to the ops package (not re-exported from ops/index.ts).
 */

import { MAX_STAT, inBoard, tileIndex } from '../model'
import type { Board, ByteString, Stat } from '../model'
import { E, getElement } from '../elements'
import { TILE_BOARD_EDGE } from '../create'
import { bytesEqual } from '../bytes'
import { assertEditable } from './args'
import { codeOwner, dropProgram, takeProgram } from './binds'
import { refusal } from './report'
import type { CodeMove, EditResult, Refusal, RefusalReason, RemovedStat } from './report'

export interface Tile {
  readonly element: number
  readonly color: number
}

/**
 * The fields AddStat copies from its `template: TStat` (GAME.PAS AddStat:
 * `Board.Stats[Board.StatCount] := template`, then X, Y, Cycle, Under and
 * DataPos are overwritten). `code` stands for `template.Data`/`DataLen`:
 * AddStat gives the new stat its own copy (`GetMem` + `Move`). `cycle` is
 * used only where the caller takes the cycle from the template (the editor's
 * copied-stat placement passes `copiedStat.Cycle`).
 */
export interface StatTemplate {
  readonly stepX: number
  readonly stepY: number
  readonly p1: number
  readonly p2: number
  readonly p3: number
  /** Default -1 (StatTemplateDefault). */
  readonly follower?: number
  /** Default -1 (StatTemplateDefault). */
  readonly leader?: number
  /** Default '' (no code). */
  readonly code?: ByteString
  readonly cycle?: number
}

/** GAME.PAS `StatTemplateDefault`: everything 0 except Follower = Leader = -1; no data. */
export const STAT_TEMPLATE_DEFAULT: StatTemplate = Object.freeze({
  stepX: 0,
  stepY: 0,
  p1: 0,
  p2: 0,
  p3: 0,
  follower: -1,
  leader: -1,
  code: '',
  cycle: 0,
})

interface RemovedEntry {
  readonly id: number
  readonly stat: Stat
  readonly element: number
}

export class BoardDraft {
  readonly source: Board
  readonly elements: Uint8Array
  readonly colors: Uint8Array
  readonly stats: Stat[]
  /** Stat identity, parallel to `stats`: the input index for original stats, a negative number for created ones. */
  private readonly ids: number[]
  private nextNewId = -1
  private readonly removed: RemovedEntry[] = []
  private readonly addedIds: number[] = []
  private readonly moves: Array<{ from: number; to: number }> = []
  private readonly cutIds = new Set<number>()
  private readonly refusals: Refusal[] = []

  constructor(board: Board) {
    assertEditable(board)
    this.source = board
    this.elements = board.elements.slice()
    this.colors = board.colors.slice()
    this.stats = board.stats.slice()
    this.ids = board.stats.map((_, i) => i)
  }

  /** `Board.Tiles[x][y]`; outside the playfield it is the in-memory edge ring (TileBoardEdge, GAME.PAS BoardCreate). */
  tile(x: number, y: number): Tile {
    const i = tileIndex(x, y)
    if (i < 0) return TILE_BOARD_EDGE
    return { element: this.elements[i] as number, color: this.colors[i] as number }
  }

  /** Writes a tile; writes outside the playfield are dropped (the ring is never stored in files, 04 §4.1). */
  setTile(x: number, y: number, element: number, color: number): void {
    const i = tileIndex(x, y)
    if (i < 0) return
    this.elements[i] = element & 0xff
    this.colors[i] = color & 0xff
  }

  refuse(x: number, y: number, reason: RefusalReason): void {
    this.refusals.push(refusal(x, y, reason))
  }

  /** True when the board is full: AddStat needs `Board.StatCount < MAX_STAT`. */
  isFull(): boolean {
    return this.stats.length - 1 >= MAX_STAT
  }

  /** GAME.PAS GetStatIdAt: the lowest stat index at (x, y), or -1. */
  getStatIdAt(x: number, y: number): number {
    for (let i = 0; i < this.stats.length; i++) {
      const s = this.stats[i] as Stat
      if (s.x === x && s.y === y) return i
    }
    return -1
  }

  /**
   * GAME.PAS AddStat(tx, ty, element, color, tcycle, template). Returns the new
   * stat's index, or -1 when the board is full (AddStat then does nothing).
   *   Stats[new] := template; X, Y := tx, ty; Cycle := tcycle;
   *   Under := Tiles[tx][ty]; DataPos := 0; Data := own copy of template.Data;
   *   if ElementDefs[Tiles[tx][ty].Element].PlaceableOnTop
   *     then Color := (color and $0F) + (Tiles[tx][ty].Color and $70)  { blink bit dropped }
   *     else Color := color;
   *   Element := element
   */
  addStat(tx: number, ty: number, element: number, color: number, tcycle: number, template: StatTemplate): number {
    if (this.isFull()) return -1
    const under = this.tile(tx, ty)
    const stat: Stat = {
      x: tx,
      y: ty,
      stepX: template.stepX,
      stepY: template.stepY,
      cycle: tcycle,
      p1: template.p1,
      p2: template.p2,
      p3: template.p3,
      follower: template.follower ?? -1,
      leader: template.leader ?? -1,
      underElement: under.element,
      underColor: under.color,
      dataPos: 0,
      code: template.code ?? '',
      bindIndex: 0,
    }
    const tileColor = getElement(under.element).placeableOnTop ? (color & 0x0f) + (under.color & 0x70) : color
    this.setTile(tx, ty, element, tileColor)
    return this.pushStat(stat)
  }

  /** Appends a complete stat record (no AddStat semantics, no limit check). Returns its index. */
  pushStat(stat: Stat): number {
    const id = this.nextNewId--
    this.stats.push(stat)
    this.ids.push(id)
    this.addedIds.push(id)
    return this.stats.length - 1
  }

  /** Replaces stat `i`'s record. */
  replaceStat(i: number, stat: Stat): void {
    this.stats[i] = stat
  }

  /**
   * GAME.PAS RemoveStat(statId), plus the model's equivalent of the shared
   * Data pointer (04 S-CODE-7):
   *
   *   Tiles[X][Y] := Under;
   *   for i := 1 to StatCount do begin            { stat 0 is skipped }
   *     if Follower >= statId then if Follower = statId then Follower := -1 else Follower := Follower - 1;
   *     if Leader  >= statId then if Leader  = statId then Leader  := -1 else Leader  := Leader  - 1;
   *   end;
   *   for i := statId + 1 to StatCount do Stats[i - 1] := Stats[i]; StatCount := StatCount - 1
   *
   * RemoveStat frees the code only when no other stat shares the pointer; the
   * others keep running it. In the model the code therefore moves to the
   * lowest remaining member of the group and the members bound to the removed
   * stat re-point to it; bind indices above statId are decremented. A self or
   * forward bind to the removed stat (which in ZZT loads stale memory) is
   * cleared to 0.
   */
  removeStat(statId: number): void {
    const stats = this.stats
    const s = stats[statId] as Stat
    const count = stats.length - 1

    // --- code ownership (model) -------------------------------------------
    const owner = codeOwner(stats, statId)
    let replacement = 0
    if (owner >= 0 && owner !== statId) {
      replacement = owner
    } else if (owner === statId) {
      let heir = -1
      for (let j = statId + 1; j < stats.length; j++) {
        if (codeOwner(stats, j) === statId) {
          heir = j
          break
        }
      }
      if (heir > 0) {
        // The heir takes the program with its identity (Stat.pid), so editor metadata follows it.
        stats[heir] = takeProgram(stats[heir] as Stat, s, s.code)
        this.moves.push({ from: this.ids[statId] as number, to: this.ids[heir] as number })
        replacement = heir
      }
    }
    for (let j = 0; j < stats.length; j++) {
      if (j === statId) continue
      const t = stats[j] as Stat
      let k = t.bindIndex
      if (k === statId) k = j > statId ? replacement : 0
      if (k > statId) k -= 1
      // A bind cleared to 0 starts a program of its own (a new program identity; a member never has one).
      if (k !== t.bindIndex) stats[j] = k === 0 ? dropProgram({ ...t, bindIndex: 0 }) : { ...t, bindIndex: k }
    }

    // --- RemoveStat --------------------------------------------------------
    const player = stats[0]
    if (player !== undefined && this.isUnderPlayer(statId)) {
      // Deviation (see isUnderPlayer): the Under goes under the player, whose tile stays.
      this.removed.push({ id: this.ids[statId] as number, stat: s, element: player.underElement })
      stats[0] = { ...player, underElement: s.underElement, underColor: s.underColor }
    } else {
      this.removed.push({ id: this.ids[statId] as number, stat: s, element: this.tile(s.x, s.y).element })
      this.setTile(s.x, s.y, s.underElement, s.underColor)
    }
    for (let i = 1; i <= count; i++) {
      const t = stats[i] as Stat
      let { follower, leader } = t
      let cut = false
      if (follower >= statId) {
        if (follower === statId) {
          follower = -1
          cut = true
        } else follower -= 1
      }
      if (leader >= statId) {
        if (leader === statId) {
          leader = -1
          cut = true
        } else leader -= 1
      }
      if (follower !== t.follower || leader !== t.leader) stats[i] = { ...t, follower, leader }
      if (cut && i !== statId) this.cutIds.add(this.ids[i] as number)
    }
    stats.splice(statId, 1)
    this.ids.splice(statId, 1)
  }

  /**
   * GAME.PAS BoardPrepareTileForPlacement(x, y): a non-player stat there is
   * removed (its Under comes back); with no stat, a tile that is not
   * PlaceableOnTop becomes Empty **keeping its colour byte**; the player's
   * tile cannot be modified (returns false).
   */
  prepareTileForPlacement(x: number, y: number): boolean {
    const statId = this.getStatIdAt(x, y)
    if (statId > 0) {
      this.removeStat(statId)
      return true
    }
    if (statId < 0) {
      const t = this.tile(x, y)
      if (!getElement(t.element).placeableOnTop) this.setTile(x, y, E.EMPTY, t.color)
      return true
    }
    return false
  }

  /**
   * GAME.PAS MoveStat(statId, newX, newY):
   *   Under := Tiles[newX][newY];
   *   if Tiles[X][Y].Element = E_PLAYER then new Color := old Color
   *   else if Tiles[newX][newY].Element = E_EMPTY then new Color := old Color and $0F
   *   else new Color := (old Color and $0F) + (Tiles[newX][newY].Color and $70);
   *   new Element := old Element; Tiles[X][Y] := old Under; X, Y := newX, newY
   * (The torch redraw that follows has no data effect.)
   */
  moveStat(statId: number, newX: number, newY: number): void {
    const s = this.stats[statId] as Stat
    const player = this.stats[0]
    const hidden = player !== undefined && this.isUnderPlayer(statId)
    const target = this.tile(newX, newY)
    // A stat under the player (isUnderPlayer) owns stat 0's Under tile, not the Player tile shown there.
    const cur = hidden ? { element: player.underElement, color: player.underColor } : this.tile(s.x, s.y)
    let color: number
    if (cur.element === E.PLAYER) color = cur.color
    else if (target.element === E.EMPTY) color = cur.color & 0x0f
    else color = (cur.color & 0x0f) + (target.color & 0x70)
    this.setTile(newX, newY, cur.element, color)
    if (hidden) this.stats[0] = { ...player, underElement: s.underElement, underColor: s.underColor }
    else this.setTile(s.x, s.y, s.underElement, s.underColor)
    this.stats[statId] = { ...s, x: newX, y: newY, underElement: target.element, underColor: target.color }
  }

  /**
   * True when non-player stat `i` stands on stat 0's cell and that cell shows
   * the Player: the stat is hidden under the player, as a passage is after
   * BoardPassageTeleport moves the player onto it (stat 0's Under is then the
   * passage tile). The engine never removes or moves such a stat itself; if
   * RemoveStat/MoveStat ran literally they would write over the Player tile
   * (the player then turns into whatever Under was, and MoveStat would carry
   * the Player glyph away). The editing operations instead treat stat 0's
   * Under as that stat's tile: removing it gives stat 0 its Under, moving it
   * takes the Under tile along. Reached only through removeStat/moveStat on
   * such a stat (placement never touches the player's cell).
   */
  private isUnderPlayer(i: number): boolean {
    if (i <= 0) return false
    const p = this.stats[0]
    const s = this.stats[i]
    return p !== undefined && s !== undefined && p.x === s.x && p.y === s.y && this.tile(s.x, s.y).element === E.PLAYER
  }

  /**
   * EDITOR.PAS EditorLoop, F1 Z (Player): `if EditorPrepareModifyTile(x, y)
   * then MoveStat(0, x, y)`. Returns false (and records the refusal) when the
   * target is outside the board, holds the player, or the board has no stat 0.
   */
  movePlayer(x: number, y: number): boolean {
    if (!inBoard(x, y)) {
      this.refuse(x, y, 'out-of-board')
      return false
    }
    if (this.stats.length === 0) {
      this.refuse(x, y, 'no-player')
      return false
    }
    if (!this.prepareTileForPlacement(x, y)) {
      this.refuse(x, y, 'player')
      return false
    }
    this.moveStat(0, x, y)
    return true
  }

  /** The new Board (the source itself when nothing changed) and the report. */
  finish(): EditResult {
    const src = this.source
    const sameElements = bytesEqual(this.elements, src.elements)
    const sameColors = bytesEqual(this.colors, src.colors)
    const sameStats = this.stats.length === src.stats.length && this.stats.every((s, i) => s === src.stats[i])
    const board: Board =
      sameElements && sameColors && sameStats
        ? src
        : {
            ...src,
            elements: sameElements ? src.elements : this.elements,
            colors: sameColors ? src.colors : this.colors,
            stats: sameStats ? src.stats : this.stats,
          }
    const finalIndex = (id: number): number => this.ids.indexOf(id)
    const removedStats: RemovedStat[] = this.removed
      .filter((r) => r.id >= 0)
      .map((r) => ({ index: r.id, stat: r.stat, element: r.element }))
    const codeMoves: CodeMove[] = this.moves.filter((m) => m.from >= 0).map((m) => ({ from: m.from, to: finalIndex(m.to) }))
    const linksCut = [...this.cutIds].map(finalIndex).filter((i) => i >= 0).sort((a, b) => a - b)
    return {
      board,
      report: {
        removedStats,
        addedStats: this.addedIds.map(finalIndex).filter((i) => i >= 0),
        codeMoves,
        linksCut,
        refused: this.refusals.slice(),
      },
    }
  }
}
