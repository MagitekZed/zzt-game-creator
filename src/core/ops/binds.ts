/**
 * #bind groups in the model.
 *
 * In the engine a bind is a shared `Data` pointer: BoardOpen gives a stat with
 * DataLen = -k the pointer of stat k (already resolved, so chains resolve to
 * the first stat that holds the bytes), and BoardClose writes
 * DataLen = -(highest earlier sharer) (GAME.PAS BoardOpen L261-264,
 * BoardClose L192-199; 01 §4.8). The model stores `bindIndex = k`; a group is
 * every stat whose chain of backward binds ends at the same owner, and the
 * owner holds `code`. A bind is valid only when 1 <= k < own index
 * (04 S-CODE-2); anything else loads stale memory in ZZT and is treated here
 * as "no group".
 */

import type { ByteString, Stat } from '../model'

/**
 * The stat that holds the code `i` runs: `i` itself when it is not bound,
 * otherwise the end of its chain of valid backward binds. -1 when the chain
 * contains a self or forward bind (or `i` does not exist).
 */
export function codeOwner(stats: readonly Stat[], i: number): number {
  let j = i
  for (let guard = 0; guard <= stats.length; guard++) {
    const s = stats[j]
    if (s === undefined) return -1
    const k = s.bindIndex
    if (k <= 0) return j
    if (k >= j) return -1
    j = k
  }
  return -1
}

/**
 * Every stat that runs the same code as `i` (ascending, `i` included): the
 * members of its bind group. A stat with an invalid bind is a group of one.
 */
export function bindGroup(stats: readonly Stat[], i: number): number[] {
  const owner = codeOwner(stats, i)
  if (owner < 0) return [i]
  const members: number[] = []
  for (let j = owner; j < stats.length; j++) if (codeOwner(stats, j) === owner) members.push(j)
  return members
}

/** The code stat `i` runs (its owner's code; '' for an invalid bind). */
export function codeOf(stats: readonly Stat[], i: number): ByteString {
  const owner = codeOwner(stats, i)
  return owner < 0 ? '' : (stats[owner]?.code ?? '')
}

/**
 * Program identity (Stat.pid, an editor field core only carries): `s` becomes
 * the owner of the code `from` owned, with `code`. The program's identity
 * moves with the code, so editor metadata about the program (ignored lint
 * findings, line suppressions, code tabs) follows it to the new owner.
 */
export function takeProgram(s: Stat, from: Stat | undefined, code: ByteString): Stat {
  const { pid: _drop, ...rest } = s
  return from?.pid !== undefined ? { ...rest, code, bindIndex: 0, pid: from.pid } : { ...rest, code, bindIndex: 0 }
}

/** `s` without a program identity: it starts a new program or becomes a bound member (the same object when it has none). */
export function dropProgram(s: Stat): Stat {
  if (s.pid === undefined) return s
  const { pid: _drop, ...rest } = s
  return rest
}

/**
 * Takes stat `i` out of its bind group, mutating the (already copied) array
 * `stats` by replacing records, never by editing them. The rest of the group
 * keeps running the same code:
 * - `i` owned the code: the lowest other member becomes the owner (receives
 *   the code) and every member bound directly to `i` re-points to it
 *   (04 S-CODE-7);
 * - `i` was a bound member: members bound directly to `i` re-point to the owner.
 * `i` itself is left as it was; the caller rewrites it. Returns the code `i`
 * ran before, and the new owner of the rest of the group (-1 if none). An
 * heir takes the program's identity with the code (takeProgram).
 */
export function detachFromGroup(stats: Stat[], i: number): { code: ByteString; heir: number } {
  const code = codeOf(stats, i)
  const owner = codeOwner(stats, i)
  const self = stats[i]
  if (owner < 0 || self === undefined) return { code, heir: -1 }
  if (owner === i) {
    const members: number[] = []
    for (let j = i + 1; j < stats.length; j++) if (codeOwner(stats, j) === i) members.push(j)
    const heir = members[0]
    if (heir === undefined) return { code, heir: -1 }
    stats[heir] = takeProgram(stats[heir] as Stat, self, self.code)
    for (const j of members) {
      const s = stats[j] as Stat
      if (j !== heir && s.bindIndex === i) stats[j] = { ...s, bindIndex: heir }
    }
    return { code, heir }
  }
  for (let j = i + 1; j < stats.length; j++) {
    const s = stats[j] as Stat
    if (s.bindIndex === i) stats[j] = { ...s, bindIndex: owner }
  }
  return { code, heir: owner }
}
