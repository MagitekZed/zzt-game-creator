/**
 * Byte-level code rules of 04 §8.1–8.2 (O-CODE-1..4, O-NAME-1); the
 * ZZT-OOP language itself is linted by core/oop (03 §16: L01–L03 are owned here).
 */

import type { Board } from '../model'
import { INT16_MAX, at, fmtBytes, plural } from './util'
import type { AddDiagnostic as Add } from './util'

/** The code after the O-CODE-1 fix: CRLF → CR, and LF → CR when the code has no CR at all (04 O-CODE-1). */
export function normalizeLineEndings(code: string): string {
  if (code.indexOf('\n') < 0) return code
  const crlf = code.replace(/\r\n/g, '\r')
  return code.indexOf('\r') < 0 ? crlf.replace(/\n/g, '\r') : crlf
}

export function checkCode(board: Board, add: Add): void {
  board.stats.forEach((s, i) => {
    if (i === 0 || s.bindIndex > 0 || s.code === '') return // stat 0: S-PLR-5; bound stats store no code
    const code = s.code
    const loc = { stat: i, x: s.x, y: s.y }
    const who = `The program of stat ${i} at ${at(s.x, s.y)}`
    // O-CODE-3: DataLen is an int16 (01 §4.7); the writer cannot store more.
    if (code.length > INT16_MAX) {
      add(
        'O-CODE-3',
        'block',
        `${who} is ${fmtBytes(code.length)} bytes; a program can hold at most 32,767.`,
        'The code length is stored as a signed 16-bit number, and a whole board must stay under 20,000 bytes anyway.',
        loc,
      )
    }
    let nul = 0
    let crlf = 0
    let loneLf = 0
    let cr = 0
    let atLines = 0
    for (let k = 0; k < code.length; k++) {
      const c = code.charCodeAt(k)
      if (c === 0) nul++
      else if (c === 13) cr++
      else if (c === 10) {
        if (k > 0 && code.charCodeAt(k - 1) === 13) crlf++
        else loneLf++
      } else if (c === 64 && k > 0 && code.charCodeAt(k - 1) === 13) atLines++
    }
    // O-CODE-4: OopReadChar returns #0 at end of data, and #0 ends the program (OOP.PAS L49–59, L817–829).
    if (nul > 0) {
      add(
        'O-CODE-4',
        'block',
        `${who} contains ${plural(nul, 'NUL byte')} (character 0).`,
        'ZZT cannot tell a 0 byte from the end of the program: reaching it halts the object like #end, ends a text line, and stops line skips, so everything after it runs only through label jumps. The fix removes the 0 bytes.',
        loc,
        'code-strip-nul',
      )
    }
    // O-CODE-1: lines end with CR only; LF is an ordinary character (OOP.PAS OopSkipLine L107–112, labels found as #13':').
    if (crlf > 0 || (loneLf > 0 && cr === 0)) {
      add(
        'O-CODE-1',
        'autofix',
        `${who} uses ${crlf > 0 ? 'Windows (CR LF)' : 'Unix (LF)'} line endings.`,
        'ZZT ends lines with CR only. An LF is an ordinary character (◙) at the start of the next line, which breaks labels (found as CR + ":"), commands and names there. The fix converts the line endings to CR.',
        loc,
        'code-line-endings',
      )
    }
    if (loneLf > 0 && cr > 0) {
      add(
        'O-CODE-4',
        'warn',
        `${who} contains ${plural(loneLf, 'LF byte')} (character 10).`,
        'ZZT shows byte 10 as the ◙ character; it is not a line break. If it was meant as a line break, labels, commands and names after it are not recognised. The fix turns them into CR line breaks.',
        loc,
        'code-lf-to-cr',
      )
    }
    // O-CODE-2: ZZT's editor (CopyStatDataToTextWindow L873–896) adds a line only at a CR and reads one byte past the end.
    if (!normalizeLineEndings(code).endsWith('\r')) {
      add(
        'O-CODE-2',
        'autofix',
        `${who} does not end with a line break (CR).`,
        'The game runs it fine, but ZZT\'s built-in editor drops or garbles an unterminated last line when the object is opened there. ZZT itself ends every line, including the last, with CR.',
        loc,
        'code-trailing-cr',
      )
    }
    // O-NAME-1: the name is read only from byte 0; an @ line elsewhere is skipped (OOP.PAS OopIterateStat L244–251, OopExecute L569–570).
    if (atLines > 0) {
      add(
        'O-NAME-1',
        'warn',
        `${who} has ${plural(atLines, '@name line')} after the first line.`,
        'ZZT reads an object\'s name only from the very first byte of its program. An @ line anywhere else is skipped like a comment, so it neither names nor renames the object.',
        loc,
      )
    }
  })
}
