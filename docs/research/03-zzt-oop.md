# 03 — ZZT-OOP reference (ZZT 3.2, exactly as implemented by `OOP.PAS`)

This document specifies ZZT-OOP, the object language of ZZT 3.2, as the engine actually parses and runs it. It is written for building a **syntax highlighter, an autocompleter and a linter** that never flags code ZZT 3.2 accepts, yet catches real errors. Every rule is derived from the Reconstruction of ZZT source. Secondary sources are used only for cross-checks; disagreements are listed in §17.

Companion documents: `01-file-format.md` (how programs are stored in a board: stat record, `DataLen`, negative `DataLen` for `#bind`, 20 000-byte board limit) and `02-elements.md` (element table, colours, cycles).

---

## 0. Sources and conventions

### 0.1 Sources

| Tag | Source |
|---|---|
| `OOP.PAS` | Reconstruction of ZZT, `SRC/OOP.PAS` (master), fetched from `https://raw.githubusercontent.com/asiekierka/reconstruction-of-zzt/master/SRC/OOP.PAS`. The whole language lives here. |
| `GAME.PAS`, `ELEMENTS.PAS`, `GAMEVARS.PAS`, `SOUNDS.PAS`, `TXTWIND.PAS`, `EDITOR.PAS`, `ZZT.PAS` | Same repository and branch, `SRC/` folder. |
| wiki:*Page* | ZZT wiki, `https://wiki.zzt.org/wiki/<Page>` (pages used: ZZT-OOP, Play, Put, Bind, Restore, Go, Change, Become, Take, If, Send, Lock, Zap, Char, Label, Flag). Secondary. |

The original author downloaded the source from the URLs above because the local folder `reference\reconstruction-of-zzt` did not exist at the time. The fact-check (see "Verification log" at the end) re-derived every claim from the local copy `reference\reconstruction-of-zzt\SRC\`, which now exists and is byte-identical to the downloaded copy for `OOP.PAS`, `GAME.PAS`, `GAMEVARS.PAS`, `ELEMENTS.PAS`, `SOUNDS.PAS` and `TXTWIND.PAS`. Line numbers such as `OOP.PAS:599` refer to those files. Procedure names are given as well, so the citations survive line drift.

### 0.2 Conventions

* `#13` is the byte 0x0D (CR), `#39` is the apostrophe `'`, and `#0` is the NUL "end of data" sentinel returned by `OopReadChar`.
* A **word** is the result of `OopReadWord` (§1.3). A **value** is the result of `OopReadValue` (§1.4).
* The **executor** is the stat whose program is running (`statId` in `OopExecute`).
* "Ends the turn" means the `repeat … until` loop of `OopExecute` stops, and the object does nothing more until its next tick.
* **UNVERIFIED** marks a statement that could not be confirmed from the source or a reliable secondary source.
* Severity names (ERROR / WARNING / STYLE) are defined in §16.

### 0.3 Engine state that ZZT-OOP uses

From `GAMEVARS.PAS`:

| Identifier | Declaration | Meaning for OOP |
|---|---|---|
| `OopChar` | `char` | last character read |
| `OopWord` | `string[20]` | last word read. **Max 20 characters**: longer words are silently truncated. |
| `OopValue` | `integer` (16-bit signed) | last number read |
| `MAX_FLAG` | `= 10` | number of flag slots |
| `World.Info.Flags` | `array[1..10] of string[20]` | the flags (global to the world, saved with the game) |
| `BOARD_WIDTH`, `BOARD_HEIGHT` | `= 60`, `= 25` | playfield; tiles 1..60 × 1..25. Row/column 0 and 61/26 are board edges. |
| `MAX_STAT` | `= 150` | `AddStat` refuses to add when `StatCount` is already 150 |
| `TStat.P1` | byte | object: displayed character (`ElementObjectDraw` draws `Chr(P1)`) |
| `TStat.P2` | byte | object: **lock flag**. 0 = unlocked, any non-zero = locked (`#lock` writes 1). |
| `TStat.StepX/StepY` | integer | object: walk direction (`#walk`, `FLOW`) |
| `TStat.Cycle` | integer | tick interval (`#cycle`) |
| `TStat.Data`, `DataLen` | pointer, integer | the program bytes |
| `TStat.DataPos` | integer | instruction pointer. 0 = start; **-1 = halted** |

---

## 1. Program storage and the lexical layer

### 1.1 Storage and the line separator

* A program is `DataLen` bytes at `Data^`. **Lines are separated by a single CR byte, 0x0D (`#13`). There is no LF.**
  * The built-in editor (`EDITOR.PAS › EditorEditStatText`) writes every line followed by `#13`, **including the last line**. A program written by ZZT therefore always ends in `#13`. An empty program has `DataLen = 0`.
  * The editor splits programs back into lines only on `#13` (`GAME.PAS › CopyStatDataToTextWindow`). That procedure loops `for i := 0 to DataLen`, so it reads **one byte past the end** of the program, and it appends a line only when it meets `#13`. **A final line that is not followed by `#13` is therefore dropped** when the program is opened in ZZT's built-in editor (unless the stray byte after the data happens to be `#13`). This is another reason the serializer must always end with `#13`.
  * `TextWindowEdit` adds one empty line when the program has none, and on exit removes the last line if it is empty (`TXTWIND.PAS:398-399`, `511-514`). An untouched empty program is saved with `DataLen = 0`.
  * An LF (0x0A) byte is an ordinary character to ZZT. In CRLF data the LF becomes the **first character of the next line**, so `#go n` turns into a text line `◙#go n`. Our tool must write bare CR.
* **Reading past the end:** `OopReadChar` (`OOP.PAS:49`) returns `#0` and does **not** advance when `position < 0` or `position >= DataLen`.
* **A literal NUL byte inside a program** is read as `#0`. `OopExecute` treats it as end-of-program (`OOP.PAS:817`) and halts the object (`DataPos := -1`, `OOP.PAS:828`). `OopReadLineToEnd` and `OopSkipLine` also stop at it.
* `DataPos = -1` means halted: `ElementObjectTick` only calls `OopExecute` when `DataPos >= 0` (`ELEMENTS.PAS:932`).
* Programs can be shared between objects (`#bind`). See §4 `#BIND` and `01-file-format.md` §4.8.
* Text is code page 437. Bytes 0x80–0xFF are valid in text lines but are never word characters.

### 1.2 Character classes (three different sets — do not merge them)

| Set | Members | Where it is used |
|---|---|---|
| **Word characters** | `A`–`Z`, `a`–`z` (upcased), `0`–`9`, `:`, `_` — but a word **cannot start with a digit** | `OopReadWord`: commands, labels in `#send`, flags, names, directions, kinds, counters |
| **Label-continuation characters** | `A`–`Z`, `a`–`z`, `_` only (**not** digits, **not** `:`) | `OopFindString` word-boundary test when looking up labels (§10.3) |
| **Name-normalisation characters** | `A`–`Z`, `0`–`9` kept; `a`–`z` upcased; **everything else dropped** (spaces, parentheses, `_`) | `OopStringToWord`, applied to element names and colour names before comparing with a word (§8) |

`UpCase` is Turbo Pascal's, which maps only `a`–`z`. Only the space character (0x20) is skipped before a word or number. **Tab (0x09) is not a separator.**

### 1.3 `OopReadWord` — exact algorithm (`OOP.PAS:61`)

```
OopWord := ''
repeat read char until char <> ' '            { skip spaces only }
c := UpCase(c)
if c is not a digit '0'..'9' then
    while c in ['A'..'Z', ':', '0'..'9', '_'] do
        OopWord := OopWord + c                { silently truncated at 20 chars }
        read char; c := UpCase(c)
if position > 0 then position := position - 1 { un-read the terminator }
```

Consequences, which a highlighter, autocompleter and linter must all reproduce:

1. A word is uppercased. **All OOP identifiers are case-insensitive** except where a raw, non-uppercased string is compared (hyperlinks, §13.4).
2. A word ends at the first character that is not a word character: space, punctuation, `#13`, any byte ≥ 0x80, tab, and so on.
3. **The word is empty** when the first non-space character is a digit or any non-word character. That character is not consumed.
4. **Truncation:** characters after the 20th are consumed but dropped. `#send abcdefghijklmnopqrstuvwxyz` sends `ABCDEFGHIJKLMNOPQRST`. The limit applies to the **whole token, including `target:`** (§10.8).
5. The terminator is un-read, so the next read sees it again. A quirk: when the word runs to the very end of the data (no trailing CR), `OopReadChar` does not advance on `#0`, yet the position is still decremented. The position then points at the **last character of the word**. This is why a program must end in `#13` (§15, Q30).

### 1.4 `OopReadValue` — exact algorithm (`OOP.PAS:81`)

```
s : string[20] := ''
repeat read char until char <> ' '
while char in '0'..'9' do s := s + char; read char   { extra digits beyond 20 are dropped }
un-read one character (if position > 0)
if s = '' then OopValue := -1 else Val(s, OopValue, code)
```

* There is no sign. `-5` reads as "no number" (`OopValue = -1`).
* Anything that is not a digit ends the number. `10x` reads 10, and `x` remains on the line.
* `OopValue` is a 16-bit signed integer. Values above 32767 are **UNVERIFIED**: Turbo Pascal's `Val` into an `integer`, compiled without range checks, probably keeps the low 16 bits. wiki:Take says the parser "works in 32 bits" and calls the consequences unknown. Treat any number above 32767 as a lint WARNING.

### 1.5 `OopReadLineToEnd` (`OOP.PAS:474`) and `OopSkipLine` (`OOP.PAS:107`)

* `OopReadLineToEnd` returns the characters up to, and excluding, `#13` or `#0`, and consumes the `#13`. The result is a Pascal `string` (max **255** characters). **Any longer remainder is silently dropped.** It is used for text lines, `#play` and the window title.
* `OopSkipLine` reads up to and including the next `#13` (or stops at `#0`).

---

## 2. Line dispatch: what the first character of a line means

At the start of every instruction (label `ReadInstruction`, `OOP.PAS:554`) `OopExecute` sets `lastPosition := position`, reads **one** character and dispatches on it:

| First char | Line kind | Action | Source |
|---|---|---|---|
| `:` | label | skip the whole line, then read the next line's first char (loops while it is `:`) | `OOP.PAS:559-565` |
| `'` | comment / zapped label | skip line | `OOP.PAS:567-568` |
| `@` | name line | skip line (on **any** line, not only line 1) | `OOP.PAS:569-570` |
| `/` | move (retry while blocked) | §2.4 | `OOP.PAS:571-596` |
| `?` | move (try once) | §2.4 | same |
| `#` | command | §2.5 and §4 | `OOP.PAS:597-813` |
| `#13` | blank line | append an empty line to the text window **only if it already holds at least one line** | `OOP.PAS:814-816` |
| `#0` | end of data | end of program | `OOP.PAS:817-818` |
| anything else | text | `OopChar + OopReadLineToEnd` is appended to the text window | `OOP.PAS:819-822` |

Only the **first byte** of a line matters. A line starting with a space is always text: `" #go n"` displays the text ` #go n`. Lines starting with `!` or `$` are ordinary text lines to `OopExecute`. The text window interprets them when it draws (§13).

### 2.1 `@name` lines

* `@` is meaningful **only when it is byte 0 of the program**:
  * Name lookup for `name:label`, `#bind name` and similar reads byte 0, and if it is `@`, reads one word (`OopIterateStat`, `OOP.PAS:243-252`).
  * The text-window title reads byte 0, and if it is `@`, takes the rest of that line verbatim (`OOP.PAS:832-836`).
* On any other line, `@…` is skipped like a comment (`OOP.PAS:569`).
* See §12 for the full name rules.

### 2.2 `:label` lines

A line whose first character is `:` is a label. When execution flows into it, the line is skipped silently, so text before and after a label merges into one window. Labels are found only by searching for the byte sequence `#13 ':' <name>` (§10.3). A label on the **first line** of a program is therefore **unreachable** (no `#13` precedes it). `RESTART` (position 0) is the only exception. wiki:Label and wiki:Restore agree.

### 2.3 `'` comment lines

A line whose first character is `'` is skipped. `#zap` turns `:label` into `'label`, and `#restore` turns `'label` back into `:label` (§10.7). ZZT cannot tell a hand-written comment `'touch me` from a zapped label. `#restore touch` will turn that comment into the live label `:touch me`.

### 2.4 `/dir` and `?dir` movement (`OOP.PAS:571-596`)

```
'/' sets repeatInsNextTick := true      ('?' does not)
read word; parse direction (§6)
if direction invalid:  OopError('Bad direction')
else:
   if (dx,dy) <> (0,0):
       if target tile not walkable: ElementPushablePush(target, dx, dy)
       if target tile walkable:     MoveStat(self, target); repeatInsNextTick := false
   else:
       repeatInsNextTick := false        { /i or ?i = wait one turn }
   read one char; if it is not #13 then un-read it      { allows chaining }
   stopRunning := true                   { the turn ends }
```

* `/dir`: when blocked, the **same instruction is retried every tick** (`position := lastPosition` after the loop, `OOP.PAS:825-826`). It pushes pushable things first.
* `?dir`: tries once. Blocked or not, the turn ends and execution moves on.
* `/i`, `?i`, and `/flow` while not walking all wait exactly one turn.
* **Chaining:** after the direction word, the next character is re-read on the next tick. `/n/n/e` moves three times over three turns, and `/n#shoot s` moves, then shoots next turn. A **space** (or any other text) after the direction is **not** a comment: `/n hello` moves, and on the next turn displays the text ` hello`. A trailing `'comment` is safe, because `'` starts a comment line.
* Valid things that may immediately follow the direction word on the same line: nothing (end of line), `/`, `?`, `#`, `'`, `@`. Anything else becomes text on the next turn. A word character is impossible, because it would have extended the direction word.
* A direction word followed directly by `:` or `_` or digits is part of the word (`/n:`, `/n2`) and gives "Bad direction".

### 2.5 `#` command lines

After `#`, label `ReadCommand` (`OOP.PAS:598-613`):

```
ReadCommand:
  read word
  if word = 'THEN' then read word          { THEN is a noise word, everywhere }
  if word = '' then goto ReadInstruction   { re-dispatch on the un-read char }
  insCount := insCount + 1
  …execute command (§4)…
  if lineFinished then skip rest of line
```

* **Empty word.** If the character after `#` (after spaces) is not a word-start character, the word is empty and control jumps back to `ReadInstruction`. That jump re-reads the character, so `#` followed by text, a digit, `!`, `/`, `?` or `#` re-dispatches on it. For example `#!x;Hi` becomes a hyperlink text line, `#123` becomes the text `123`, and `#` alone on a line behaves like a blank line. This is also why `#if cond #cmd`, `#if cond /n` and `#take gems 1 #foo` all work (§7.2).
* After a command finishes, the rest of the line is skipped **unless** the command set `lineFinished := false`: a `#send` or `#label` to self that succeeded, `#restart`, or `#play` (which already consumed the line). `#if` (true), `#try` (blocked) and `#take`/`#give` (failed) instead `goto ReadCommand`, so the remainder of the line runs as a command. Trailing words after all other commands are ignored (§4).
* **Nothing after `#if`/`#try`/`#take`/`#give`.** When the remainder of the line is empty, the empty word re-dispatches the line's `#13`, which is the blank-line case of §2: **if text is pending in this turn, an empty line is appended to it** (`OOP.PAS:602-603`, `814-816`). So a true `#if x`, a blocked `#try n` or a failed `#take gems 5` with nothing after it, placed between text lines, inserts a blank line into the window. Derived from the source.

### 2.6 Text, `!` hyperlinks, `$` centred lines, blank lines

* Text lines are collected into a text window during the turn and shown when the turn ends (§3.4, §13).
* `!label;text` and `$text` are rendered specially by the text window (§13). In a **single-line** message they are shown raw (§13.6).
* Text lines are truncated to **50 characters** when stored in the window (`TTextWindowLine = string[50]`, `TXTWIND.PAS:35`). Lines longer than 42 characters already overwrite the window frame (§13.3).

---

## 3. Execution model

### 3.1 When an object runs (`GAME.PAS › GamePlayLoop`, `ELEMENTS.PAS › ElementObjectTick`)

* Each game tick, the engine walks the stat list in index order, 0..`StatCount`. Stat *i* is ticked when `Cycle <> 0` **and** `CurrentTick mod Cycle = i mod Cycle` (`GAME.PAS:1569-1575`). `CurrentTick` counts 1..420 and wraps (`GAME.PAS:1580-1584`).
  * An object with `Cycle = 0` never runs its program. It still receives labels (its `DataPos` changes), but never executes them. `#cycle 0` is ignored, so OOP cannot set `Cycle` to 0. Only an editor or a file can.
  * Objects placed with the built-in editor get `Cycle = 3` (`ElementDefs[36].Cycle`, `ELEMENTS.PAS:1930`).
* `ElementObjectTick(statId)` (`ELEMENTS.PAS:932-947`):
  1. If `DataPos >= 0`, run `OopExecute(statId, DataPos, 'Interaction')`. `DataPos` is passed **by reference**, so `position` inside `OopExecute` *is* the stat's `DataPos` field.
  2. Then, **even if the program is halted**: if `(StepX, StepY) <> (0,0)` (walking), and the tile in that direction is walkable, `MoveStat` there. Otherwise send `THUD` to self (`OopSend(-statId, 'THUD', false)`, which respects the lock). Walking **does not push**. Walking happens in addition to any `/`, `?`, `#go` or `#try` move the program made this turn, so a walking object can move twice in one tick.
* Walkable tiles in ZZT 3.2 are only **Empty (0)** and **Fake (27)** (`ELEMENTS.PAS:1552`, `1917`).
* Messages sent to **other** objects only change their `DataPos`. They run when they next tick (possibly later in the same game tick, if their index is higher and their cycle phase matches). Jumps to **self** take effect immediately.

### 3.2 The instruction loop and what ends a turn (`OOP.PAS:545-823`)

At the start of `OopExecute` (label `StartParsing`): a fresh text window, `stopRunning = repeatInsNextTick = replaceStat = endOfProgram = false`, `insCount = 0`. The loop runs instructions until:

`endOfProgram or stopRunning or repeatInsNextTick or replaceStat or (insCount > 32)`

The test is made **once per instruction** (per line), at the end of the loop body.

| Instruction | Ends the turn? | Notes |
|---|---|---|
| `/dir` moved, or `(0,0)` | yes (`stopRunning`) | |
| `/dir` blocked | yes; **retry the same instruction next tick** (`repeatInsNextTick`, then `position := lastPosition`) | |
| `?dir` (any outcome) | yes | |
| `#go` moved | yes | |
| `#go` blocked | yes; retry next tick | `lastPosition` is the start of the current *instruction*. See §7.2 for `#if c go n` vs `#if c #go n`. |
| `#try` moved | yes | rest of line skipped |
| `#try` blocked | **no** | rest of the line is executed as a command |
| `#shoot`, `#throwstar` | yes, even if nothing was fired | |
| `#idle` | yes | |
| `#become`, `#die` | yes (`replaceStat`) | the replacement happens after the text is displayed |
| `#end` | yes | `DataPos := -1` |
| end of data (`#0`) | yes | `DataPos := -1` |
| a runtime error (`OopError`) | normally yes (`DataPos := -1`, so the next read is `#0`) | `#go` and `/` with a bad direction **retry every tick** (§15, Q14) |
| `insCount > 32` | yes; resumes from the current position next tick | |
| everything else (`#walk #set #clear #if #give #take #endgame #restart #zap #restore #lock #unlock #send #put #change #play #cycle #char #bind`, label jumps, labels, comments, text) | no | |

### 3.3 Instruction limit

`insCount` is incremented once for every **non-empty command word** read at `ReadCommand` (`OOP.PAS:604`). That includes the command after an `#if` (each link of an `#if … if …` chain counts) and the else-commands of `#try` and `#take`. `THEN` is skipped without counting. `/`, `?`, labels, comments and text lines do not count.

The loop stops after the instruction during which `insCount` first exceeds 32, which is normally the **33rd command**. The object continues from that point on its next tick. This makes infinite loops such as `:a` / `#a` harmless (33 jumps per turn). A hyperlink jump restarts at `StartParsing` with `insCount = 0`.

### 3.4 After the loop (`OOP.PAS:825-860`), in this order

1. If `repeatInsNextTick`: `position := lastPosition`.
2. If `OopChar = #0`: `position := -1` (halt). This is checked **after** step 1, so a blocked `/dir` (or a blocked `#go` whose direction word ran to the end of the data) whose last read hit `#0` halts instead of retrying. That can only happen when the program does not end in `#13`.
3. **Text output:** if the window has ≥ 2 lines, it is shown as a modal scrolling window (§13). If it has exactly 1 line, that line is shown in the bottom message bar (§13.6). If it has 0 lines, nothing is shown.
4. If a hyperlink was chosen: `OopSend(statId, hyperlink, false)`. If the **executor itself** received it, `goto StartParsing`. That starts a fresh loop and **resets `replaceStat`, so a pending `#die` or `#become` from this turn is cancelled**.
5. If `replaceStat`: `DamageStat(statId)` (removes the object, restoring the tile under it), then `OopPlaceTile` at its old position (§8.4).

### 3.5 Runtime errors (`OopError`, `OOP.PAS:40-47`)

`DisplayMessage(200, 'ERR: ' + message)`, `SoundQueue(5, #80#10)`, and `DataPos := -1`. Because `position` aliases `DataPos`, every following read returns `#0`. The exact messages:

| Message | Raised by |
|---|---|
| `ERR: Bad direction` | `OopReadDirection` (`#go #try #walk #shoot #throwstar #put`, `#if blocked`) and `/`, `?` |
| `ERR: Bad object kind` | `#if any` with an unparsable kind |
| `ERR: Bad #BECOME` | `#become` with an unparsable kind |
| `ERR: Bad #PUT` | `#put` with direction `(0,0)` or an unparsable kind |
| `ERR: Bad #CHANGE` | `#change` with either kind unparsable |
| `ERR: Bad command <WORD>` | unknown `#word` with no `:` that is not a label in the executor (§5) |

`<WORD>` is the uppercased, ≤20-character word.

---

## 4. Commands

ZZT 3.2 has exactly **27 command words** plus the noise word `THEN` (`OOP.PAS:606-799`). They are compared with the **whole** word using `=`, so `#gone`, `#go2` and `#go:x` are not `#go`. Anything else goes to the unknown-word path (§5).

### 4.1 Summary table

Argument grammar notation: `<dir>` §6, `<cond>` §7, `<kind>` §8, `<word>` §1.3, `<n>` §1.4, `<cmd>` = the rest of the line parsed as a command (`#` optional, §2.5).

| Command | Grammar | Ends turn | Runtime errors | Source |
|---|---|---|---|---|
| `#BECOME` | `#become <kind>` | yes | Bad #BECOME | `OOP.PAS:733-740` |
| `#BIND` | `#bind <word>` | no | none (silent) | `OOP.PAS:791-799` |
| `#CHANGE` | `#change <kind> <kind>` | no | Bad #CHANGE | `OOP.PAS:757-771` |
| `#CHAR` | `#char <n>` | no | none | `OOP.PAS:781-786` |
| `#CLEAR` | `#clear <word>` | no | none | `OOP.PAS:638-640` |
| `#CYCLE` | `#cycle <n>` | no | none | `OOP.PAS:777-780` |
| `#DIE` | `#die` | yes | none | `OOP.PAS:787-790` |
| `#END` | `#end` | yes (halts) | none | `OOP.PAS:692-694` |
| `#ENDGAME` | `#endgame` | no | none | `OOP.PAS:695-696` |
| `#GIVE` | `#give <word> <n> [<cmd>]` | no | none | `OOP.PAS:655-691` |
| `#GO` | `#go <dir>` | yes | Bad direction | `OOP.PAS:606-618` |
| `#IDLE` | `#idle` | yes | none | `OOP.PAS:697-698` |
| `#IF` | `#if <cond> [then] <cmd>` | no (the `<cmd>` may) | from `<cond>` | `OOP.PAS:641-644` |
| `#LOCK` | `#lock` | no | none | `OOP.PAS:725-726` |
| `#PLAY` | `#play <music to end of line>` | no | none | `OOP.PAS:772-776` |
| `#PUT` | `#put <dir> <kind>` | no | Bad direction, Bad #PUT | `OOP.PAS:741-756` |
| `#RESTART` | `#restart` | no (jumps to start) | none | `OOP.PAS:699-701` |
| `#RESTORE` | `#restore <word>` | no | none | `OOP.PAS:712-724` |
| `#SEND` | `#send <word>` | no | none (silent) | `OOP.PAS:729-732` |
| `#SET` | `#set <word>` | no | none | `OOP.PAS:635-637` |
| `#SHOOT` | `#shoot <dir>` | yes | Bad direction | `OOP.PAS:645-649` |
| `#TAKE` | `#take <word> <n> [<cmd>]` | no | none | `OOP.PAS:655-691` |
| `#THROWSTAR` | `#throwstar <dir>` | yes | Bad direction | `OOP.PAS:650-654` |
| `#TRY` | `#try <dir> [<cmd>]` | yes if moved | Bad direction | `OOP.PAS:619-630` |
| `#UNLOCK` | `#unlock` | no | none | `OOP.PAS:727-728` |
| `#WALK` | `#walk <dir>` | no | Bad direction | `OOP.PAS:631-634` |
| `#ZAP` | `#zap <word>` | no | none | `OOP.PAS:702-711` |
| `THEN` | noise word, skipped wherever a command word is read | — | — | `OOP.PAS:600-601` |

There is no `#ELSE`, `#WAIT`, `#COLOR`, `#SCROLL`, `#TORCH` or similar in ZZT 3.2. Such words fall into §5.

### 4.2 Command details

**`#BECOME <kind>`**
* Parses one kind (§8.1). On failure it raises `Bad #BECOME`.
* Sets `replaceStat`. The turn ends after this line. Text gathered so far is displayed (step 3 of §3.4). Then `DamageStat(statId)` removes the object: no sound for objects, the tile is restored from `Under`, and the code is freed unless shared. Then `OopPlaceTile(X, Y, kind)` (§8.4).
* The colour fallback (no colour given, choosable-colour element) is the colour of the tile **now under** the old object, not the object's own colour. If that is 0, white `$0F` is used.
* A kind with a stat gets a **fresh default stat** (`StatTemplateDefault`: P1 = P2 = P3 = 0, step 0, no code, cycle = the element default). `#become object` and `#become red object` therefore create a code-less object with character 0. wiki:Become agrees: "destroys and recreates the object's stat".
* If a hyperlink back into this object is chosen in the same pass, the `#become` is cancelled (§3.4 step 4).

**`#BIND <name>`** (`OOP.PAS:791-799`)
* Reads one word and looks it up with `OopIterateStat(statId, 0, word)` (§10.2). It finds the **first** stat (index ≥ 1) whose program has `@` as byte 0 and whose `@` word equals `<name>`. Also `ALL` returns stat 1 (whatever it is, even without code), `OTHERS` returns stat 1 (or 2 if the executor is stat 1), and `SELF` returns the executor.
* If found: `FreeMem(Data, DataLen)` on the executor's **own** code **without checking whether another object shares it**. Then `Data := target.Data`, `DataLen := target.DataLen`, `position := 0`. Because `lineFinished` is still true, `OopSkipLine` then skips the **first line of the bound program** (its `@name` line). Execution continues in the same turn at line 2 of the shared program.
* If not found: nothing happens, silently.
* Hazards: if the executor's old code was shared (it was itself bound, or others are bound to it), the other objects now point at freed memory (wiki:Bind). `#bind self`, and `#bind <own name>` when the executor is the lowest-index object with that name, free and then reuse the same block (use-after-free). After binding, `#zap` and `#restore` by any sharer affect all sharers.
* Saving: `BoardClose` writes a shared program once and later sharers as `DataLen = -(index of the earlier sharer)` (`GAME.PAS:192-207`; `01-file-format.md` §4.8).

**`#CHANGE <kind1> <kind2>`** (`OOP.PAS:757-771`)
* Parses two kinds. Each failure raises `Bad #CHANGE`, **but execution of the command continues** (wiki:Change calls it a bug). What it continues with (derived from the source):
  * **Second kind bad** (`#change gem foo`): `argTile2.Element` is an uninitialised local byte, so every matching tile is replaced by an unpredictable element. Undefined behaviour.
  * **First kind bad** (`#change foo gem`): `OopError` has already set `position := -1`, so the second `OopParseTile` reads an **empty** word, which parses successfully as element 1 (board edge, §8.2). The scan then looks for the uninitialised `argTile.Element` and turns every match into a board edge. Also undefined behaviour.
* If `kind2` has no colour and its element has a fixed colour, `kind2.Color` becomes that colour. This has no visible effect, because `OopPlaceTile` uses the fixed colour anyway.
* Scans tiles row-major (x = 1..60, then y = 1..25). Every tile matching `kind1` (§8.5) gets `OopPlaceTile(x, y, kind2)`.
* Player tiles (including player clones) are never changed (`OopPlaceTile` skips `E_PLAYER`).
* Same element: only the colour changes; stats are kept.
* Different element: the old tile is destroyed with `BoardDamageTile`. Stat-bearing tiles have their stat removed. `DamageStat` queues a sound for every removed stat except objects (`GAME.PAS:1200-1206`). Then the new tile is placed. When 150 stats exist, statful targets cannot be created and the tile stays Empty (wiki:Change). Removing a stat can include **the executor itself** (§15, Q8).

**`#CHAR <n>`**: if 1 ≤ n ≤ 255, `P1 := n` and redraw. Otherwise (0, >255, missing, negative) it is silently ignored (wiki:Char agrees).

**`#CLEAR <flag>`**: `WorldClearFlag(word)`. Silent if the flag is not set (§11).

**`#CYCLE <n>`**: if n > 0, `Cycle := n`. Otherwise (0, missing, negative) it is ignored. It takes effect from the next scheduling check. Cycles above 420 still work, but the object then runs at most once per 420 ticks (see §3.1 formula).

**`#DIE`**: `replaceStat` with `(Empty, $0F)`. Empty is fixed-colour `$70`, so the result is identical to `#become empty`. The object is removed and the cell becomes Empty with colour `$70`. If the object stood on a non-Empty `Under` tile (for example Fake), that tile is destroyed too (`OopPlaceTile` → `BoardDamageTile`).

**`#END`**: `position := -1`, `OopChar := #0`. The object halts until a label is sent to it. Text already gathered this turn is still shown. **The rest of the same line is ignored.**

**`#ENDGAME`**: `World.Info.Health := 0`. Execution continues. The next player tick sees `Health <= 0` and calls `DisplayMessage(32000, ' Game over  -  Press ESCAPE')` (exact string: leading space, two spaces on each side of the hyphen), sets `TickTimeDuration := 0` and `SoundBlockQueueing := true` (`ELEMENTS.PAS › ElementPlayerTick`, `ELEMENTS.PAS:1340-1350`).

**`#GIVE <counter> <n> [<cmd>]` / `#TAKE <counter> <n> [<cmd>]`**: see §9.

**`#GO <dir>`** (`OOP.PAS:606-618`)
* If the target tile is not walkable, `ElementPushablePush` is tried first (pushes boulders, gems, creatures, **the player**, and so on).
* If the target is then walkable: `MoveStat`. Otherwise `repeatInsNextTick`, and the **whole instruction** is retried next tick, so the object waits until it can move. Either way the turn ends.
* Direction `(0,0)` (`i`, `idle`, `flow` while not walking, `opp i`, …): the object tests its **own** tile, which is an Object, so not walkable and not pushable. It retries forever and is stuck on that line until a label is sent to it. wiki:Go agrees.

**`#IDLE`**: ends the turn. The rest of the line is ignored.

**`#IF <cond> [THEN] <cmd>`**: see §7.

**`#LOCK` / `#UNLOCK`**: `P2 := 1` / `P2 := 0` (§10.6). Nothing else on the line is read.

**`#PLAY <notes>`**: the rest of the line (to `#13`, max 255 chars) goes through `SoundParse` and then `SoundQueue(-1, …)` (§14). The command consumes the whole line, so `#` inside it is a sharp, not a command. It does not end the turn.

**`#PUT <dir> <kind>`** (`OOP.PAS:741-756`)
* Direction `(0,0)` raises `Bad #PUT`. An unparsable kind also raises `Bad #PUT`. A bad direction raises `Bad direction` and then `Bad #PUT` (the second message replaces the first).
* Bounds: the target must satisfy `1 ≤ X+dx ≤ 60` **and** `1 ≤ Y+dy ≤ 24` (the test is `< BOARD_HEIGHT`). **The bottom row y = 25 can never be written by `#put`** (wiki:Put: bounds-check flaw). Out-of-bounds puts are silently ignored.
* If the target is not walkable, a push is attempted first. Then `OopPlaceTile` is called **regardless of whether the push succeeded**, destroying whatever is there (§8.4). If the target is still the player, nothing is placed. The player is pushable, so `#put` usually shoves the player away first.
* It does not end the turn.

**`#RESTART`**: `position := 0`. Execution continues immediately from the top, in the same turn, and the jump counts as a command. No `#13` is read, so no blank line is added to pending text.

**`#RESTORE <label>`** and **`#ZAP <label>`**: see §10.7.

**`#SEND <word>`**: `OopSend(statId, word, false)` (§10.1). If the **executor** received the label, execution continues at it immediately, in the same turn. Otherwise the rest of the line is skipped. A missing label or target is **silent** (no error).

**`#SET <flag>`**: `WorldSetFlag(word)` (§11).

**`#SHOOT <dir>`** (`GAME.PAS › BoardShoot`, `GAME.PAS:1246-1272`)
* If the adjacent tile is walkable or Water: a Bullet stat is created there. `P1 = 1` (enemy source), step = dir, `P2 = 100`, cycle 1. `BoardShoot` returns true and `#shoot` queues `SoundQueue(2, #48#1#38#1)`.
* Otherwise, if the adjacent tile is Breakable, or it is the **player** and the player is not energized: that tile is damaged directly (`BoardDamageTile`; the player loses 10 health) and `BoardShoot` itself queues `SoundQueue(2, #16#1)`. `BoardShoot` also returns true here, so `#shoot` then queues `SoundQueue(2, #48#1#38#1)` as well. Because the second call has the same priority (2 ≥ 2), it **replaces** the first, so the sound heard is the normal shooting sound, not `#16#1` (`SOUNDS.PAS › SoundQueue`).
* Otherwise nothing happens (no sound).
* With 150 stats, `AddStat` silently fails, but `BoardShoot` still writes `P1 := 1`, `StepX/StepY := dir` and `P2 := 100` into `Board.Stats[Board.StatCount]`, the **last existing stat**, and returns true. If that stat is an object, this locks it and makes it walk. Derived (`GAME.PAS:1248-1258`).
* The turn **always** ends. Objects ignore the board's "max shots" limit. Enemy-source bullets damage only the player and breakables, and send `SHOT` to objects and scrolls they hit (§10.4).

**`#TAKE`**: see §9.

**`#THROWSTAR <dir>`**: like `#shoot` but creates a Star, and `#throwstar` itself queues no sound. (In the point-blank case `BoardShoot` still queues `SoundQueue(2, #16#1)` when it damages the player or a Breakable.) The 150-stat side effect of `#shoot` applies here too. A star lives `P2 = 100` ticks and re-aims at the player (`SEEK`) every second tick (`ELEMENTS.PAS › ElementStarTick`). The turn always ends.

**`#TRY <dir> [<cmd>]`** (`OOP.PAS:619-630`)
* Push, then if walkable, `MoveStat` and the turn ends (the rest of the line is skipped).
* If blocked: `goto ReadCommand`. The rest of the line is executed as a command, and **the turn continues** (the next line runs in the same turn). With nothing after the direction, the line is simply passed.
* A bare direction after `#try` is a **command word**, not a direction: `#try n s` means "else run `#s`", which is a label jump or `Bad command S`. Use `#try n /s` or `#try n go s`.
* `#try i` always fails and runs the else-command.

**`#WALK <dir>`**: `StepX, StepY := dir`. `(0,0)` stops walking. Random and seeking directions are evaluated **once**, when the command runs. Walking itself is applied by `ElementObjectTick` after every execution (§3.1).

---

## 5. Unknown `#word`: the implicit send (`OOP.PAS:800-808`)

Any non-empty command word that is not one of the 27 commands (and not `THEN`) is treated as a **send**:

```
if OopSend(statId, word, false) then      { the executor itself received it }
    lineFinished := false                 { continue at the label, same turn }
else if Pos(':', word) <= 0 then
    OopError('Bad command ' + word)       { halts the object }
{ else: targeted send, silently ignored if nothing matched }
```

| Form | Behaviour |
|---|---|
| `#label` (no colon), label exists in the executor | jump (same as `#send label`) |
| `#label`, label not in the executor | `ERR: Bad command LABEL`, object halts |
| `#target:label` (any target) | send. Never an error, even when nothing matches. If the executor is among the recipients (for example `#all:x`, `#self:x`, or the executor's own name), it jumps. |
| `#send label`, label missing | silent no-op |

* A label named like a command (`:die`, `:end`, `:go`, `:then`…) can never be reached by the bare form, because the command wins. Use `#send die` or a target prefix. wiki:Send agrees.
* The word is truncated to 20 characters **before** the lookup. A truncated bare label that does not exist raises `Bad command <first 20 chars>` (wiki:Send agrees).

---

## 6. Directions (`OOP.PAS › OopParseDirection`, `OOP.PAS:114-173`)

A direction is one word, optionally preceded by modifier words. Each modifier reads the next word recursively.

| Word | (dx, dy) | Notes |
|---|---|---|
| `N`, `NORTH` | (0, −1) | |
| `S`, `SOUTH` | (0, +1) | |
| `E`, `EAST` | (+1, 0) | |
| `W`, `WEST` | (−1, 0) | |
| `I`, `IDLE` | (0, 0) | |
| `SEEK` | toward the player | `GAME.PAS › CalcDirectionSeek`: with probability ½, **or always if the object is in the player's row**, dx = sign(playerX − X). If dx is then 0, dy = sign(playerY − Y). If energized, both are negated (flee). Never (0,0) unless the object is on the player's square. |
| `FLOW` | (StepX, StepY) | the current walk direction. (0,0) when not walking. |
| `RND` | random | `GAME.PAS › CalcDirectionRnd`: dx = Random(3) − 1. If dx = 0, then dy = ±1. **P(E) = P(W) = 1/3, P(N) = P(S) = 1/6.** |
| `RNDNS` | N or S, ½ each | |
| `RNDNE` | N or E, ½ each | |
| `CW <dir>` | (−dy, dx) of `<dir>` | clockwise: N→E→S→W→N |
| `CCW <dir>` | (dy, −dx) of `<dir>` | counter-clockwise |
| `OPP <dir>` | (−dx, −dy) | |
| `RNDP <dir>` | ½ CW, ½ CCW of `<dir>` | random perpendicular |

* Modifiers nest to any depth: `opp cw seek`, `cw cw n` (= S), `rndp flow`. If the innermost word is not a direction, the whole direction is invalid (`Bad direction`).
* No other spellings or abbreviations exist (`NE`, `UP`, `NO`, `RANDOM` are invalid). `NORTH` etc. must be complete words.
* Random and seeking directions are re-evaluated every time the instruction runs, including every retry of a blocked `/dir` or `#go`.
* A direction word ends at the first non-word character. `/n:` and `/n2` are the words `N:` and `N2`, which are invalid.
* Where `(0,0)` matters: `/` and `?` treat it as a one-turn wait. `#go` freezes (§4.2). `#try` always fails. `#put` raises `Bad #PUT`. `#shoot` and `#throwstar` do nothing but end the turn. `#walk` stops walking. `#if blocked` tests the object's own tile, so it is always true.

---

## 7. `#IF` and conditions (`OOP.PAS:641-644`, `OOP.PAS › OopCheckCondition`, `OOP.PAS:442-472`)

### 7.1 Conditions

`#if` reads one word, then evaluates:

| Word | True when | Extra arguments | Source |
|---|---|---|---|
| `NOT` | the following condition is false | a condition (recursive, so `not not x` works) | `:449-451` |
| `ALLIGNED` (exactly this spelling, two Ls) | executor X = player X **or** executor Y = player Y. Any distance; walls are not considered. | — | `:452-453` |
| `CONTACT` | (X − pX)² + (Y − pY)² = 1, i.e. **orthogonally** adjacent to the player (not diagonal) | — | `:454-455` |
| `BLOCKED` | the tile in `<dir>` is **not walkable** (only Empty and Fake are walkable). No push is attempted. Board edges count as blocked. | `<dir>` (§6) | `:456-458` |
| `ENERGIZED` | `World.Info.EnergizerTicks > 0` | — | `:459-460` |
| `ANY` | some tile on the board matches `<kind>` (§8.5) | `<kind>` (§8) | `:461-467` |
| any other word | a flag with exactly that (uppercased, ≤20-char) name is set (§11) | — | `:468-469` |

* The keywords take precedence over flags. A flag named `NOT`, `ALLIGNED`, `CONTACT`, `BLOCKED`, `ENERGIZED` or `ANY` can be set but never tested (wiki:Flag agrees).
* `ALIGNED` (one L) is **not** a keyword. It is the flag `ALIGNED`, normally false. This is a classic typo.
* `#if` with **no** condition word, or one starting with a digit, tests the flag `''`. `WorldGetFlagPosition('')` finds any **empty** flag slot, so the test is **true whenever fewer than 10 flags are set**.
* `#if any <bad kind>` raises `Bad object kind` (and halts). `#if blocked <bad dir>` raises `Bad direction` (and halts).
* `#if any player` is always true (the player tile matches).

### 7.2 Parsing the command part

If the condition is true, execution does `goto ReadCommand`. If false, the rest of the line is skipped. At `ReadCommand`:

* A leading `THEN` is skipped (`OOP.PAS:600`). **`THEN` is optional** and is never required.
* The command may be written **with or without `#`**: `#if x go n`, `#if x then go n`, `#if x #go n` and `#if x then #go n` all work. With `#`, the empty-word path re-dispatches on the `#` (§2.5).
* The command may also be a movement (`#if x /n`, `#if x ?n`), a bare label (`#if x mylabel` = `#mylabel`), a targeted send (`#if x others:hi`), or another `#if` (`#if a if b give gems 1` = logical AND). wiki:If lists the chaining.
* If nothing follows the condition, no command runs. The empty word re-dispatches the `#13`, which appends an empty line to the text window **if text is already pending this turn** (§2.5).
* **Retry difference.** If a `#go` or `/` inside an `#if` is blocked, the retry restarts at `lastPosition`:
  * `#if c go n` and `#if c then go n`: `lastPosition` is the start of the `#if` line, so the **condition is re-tested** every tick. The wait ends when the path clears **or** the condition becomes false. wiki:Go agrees.
  * `#if c #go n`, `#if c then #go n` and `#if c /n`: the empty-word re-dispatch (`goto ReadInstruction`) sets `lastPosition` to the `#` or `/`, so the retry is just `#go n` or `/n`. The condition is **not** re-tested.
* `#if c then then x`: the second `THEN` is read as a command word, giving `Bad command THEN` unless a `:then` label exists.

---

## 8. Kinds (`OOP.PAS › OopParseTile`, `OOP.PAS:350-375`)

### 8.1 Grammar

```
<kind> ::= [<colour>] <element>
```

Each is one word (§1.3). The colour words are tested first. If the first word is a colour, the next word is read as the element.

**Colours** (`GAME.PAS:92-93`, `ColorNames[1..7]`). The parsed colour is `index + 8`:

| Word | Value | Meaning |
|---|---|---|
| `BLUE` | 9 | light blue |
| `GREEN` | 10 | light green |
| `CYAN` | 11 | light cyan |
| `RED` | 12 | light red |
| `PURPLE` | 13 | light magenta |
| `YELLOW` | 14 | yellow |
| `WHITE` | 15 | white |

There is no `BLACK`, no `GRAY`/`GREY`, and no dark (0–7) or background colour word.

**Element words.** Each word is compared with `OopStringToWord(ElementDefs[i].Name)` for i = 0..53, **in index order**, and the first match wins. Names come from `ELEMENTS.PAS › InitElementDefs` (`ELEMENTS.PAS:1518-1950`):

| ID | `Name` | OOP word | Element colour (`ElementDefs.Color`) | Default cycle (−1 = no stat) |
|---|---|---|---|---|
| 0 | Empty | `EMPTY` | `$70` fixed | −1 |
| 1 | *(empty)* | **`''` (empty word)** — board edge | `$FF` choice | −1 |
| 2 | *(empty)* | unreachable (`''` matches ID 1 first) — message timer | `$FF` | −1 |
| 3 | Monitor | `MONITOR` | `$07` fixed | 1 |
| 4 | Player | `PLAYER` | `$1F` fixed | 1 |
| 5 | Ammo | `AMMO` | `$03` fixed | −1 |
| 6 | Torch | `TORCH` | `$06` fixed | −1 |
| 7 | Gem | `GEM` | `$FF` choice | −1 |
| 8 | Key | `KEY` | `$FF` choice | −1 |
| 9 | Door | `DOOR` | `$FE` white-on-choice | −1 |
| 10 | Scroll | `SCROLL` | `$0F` fixed | 1 |
| 11 | Passage | `PASSAGE` | `$FE` white-on-choice | 0 |
| 12 | Duplicator | `DUPLICATOR` | `$0F` fixed | 2 |
| 13 | Bomb | `BOMB` | `$FF` choice | 6 |
| 14 | Energizer | `ENERGIZER` | `$05` fixed | −1 |
| 15 | Star | `STAR` | `$0F` fixed | 1 |
| 16 | Clockwise | `CLOCKWISE` | `$FF` choice | 3 |
| 17 | Counter | `COUNTER` | `$FF` choice | 2 |
| 18 | Bullet | `BULLET` | `$0F` fixed | 1 |
| 19 | Water | `WATER` | `$F9` (special, see §8.4) | −1 |
| 20 | Forest | `FOREST` | `$20` fixed | −1 |
| 21 | Solid | `SOLID` | `$FF` choice | −1 |
| 22 | Normal | `NORMAL` | `$FF` choice | −1 |
| 23 | Breakable | `BREAKABLE` | `$FF` choice | −1 |
| 24 | Boulder | `BOULDER` | `$FF` choice | −1 |
| 25 | Slider (NS) | `SLIDERNS` | `$FF` choice | −1 |
| 26 | Slider (EW) | `SLIDEREW` | `$FF` choice | −1 |
| 27 | Fake | `FAKE` | `$FF` choice | −1 |
| 28 | Invisible | `INVISIBLE` | `$FF` choice | −1 |
| 29 | Blink wall | `BLINKWALL` | `$FF` choice | 1 |
| 30 | Transporter | `TRANSPORTER` | `$FF` choice | 2 |
| 31 | Line | `LINE` | `$FF` choice | −1 |
| 32 | Ricochet | `RICOCHET` | `$0A` fixed | −1 |
| 33 | *(empty)* | unreachable — blink ray (horizontal) | `$FF` | −1 |
| 34 | Bear | `BEAR` | `$06` fixed | 3 |
| 35 | Ruffian | `RUFFIAN` | `$0D` fixed | 1 |
| 36 | Object | `OBJECT` | `$FF` choice | 3 |
| 37 | Slime | `SLIME` | `$FF` choice | 3 |
| 38 | Shark | `SHARK` | `$07` fixed | 3 |
| 39 | Spinning gun | `SPINNINGGUN` | `$FF` choice | 2 |
| 40 | Pusher | `PUSHER` | `$FF` choice | 4 |
| 41 | Lion | `LION` | `$0C` fixed | 2 |
| 42 | Tiger | `TIGER` | `$0B` fixed | 2 |
| 43 | *(empty)* | unreachable — blink ray (vertical) | `$FF` | −1 |
| 44 | Head | `HEAD` | `$FF` choice | 2 |
| 45 | Segment | `SEGMENT` | `$FF` choice | 2 |
| 46 | *(empty)* | unreachable — unused | `$FF` | −1 |
| 47–53 | *(empty)* | unreachable — text characters | `$FF` | −1 |

"Fixed" means `ElementDefs.Color < $F0` (`COLOR_SPECIAL_MIN`). "choice" is `$FF` = `COLOR_CHOICE_ON_BLACK`, and "white-on-choice" is `$FE` = `COLOR_WHITE_ON_CHOICE` (`GAMEVARS.PAS:278-281`). No ZZT 3.2 element uses `$FD` (`COLOR_CHOICE_ON_CHOICE`).

Notes for implementers:
* Words must be typed **without spaces or punctuation**: `blinkwall`, `spinninggun`, `sliderns`, `sliderew`. `blink_wall` fails, because `_` is kept in the word but dropped from the name.
* Elements with an empty `Name` (IDs 1, 2, 33, 43, 46, 47–53) can only be produced through the empty word, and the empty word always resolves to **ID 1 (board edge)**. Text characters and blink rays cannot be placed, changed or tested by OOP.
* Alternative names (`wall`, `water2`, `centipede`, `conveyor`, `text`, `door2`…) do not exist.

### 8.2 The empty kind

If the element word is empty (end of line, or a digit or punctuation where the element should be), `OopParseTile` **succeeds** with element 1, the board edge (wiki:Put, wiki:Change: "empty string is treated as board edge"). So `#put n` and `#put n red` place a board-edge tile: an invisible, impassable tile that acts like the board's border. `#change red gem` with no second kind turns red gems into board edges. This is not an error at runtime.

### 8.3 Parse failure

`OopParseTile` returns false only when the element word is non-empty and matches no name, or when a colour word is followed by a non-element word (`red blue gem`). The parser never backtracks.

### 8.4 Placement colour: `OopPlaceTile(x, y, kind)` (`OOP.PAS:407-440`)

```
if tile(x,y) is the player: do nothing at all
color := kind.Color                        { 0 = no colour word }
if element colour is fixed (< $F0): color := element colour
else
   if color = 0: color := tile(x,y).Color  { colour of the tile being replaced }
   if color = 0: color := $0F
   if element colour = $FE (door, passage): color := ((color - 8) * $10) + $0F   { truncated to a byte }
if tile(x,y).Element = kind.Element: tile.Color := color          { recolour only; stat kept }
else
   BoardDamageTile(x, y)                   { removes any stat there, tile becomes Empty }
   if element default cycle >= 0: AddStat(x, y, element, color, cycle, StatTemplateDefault)
   else: tile := (element, color)
redraw
```

* A colour word on a fixed-colour element is **ignored** (`#put n red lion` places a normal `$0C` lion).
* Without a colour, a choosable-colour element **inherits the replaced tile's colour**. For example `#change red gem solid` gives red solids, and `#put n solid` onto an Empty tile of colour 0 gives white.
* Doors and passages: the colour becomes the **background** with a white foreground. `red door` gives `$4F`, `blue door` gives `$1F`, `white door` gives `$7F`.
* Water (`$F9`) is not "fixed" and not `$FE`, so OOP-placed water takes the given or inherited colour.
* Statful elements get **all-zero parameters**:
  * Passage: P3 = 0, which leads to board 0, the title screen.
  * Object: character 0, no code, cycle 3.
  * Scroll: empty text.
  * Bullet and Star: P1 = 0 (player source) and step 0.
  * Duplicator, Pusher, Transporter, Blink wall: step 0.
  * Bomb: unlit.
  * Lion, Tiger and other creatures: intelligence and other parameters 0.
  * Player: creates a **second player stat** (a "clone").
  * Monitor: a Monitor stat whose tick **ends play when A, E, H, N, P, Q, R, S, W, `|` or Esc is pressed** (`ELEMENTS.PAS › ElementMonitorTick`, `ELEMENTS.PAS:1497-1501`).
* If 150 stats already exist, `AddStat` silently does nothing. The tile has already been emptied, so it stays Empty.

### 8.5 Matching: `FindTileOnBoard` and `GetColorForTileMatch` (`OOP.PAS:377-405`)

A board tile matches `<kind>` when its element equals the kind's element **and** (the kind has no colour **or** `GetColorForTileMatch(tile) = kind colour`), where:

| Element colour class | `GetColorForTileMatch(tile)` |
|---|---|
| fixed (`< $F0`) | `ElementDefs.Color and $07`, which is **always 0..7** |
| `$FE` (door, passage) | `((tile.Color shr 4) and $0F) + 8`, i.e. the background + 8 |
| other (`$FF` choice, water `$F9`) | `tile.Color and $0F`, i.e. the foreground (0..15) |

Consequences:
* **A colour on a fixed-colour element never matches.** Colour words are 9..15, while the match value is 0..7. `#if any red lion` is always false, and `#change white scroll gem` changes nothing.
* Only **bright foreground** colours (9–15) can be matched. A dark-blue (1) gem is never "blue gem". Use no colour to match all.
* For doors and passages the colour names the **background**: `red door` matches backgrounds of 4 (`$4x`). A door whose background is 0 (black) or 8–15 (blinking/high) can never be named.
* The scan covers x = 1..60, y = 1..25, row by row (left to right, top to bottom). Edge tiles at 0 / 61 / 26 are never examined.

---

## 9. Counters: `#GIVE` and `#TAKE` (`OOP.PAS:655-691`)

```
#give <counter> <n> [<else-command>]
#take <counter> <n> [<else-command>]
```

| Counter word | Variable | Sidebar meaning |
|---|---|---|
| `HEALTH` | `World.Info.Health` | health |
| `AMMO` | `World.Info.Ammo` | ammo |
| `GEMS` | `World.Info.Gems` | gems |
| `TORCHES` | `World.Info.Torches` | torches |
| `SCORE` | `World.Info.Score` | score |
| `TIME` | `World.Info.BoardTimeSec` | **seconds elapsed** on this board. The sidebar shows `TimeLimitSec − BoardTimeSec`. |

There are no other counters. `KEYS`, `KEY`, `GEM`, `TORCH`, `Z`, `STONES` and similar words are unknown.

Exact behaviour:

```
read counter word → pointer (nil if unknown)
if pointer <> nil:
    read value n
    if n > 0:                          { n = 0, missing or non-numeric: nothing happens }
        if TAKE: n := -n
        if counter + n >= 0: counter := counter + n           { 16-bit arithmetic }
        else: goto ReadCommand         { "else-command": the rest of the line runs as a command;
                                         GameUpdateSidebar is NOT called on this path }
GameUpdateSidebar                      { reached for success, n <= 0, and unknown counters }
{ then the rest of the line is skipped }
```

* **Unknown counter word:** silent no-op. Only the sidebar is redrawn.
* **Failed operation:** the `goto ReadCommand` jumps over `GameUpdateSidebar` (`OOP.PAS:683-691`). Harmless, because the counter is unchanged.
* **Missing, 0 or non-numeric amount:** silent no-op.
* **Underflow** (`#take` more than you have): the counter is unchanged, and the **rest of the line is executed as a command** (`#take gems 5 notenough`, `#take gems 5 #notenough`, `#take gems 5 put n red key`). wiki:Take agrees and notes the `#` is optional.
* **Overflow:** `counter + n` is computed in 16-bit signed arithmetic. Above 32767 it wraps negative and fails the `>= 0` test, so the counter is unchanged and the else-command runs. wiki:Take: "the result of the operation is not stored".
* With no else-command, a failed `#take` does nothing and execution continues **on the next line in the same turn** (if text is pending, the re-dispatched `#13` also appends an empty line, §2.5).
* `#take health` down to exactly 0 is allowed and kills the player on their next tick. `GameUpdateSidebar` clamps a negative health to 0 (`GAME.PAS:1105-1106`), but `#take` can never make it negative.
* **TIME is reversed:** `#give time 10` *removes* 10 seconds from the remaining time, and `#take time 10` *adds* 10 seconds, failing (else-command) if fewer than 10 seconds have elapsed. wiki:Take agrees. The player is hurt when `BoardTimeSec > TimeLimitSec` (`ELEMENTS.PAS:1481-1494`). The counter only matters on boards with a time limit.
* There is no maximum for health or other counters other than 32767.
* Danger: any trailing words after the amount are an else-command. `#take gems 5 'pay` would run `#'pay`, which is an empty word, so the `'pay` re-dispatches as a comment and is harmless. But `#take gems 5 pay up` runs `#pay`, giving `Bad command PAY` when the take fails.

---

## 10. Messages, labels, targets and locking

### 10.1 `OopSend(statId, sendLabel, ignoreLock)` (`OOP.PAS:487-515`)

```
respectSelfLock := (statId < 0);  statId := |statId|
result := false;  iStat := 0
while OopFindLabel(statId, sendLabel, iStat, iDataPos, #13 ':') do
    if (Stats[iStat].P2 = 0) or ignoreLock or ((iStat = statId) and not respectSelfLock) then
        if iStat = statId then result := true
        Stats[iStat].DataPos := iDataPos
return result
```

* Every recipient's `DataPos` is set to the position of the `#13` that precedes the label (or 0 for `RESTART`). Recipients other than the executor act on their next tick. The executor continues immediately when the caller (`#send`, the implicit send, or a hyperlink) sees `result = true`.
* Re-reading the `#13` counts as a blank line. **A jump to one of the executor's own labels, made while text is pending, inserts an empty line into the text window.** Jumps to `RESTART` (position 0) do not.
* A recipient that was halted (`DataPos = -1`), waiting on `#go` or `/`, or in the middle of anything else simply has its instruction pointer replaced.

### 10.2 Targets: `OopFindLabel` and `OopIterateStat` (`OOP.PAS:217-301`)

The send string is split at the **first** `:`. With no `:`, the executor alone is searched. With a `:`, the part before is `targetLookup` (`string[20]`) and the part after is the label `objectMessage` (`string[20]`).

| Target | Stats visited (index order) | Notes |
|---|---|---|
| *(none)* | executor only | |
| `ALL` | 1 .. StatCount | includes the executor and stats without code; never stat 0 (the player) |
| `OTHERS` | 1 .. StatCount except the executor | |
| `SELF` | executor | |
| *name* | every stat 1 .. StatCount whose `Data <> nil`, whose byte 0 is `@`, and whose `@` word (§12) equals *name* | several objects may share a name; all receive |

* The target is compared with `'ALL'`, `'OTHERS'`, `'SELF'` and with the uppercased object names **case-sensitively**. Targets that come from `OopReadWord` are already uppercase, so in code they are effectively case-insensitive. **Hyperlink targets are not uppercased** (§13.4).
* Each visited stat contributes at most **one** label position: the first matching label (§10.3). If a visited stat lacks the label, the search moves on to the next stat.
* `OopIterateStat` reads names with `OopReadWord`, which **overwrites the global `OopWord`**. This is harmless for `#send`, because the label is passed by value, but it is the cause of the named-target bug in `#zap` and `#restore` (§10.7).

### 10.3 Label matching rule (`OOP.PAS › OopFindString`, `OOP.PAS:182-215`)

The search string is `#13 + ':' + LABEL`. ZZT scans `pos = 0 .. DataLen`:

1. Compare the search string with the program bytes at `pos`, **case-insensitively** (`UpCase` on both sides).
2. If all of it matches, read one more byte. If that byte, uppercased, is `A`–`Z` or `_`, reject the match ("word continues"). Otherwise accept. Digits, `:`, space, punctuation, bytes ≥ 0x80, `#13`, and end-of-data all accept.
3. Return the **first** accepted position, or −1.

Consequences:

| Situation | Result |
|---|---|
| Label on line 1 (byte 0 is `:`) | never found, because no `#13` precedes it (wiki:Label) |
| `#send hit` with `:hit2`, `:hit 'note`, `:hit:x`, `:hit-me`, `:hité` | **all match** (digit, space, `:`, `-`, `é` end the label). wiki:Label: "touch matches :touch1 but not :touch_1". |
| `#send hit` with `:hits`, `:hit_me` | no match |
| `#send hit2` with `:hit23` | match |
| `:hit` *and* `:hit2` both present | `#send hit` goes to whichever comes **first** in the program. `#send hit2` reaches `:hit2` (and also `:hit23` etc.). |
| `: touch` (space after colon) | not reachable by its name from code. A hyperlink `! touch;…` reaches it. **But** an **empty** send word reaches it (see the empty-label row below). |
| `:1st` (starts with a digit) | not reachable by its name from code (a word cannot start with a digit, so `#send 1st` sends the empty word). A hyperlink reaches it. The empty word also reaches it (next row). |
| Empty label word (`#send` alone, `#send 1st`, `#send !x`, `#zap` alone, `#restore` alone) | The search string is just `#13 ':'`. It matches the **first** label line whose character after `:` is **not** a letter or `_`: `:` alone, `: touch`, `:1st`, `:-x`, and so on. So `#send 2nd` jumps to `:1st` if that is the first such label. Derived from `OopFindString`. (The bare form `#1st` does not send: an empty command word re-dispatches, §2.5.) |
| Label longer than 20 characters, 21st char a letter or `_` | unreachable. Send words and hyperlinks are capped at 20 characters. |
| Duplicate active labels | the first in program order always wins. Later copies are reachable only after the earlier ones are zapped (wiki:Label). |
| Label text after the first non-label character | ignored for matching. `:touch ouch` is label `touch`. |

### 10.4 Built-in messages (sent by the engine, always uppercase)

| Label | Sent by | When | Respects `#lock`? |
|---|---|---|---|
| `TOUCH` | `ELEMENTS.PAS › ElementObjectTouch` (`:954-961`), `OopSend(-statId, 'TOUCH')` | the object's touch procedure runs: the player tries to step into it (each attempt, `ELEMENTS.PAS:1391`, also while the game is paused, `GAME.PAS:1540`); the player enters from a neighbouring board onto its square (`ELEMENTS.PAS:1240`); a duplicator whose **output** side (`X − StepX, Y − StepY`, where copies are placed) is the player calls the touch procedure of the tile on its **source** side (`X + StepX, Y + StepY`, the tile it copies), so an object being duplicated receives `TOUCH` instead of being copied (`ELEMENTS.PAS › ElementDuplicatorTick`, `ELEMENTS.PAS:972-975`). The player does not move into the object. | yes |
| `SHOT` | `ELEMENTS.PAS › ElementBulletTick` (`:380-385`) | **any** bullet (player's or an object's) runs into an object or a scroll. The bullet is removed. Stars do not send `SHOT`. | yes |
| `BOMBED` | `ELEMENTS.PAS › DrawPlayerSurroundings` (`:1278-1283`) | a bomb explodes and the object or scroll is within the blast (dx² + 2·dy² < 50). Objects are not destroyed by bombs. | yes |
| `THUD` | `ELEMENTS.PAS › ElementObjectTick` (`:944`) | the object is walking (`#walk`) and the next tile is not walkable. It is sent **every time the object ticks** while blocked, and walking does not stop. | yes |
| `ENERGIZE` | `ELEMENTS.PAS › ElementEnergizerTouch` (`:723`), `OopSend(0, 'ALL:ENERGIZE')` | the player picks up an energizer. Sent to every stat with a matching label. | yes |

Engine messages are delivered with `respectSelfLock = true`, so locked objects ignore them. A message only sets `DataPos`. The object reacts on its next tick (§3.1).

### 10.5 `RESTART`

`OopFindLabel` compares `objectMessage = 'RESTART'` **case-sensitively** (`OOP.PAS:289`). If equal, the position is 0 and the stat counts as found, **even if it has no program**. In code (uppercased words), `#send restart`, `#all:restart` and `#bob:restart` therefore restart from the top. A label named `:restart` can never be reached from code. A **lowercase** hyperlink `!restart;…` does *not* hit this case. It searches for a label `:restart` instead.

### 10.6 Locking (`#lock` = `P2 := 1`, `#unlock` = `P2 := 0`)

| Message source | Locked executor receives its own label? | Locked *other* object receives? |
|---|---|---|
| `#send x`, `#x`, `#self:x`, `#all:x`, `#name:x`, hyperlink (positive `statId`) | **yes** | no |
| engine `TOUCH`, `SHOT`, `BOMBED`, `THUD` (negative `statId`) | no | — |
| engine `ENERGIZE` (`statId` 0) | no | no |

* `ignoreLock` is `false` at every call site in ZZT 3.2.
* Only the object itself can unlock. If it halts while locked, it can never react again (wiki:Lock). `#restart` and self-jumps still work while locked.
* Any non-zero `P2` from an editor or file also means locked. The built-in editor never sets `P2` for objects (Object has no `Param2Name`; `EDITOR.PAS:871-872`).

### 10.7 `#ZAP` and `#RESTORE` (`OOP.PAS:702-724`)

**`#zap <word>`**
```
labelStatId := 0
while OopFindLabel(statId, OopWord, labelStatId, labelDataPos, #13 ':') do
    byte at Data[labelDataPos + 1] := ''''          { ':' becomes ''' }
```
* With no target: zaps the **first active** occurrence of the label in the executor, and only that one.
* `ALL:` / `OTHERS:` / `SELF:`: zaps the first active occurrence in **each** visited object (wiki:Zap).
* **Named target bug:** `OopFindLabel` is re-called with the *global* `OopWord`, which `OopIterateStat` has meanwhile overwritten with the found object's name (`OopReadWord`, `OOP.PAS:248`). After the first object, the loop continues as an **untargeted** search for a label named after the object, in the executor, and only if the executor's index is higher (`if iStat < statId`, `OOP.PAS:275`). So `#zap bob:hit` zaps `hit` in the first `@bob` **that has an active `:hit`** only, and also zaps a `:bob` label in the executor when that `@bob` comes before the executor. With one `@bob` after the executor, or no `:bob` label in the executor, it does exactly what it says. wiki:Zap reports the "first matching object only" part.
* `RESTART` as the label: the position is 0, so the byte at **index 1** of the program (its second character) becomes `'` (wiki:Zap). With `ALL:`/`OTHERS:` this also happens for stats with **no program** (`Data = nil`), writing through a nil pointer and corrupting low memory.

**`#restore <word>`**
```
labelStatId := 0
while OopFindLabel(statId, OopWord, labelStatId, labelDataPos, #13 '''') do
    repeat
        byte at Data[labelDataPos + 1] := ':'
        labelDataPos := OopFindString(labelStatId, #13 '''' + OopWord + #13)
    until labelDataPos <= 0
```
* The first zapped occurrence is found with the normal rule (§10.3, prefix `#13'`). Then every further occurrence that is **exactly** `'<WORD>` followed by `#13` is restored, **and only if the next line does not start with a letter or `_`** (the boundary test applies after the `#13`). wiki:Restore documents exactly this.
* Untargeted: restores all zapped occurrences in the executor (subject to the rule above).
* Targeted (`ALL:`, `OTHERS:`, `SELF:`): the inner search uses the whole `OopWord` (`OTHERS:TOUCH`), which never matches. So only the **first** zapped occurrence per object is restored (wiki:Restore).
* Named targets: the same `OopWord`-overwrite bug as `#zap`. After the first `@name` object is found, `OopWord` holds that name. The inner loop therefore restores lines that are exactly `'<name>` in that object. The next outer call becomes an untargeted restore of `'<name>` in the executor (only if the executor's index is higher).
* `RESTART`: writes `:` into byte 1 of the program(s) (wiki:Restore).
* Any hand-written comment of the form `'word…` is indistinguishable from a zapped label and will be turned into a label.
* `#zap` and `#restore` modify the program bytes. Every object bound to the same program is affected, and the change is saved with the board.

### 10.8 Length limits on sends

* The whole send token, `target:label` included, is **one word of at most 20 characters**. `#send longobjectname:longlabel` is truncated to `LONGOBJECTNAME:LONGL`. That targets `LONGOBJECTNAME` with label `LONGL`, which does not match `:longlabel` because `A` continues the word. The result is silent failure (wiki:Send).
* After the split, target and label are each ≤ 20 characters anyway.
* Hyperlink targets and labels share the same 20-character budget (§13.4).

---

## 11. Flags (`OOP.PAS:303-332`)

| Property | Rule |
|---|---|
| Storage | `World.Info.Flags[1..10]`, `string[20]` each. Global to the world: survives board changes, saved in the world/save header (`01-file-format.md` §3). |
| Maximum | **10** set at once (`MAX_FLAG`). |
| Name | one word (§1.3): uppercased, ≤ 20 chars (longer names truncated consistently in `#set`, `#clear` and `#if`), characters `A–Z 0–9 : _`, cannot start with a digit. `#set brick-wall` sets `BRICK` (wiki:Flag). |
| `#set name` | if `name` is already present: nothing. Else it is written to the **first empty slot among 1..9**. If 1..9 are all occupied, **slot 10 is overwritten even if occupied** (`WorldSetFlag`: `while (i < MAX_FLAG) and (Length(Flags[i]) <> 0) do Inc(i)`). wiki:Flag: "the last flag is overwritten". |
| `#clear name` | empties the slot holding it (the **last** matching slot, since `WorldGetFlagPosition` keeps the last match). Silent if absent. |
| `#if name` | exact (case-sensitive) comparison with the stored names. OOP always stores and tests uppercase, so flags written in lowercase by an external editor can never be tested (wiki:Flag). |
| Reserved | `NOT ALLIGNED CONTACT BLOCKED ENERGIZED ANY` can be set but never tested (§7.1). |
| Empty name (`#set` alone, `#set 1x`) | `WorldGetFlagPosition('')` returns an empty slot, so `#set ''` does nothing while a slot is free. When all 10 slots are full it **clears slot 10** (writes `''` there). `#if` with an empty name is true while any slot is free. |
| Outside OOP | the `?` cheat prompt accepts `+flag` / `-flag` (`GAME.PAS › GameDebugPrompt`; wiki:Flag). |

---

## 12. `@name` rules

* Only **byte 0** of the program counts. Byte 0 must be `@`: no leading space and no blank first line.
* **Lookup name** = `OopReadWord` starting at byte 1. Leading spaces are skipped, the name is uppercased, it stops at the first non-word character, and it is truncated to 20 characters. `@Big Guy` is named `BIG`. `@ 7up` has the empty name (it starts with a digit). An object with the empty name (`@`, `@ 7up`, `@!x`) **is** targetable by an empty target: `#send :x`, `#:x` and the hyperlink `!:x;…` split to target `''`, which equals that empty name (derived from `OopFindLabel`/`OopIterateStat`). `@foo:bar` is named `FOO:BAR`, which can never be targeted because sends split at the first `:`.
* **Window title** = the rest of line 1 verbatim (case kept, leading spaces kept, `string[50]`). `@Big Guy` gives the title `Big Guy`. An empty title (`@` alone) falls back to `Interaction`, for scrolls too (`OOP.PAS:832-841`). Without `@`, the title is `Interaction` for objects and `Scroll` for scrolls.
* Names `ALL`, `OTHERS`, `SELF` are shadowed by the special targets and cannot be addressed by name.
* Duplicate names are legal. Sends reach all of them. `#bind` binds to the **lowest-index** one. Named `#zap`/`#restore` affect only the first (§10.7).
* `@` lines anywhere else are skipped like comments (§2.1).
* `#zap restart` / `#restore restart` overwrite byte 1, which is the first character of the name (§10.7).

---

## 13. Text windows and the message line

### 13.1 When text is shown

* Text lines (§2.6) accumulate during one turn and are shown **after** the loop (§3.4): ≥ 2 lines open the scrolling window, and exactly 1 line goes to the message bar (§13.6). Text never carries over between turns.
* Blank lines are appended **only after the first text line** (`OOP.PAS:814-816`). Leading blank lines vanish, but trailing ones count. **One text line followed by a blank line is 2 lines**, so it opens a window instead of a message.
* Labels, comments and non-ending commands between text lines do not break the text. A self-jump inserts a blank line (§10.1).
* The window is **modal**: the game is paused until it is closed.
* Hard limit: `MAX_TEXT_WINDOW_LINES = 1024` (`TXTWIND.PAS:32`). `TextWindowAppend` does not check it, so more lines in one turn overrun the array.

### 13.2 Geometry (`ZZT.PAS:160`: `TextWindowInit(5, 3, 50, 18)`; `TXTWIND.PAS › TextWindowInit`, `TextWindowDrawLine`)

X = 5, Y = 3, Width = 50, Height = 18, in screen cells (0-based, as passed to `VideoWriteText`). All offsets below are relative to X:

| Columns (X + …) | Content |
|---|---|
| +1 and +47 | vertical frame bars `│` |
| +2 … +46 | inner area (45 cells) |
| +2 and +46 | selection arrows `»` / `«` on the current line (colour `$1C`) |
| +4 … | plain text start |

* **15** text rows are visible (`Height − 4 + 1`). The current line is the 8th (middle) row.
* A dotted separator (`#7` every 5 cells) is drawn above line 1 and below the last line.
* The title is centred on row Y+1 at `X + (50 − Length(title)) div 2`, colour `$1E`.

### 13.3 Line rendering (`TXTWIND.PAS:158-187`)

| Line | Drawn at | Colour | Visible text | Clean maximum (does not touch `«` or the frame) |
|---|---|---|---|---|
| plain | X+4 | `$1E` yellow on blue | the whole line | **42 chars** (X+4 … X+45) |
| `!label;text` | `►` (`#16`, colour `$1D`) at X+6, text at X+9 | `$1F` white | text after the **first** `;`. If there is no `;`, the whole line including `!label` | **37 chars** of text |
| `$text` | `X + (50 − L) div 2`, with L = length including `$` | `$1F` | the text after `$` | **43 chars** of text (L ≤ 44) |

* Longer lines are drawn anyway and overwrite the arrow, the frame and the screen beyond it. Every stored line is truncated to **50 characters** (`string[50]`).
* The built-in editor stops accepting typed characters at 42 per line (`TXTWIND.PAS:481-488`: `charPos < Width − 7`, insert while `Length < Width − 8`).
* Scrolling: Up/Down move one line, PgUp/PgDn move 14 (`Height − 4`). The position is clamped to 1..LineCount. Enter, fire (Shift) or Esc close the window. Alt-P prints it. When the cursor is on a `!` line, the title temporarily reads `«Press ENTER to select this»`.

### 13.4 Hyperlink selection (`TXTWIND.PAS › TextWindowSelect`, `TXTWIND.PAS:291-334`; `OOP.PAS:847-849`)

When Enter (or fire) is pressed on a line whose first character is `!`:

1. `pointerStr := Copy(line, 2, …)` into a `string[20]`. **The text is truncated to 20 characters first**, and only then cut at the first `;`. A label part of 20+ characters loses its `;` and becomes the first 20 characters.
2. If `pointerStr` starts with `-`, the rest is a **help-file name** (`.HLP` is appended when there is no `.`; looked up in ZZT's resource file, otherwise on disk; a `*` prefix forces disk). The window's content is replaced by that file. This also works in object windows. Because `OopExecute` calls `TextWindowSelect(textWindow, true, false)` (`hyperlinkAsSelect = true`, `OOP.PAS:843`), choosing a non-`-` `!` line **inside the loaded help file** also sets `Hyperlink`, and that link is then sent to the executor like any object hyperlink (derived from `TXTWIND.PAS:300-316`). If the file cannot be loaded (0 lines), `TextWindowSelect` exits immediately.
3. Otherwise `Hyperlink := pointerStr`, and after the window closes `OopSend(executor, Hyperlink, false)` runs (positive `statId`: the executor ignores its own lock).

Hyperlink strings are **not uppercased**:
* The label part is matched case-insensitively (§10.3), so `!yes;Yes` reaches `:YES`.
* The target part and `RESTART` are compared **case-sensitively** (§10.2, §10.5). `!OTHERS:hi;…`, `!BOB:hi;…` and `!RESTART;…` work. **`!others:hi;…`, `!bob:hi;…` and `!restart;…` silently do nothing** (the last one looks for a label `:restart`).
* The label is matched literally up to `;`, including spaces and punctuation. `!go away;…` reaches `:go away`. `! yes;…` (leading space) does **not** reach `:yes`.
* `!;text` has an empty link and does nothing when chosen. It is useful as a "cancel" choice.
* If the executor received the label, execution restarts at `StartParsing` from that label, in the same tick and with a fresh 33-command budget, cancelling any pending `#die`/`#become` (§3.4). If only other objects received it, the executor is not restarted.
* Escape closes the window without selecting anything.

### 13.5 Scrolls

A scroll runs its program **once, when touched** (`ELEMENTS.PAS › ElementScrollTouch`, `:1021-1040`). It queues the scroll sound, then calls `DataPos := 0; OopExecute(statId, DataPos, 'Scroll')`, then `RemoveStat(GetStatIdAt(x, y))`.
* Commands work (`#give`, `#set`, `#send others:…`, hyperlinks and so on). `#play` is appended to the scroll sound (wiki:Play).
* Anything that ends the turn (`#idle`, `#shoot`, `/`, `?`, `#go`, `#try` success) stops the scroll early. The rest is never run.
* A scroll that **moves** (`/`, `?`, `#go`, `#try`) is no longer at `(x, y)`. A scroll that **is replaced** (`#become`, `#die`) has already been removed by `DamageStat` (with the generic destruction sound) before `RemoveStat(GetStatIdAt(x, y))` runs. Then (derived from the source):
  * after a move, `#die`, or `#become` into a **statless** element, no stat is at `(x, y)`, so `GetStatIdAt` returns −1, and `RemoveStat(-1)` reads and writes outside the stat array (`Stats` is `0..MAX_STAT+1`), causing undefined behaviour or a crash;
  * after `#become` into a **statful** element, the new stat is at `(x, y)` and is immediately removed again, leaving the tile that was under it. No crash, but the `#become` has no lasting effect.
  
  wiki:ZZT-OOP: "some commands crash ZZT if a scroll uses them".
* A scroll's own tick only cycles its colour. Labels sent to a scroll (`SHOT`, `BOMBED`, `ENERGIZE`, sends) are never executed, because touching resets `DataPos` to 0.

### 13.6 The single-line message bar (`GAME.PAS › DisplayMessage`, `ELEMENTS.PAS › ElementMessageTimerTick`)

* `DisplayMessage(200, line)` removes any current message, creates a message-timer stat at (0,0) with `P2 = 200 div (TickTimeDuration + 1)`, and stores the text in `Board.Info.Message` (`string[58]`).
* Each tick it is drawn on screen row 24 (board row 25) at x = `(60 − Length) div 2`, as `' ' + text + ' '`, in colour `9 + (P2 mod 7)`, which cycles through the bright colours. `TickTimeDuration = TickSpeed × 2`. At the default speed 4 (`ZZT.PAS:166`) the message lasts 22 ticks.
* The line is shown **raw**. `$` and `!label;` are not interpreted: a lone `!yes;Yes` line shows literally as `!yes;Yes`.
* An object's line reaches the bar through the text window (`OOP.PAS:850-851`), where it was stored as a `string[50]` (`TextWindowAppend`, `TXTWIND.PAS:212`). So the bar shows at most its first **50** characters, and a 50-character message is drawn from x = 5 to 56: it never touches a window frame, so the 42-character window limit (§13.3) does not apply.
* The same mechanism shows `ERR:` messages.
* If the board already has 150 stats, the timer stat cannot be created. The message is not displayed, **and** `DisplayMessage` writes the duration into `P2` of the *last existing* stat (`GAME.PAS:1157-1158`), which locks it if it is an object.

---

## 14. `#PLAY` music notation (`SOUNDS.PAS › SoundParse`, `SOUNDS.PAS:223-339`)

### 14.1 Parsing

`#play` takes the rest of the line (≤ 255 chars). Each line starts with **octave 3** and **duration 1 (T)**. Characters are read left to right, case-insensitively:

| Char | Effect | Output bytes |
|---|---|---|
| `T` | duration := 1 (1/32) | — |
| `S` | duration := 2 (1/16) | — |
| `I` | duration := 4 (1/8) | — |
| `Q` | duration := 8 (1/4) | — |
| `H` | duration := 16 (1/2) | — |
| `W` | duration := 32 (whole) | — |
| `.` | duration := duration × 3 div 2 (**persistent**, stacks) | — |
| `3` | duration := duration div 3 (**persistent**, stacks; this is **not** a drum) | — |
| `+` | octave := octave + 1 (capped at 6) | — |
| `-` | octave := octave − 1 (floored at 1) | — |
| `C D E F G A B` | note, tone 0 2 4 5 7 9 11. **Immediately** followed by `#` → tone + 1 (sharp) or `!` → tone − 1 (flat). | `Chr(octave × 16 + tone)`, `Chr(duration)` |
| `X` | rest | `#0`, `Chr(duration)` |
| `0 1 2 4 5 6 7 8 9` | drum | `Chr($F0 + digit)`, `Chr(duration)` |
| anything else (space, `#`/`!` not after a note, other letters, punctuation) | ignored | — |

* Modifiers change the **current** duration. They apply to every following note until a duration letter resets it: `q.cde` plays all three dotted. wiki:Play: parameters come before the notes they modify, and `w.3` = a half note.
* `H` is the half-note length, not the German note B.
* Only one accidental is read: `c##` = C♯ followed by an ignored `#`.

### 14.2 Duration values (timer ticks, 1 tick = one INT 1Ch tick ≈ 1/18.2 s ≈ 55 ms; `SoundDurationMultiplier` is always 1, `SOUNDS.PAS:351`)

| Base | plain | `.` | `3` | `.3` |
|---|---|---|---|---|
| T | 1 | 1 | **0** | 0 |
| S | 2 | 3 | **0** | 1 |
| I | 4 | 6 | 1 | 2 |
| Q | 8 | 12 | 2 | 4 |
| H | 16 | 24 | 5 | 8 |
| W | 32 | 48 | 10 | 16 |

* **Duration 0 plays for 256 ticks (≈ 14 s).** `SoundDurationCounter` is a byte that is decremented before being tested (`SOUNDS.PAS:196-197`). wiki:Play agrees (`t3`, `s3`).
* Durations above 255 (for example `w......`) are stored with `Chr(integer)`, i.e. modulo 256 (derived; **UNVERIFIED** in practice).

### 14.3 Pitch

Note byte = `octave × 16 + tone`. Frequency = `SoundFreqTable[byte]`, filled at start-up (`SOUNDS.PAS › SoundInitFreqTable`) as `Trunc(32 × 2^octave × 2^(tone/12))` for octaves 1..15 and tones 0..11. The step is applied by repeated multiplication in Turbo Pascal 6-byte `Real`. Computed with IEEE double, octaves 1–6 give the following (Hz; values on an exact power of two, such as C3 = 255.99… → 255 or 256, depend on rounding; **exact Hz UNVERIFIED**):

| Oct | C | C♯ | D | D♯ | E | F | F♯ | G | G♯ | A | A♯ | B |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 64 | 67 | 71 | 76 | 80 | 85 | 90 | 95 | 101 | 107 | 114 | 120 |
| 2 | 128 | 135 | 143 | 152 | 161 | 170 | 181 | 191 | 203 | 215 | 228 | 241 |
| 3 | 255/256 | 271 | 287 | 304 | 322 | 341 | 362 | 383 | 406 | 430 | 456 | 483 |
| 4 | 511/512 | 542 | 574 | 608 | 645 | 683 | 724 | 767 | 812 | 861 | 912 | 966 |
| 5 | 1024 | 1084 | 1149 | 1217 | 1290 | 1366 | 1448 | 1534 | 1625 | 1722 | 1824 | 1933 |
| 6 | 2047/2048 | 2169 | 2298 | 2435 | 2580 | 2733 | 2896 | 3068 | 3250 | 3444 | 3649 | 3866 |

wiki:Play gives the A in octave 3 as 430 Hz and the lowest C as 64 Hz, which agrees.

* `C!` (tone −1) and `B#` (tone 12) index table slots that are never filled (value 0). The timer handler then calls `Sound(0)`. Turbo Pascal's CRT `Sound` is believed to ignore frequencies this low, so these notes behave as **rests** of their duration (**UNVERIFIED**).

### 14.4 Drums (`SOUNDS.PAS › SoundInitDrumTable`, `SoundPlayDrum`)

A drum plays its table entries for 1 ms each (`Delay(1)`, inside the timer interrupt), then stays silent for the rest of its duration. The tables are generated once at start-up, so the random ones are fixed for a session. Names are from wiki:Play.

| Digit | Name (wiki:Play) | Entries | Frequencies (Hz), i = 1..Len |
|---|---|---|---|
| 0 | tick | 1 | 3200 |
| 1 | tweet | 14 | 1000 + 100·i (1100 → 2400) |
| 2 | cowbell | 14 | (i mod 2)·1600 + 1600 + (i mod 4)·1600 |
| 3 | — (`3` is the triplet modifier; drum 3 is unreachable) | — | — |
| 4 | hi snare | 14 | Random(5000) + 500 |
| 5 | hi woodblock | 14 | odd entries 1600, even entries Random(1600) + 800 |
| 6 | low snare | 14 | (i mod 2)·880 + 880 + (i mod 3)·440 |
| 7 | low tom | 14 | 700 − 12·i (688 → 532) |
| 8 | low woodblock | 14 | (20·i + 1200) − Random(40·i) |
| 9 | bass drum | 14 | Random(440) + 220 |

### 14.5 Queueing (`SOUNDS.PAS › SoundQueue`, `:60-79`)

`#play` calls `SoundQueue(-1, notes)` (priority −1 = music):

* If nothing is playing, the buffer is replaced and the priority becomes −1.
* If anything is playing (music or an effect), the notes are **appended** to the unplayed remainder, but only if `remainder + new < 255` bytes. **Otherwise the new line is silently dropped.** At most **127 notes** can be pending.
* `#play` does not end the turn, so consecutive `#play` lines are all queued in the **same tick**. A song longer than 127 notes written as back-to-back `#play` lines loses its later lines. Insert turn-ending waits (for example `/i`) so the buffer can drain.
* While music (priority −1) is playing, game sound effects (priority ≥ 0) are **rejected**. If an effect was already playing when `#play` appended, the effect's priority remains in force, and a later effect of equal or higher priority replaces the whole buffer, music included.
* A single `#play` line producing more than 255 bytes (more than 127 notes) is truncated by the 255-character string.
* No sound is queued after game over (`SoundBlockQueueing`), and nothing plays while sound is off ("Be quiet").

---

## 15. Quirks and bugs that matter to authors

Each item is referenced by the lint table (§16). "Derived" means it follows directly from reading the source, but no secondary source or engine test confirmed it.

| # | Quirk | Where |
|---|---|---|
| Q1 | `THEN` is optional everywhere, and the `#` before the command after `#if`/`#try`/`#take`/`#give` is optional. `#if a if b cmd` is a logical AND. | §7.2 |
| Q2 | Words after `#take`/`#give <counter> <n>` are an **else-command**, run when the operation fails (underflow, or overflow past 32767). A failed `#take` with no else-command falls through to the next line in the same turn. | §9 |
| Q3 | `TIME` counts elapsed seconds: `#give time` *reduces* the time left. | §9 |
| Q4 | `#bind` frees the executor's old code even if it is shared. `#bind self` is a use-after-free. Bound code shares `#zap`/`#restore` effects. After `#bind`, execution resumes at line 2 of the new code. | §4.2 |
| Q5 | `#become`, `#put` and `#change` create statful elements with all-zero parameters. `#become object` (any colour) yields a code-less, character-0 object. The fallback colour is the colour of the tile underneath. | §8.4 |
| Q6 | A colour on a fixed-colour element never matches (`#if any red lion`, `#change white scroll …`). Only bright foreground colours (9–15) can be matched. Door and passage colours refer to the background. | §8.5 |
| Q7 | `#change` keeps executing after a `Bad #CHANGE` error, using garbage arguments. | §4.2, wiki:Change |
| Q8 | `#put` and `#change` can destroy stat-bearing tiles. Removing a stat with a lower index than the executor, or the executor itself (`#change object …`), shifts the stat list. The rest of the executor's turn then reads **another stat's** program and `DataPos` from the same array slot (`OopExecute` keeps using `statId`). Derived. | §4.2 |
| Q9 | `#put` can never write row 25. It pushes the player away if it can. It destroys the target even when the push failed. It never overwrites the player. | §4.2, wiki:Put |
| Q10 | A missing element (`#put n`, `#put n red`, `#change gem`) silently means **board edge**. | §8.2 |
| Q11 | `#char 0`, `#char 256+`, `#cycle 0` and missing values are silently ignored. | §4.2, wiki:Char |
| Q12 | Text after `#end` (or most commands) on the same line is ignored. Text after a `/dir` or `?dir` on the same line **is displayed on the next turn**. | §2.4 |
| Q13 | `#go i` (any direction that is (0,0)) traps the object on that line forever. `/i` and `?i` are one-turn waits. | §4.2, wiki:Go |
| Q14 | `#go <bad>` and `/<bad>` raise `Bad direction`, but `repeatInsNextTick` then restores `position := lastPosition`, overriding the halt. The error is shown **every tick**. `?<bad>` halts. Derived. | `OOP.PAS:571-618, 825` |
| Q15 | `#try n s` means "else run `#s`" (a label), not "else go south". | §4.2 |
| Q16 | `#zap`/`#restore` with a **named** target affect only the first object with that name that has the label, and then zap or restore a label named after the target in the executor if that object comes before the executor. Targeted `#restore` restores only the first zapped copy per object. Untargeted `#restore` skips later copies whose next line starts with a letter or `_`. `RESTART` as the label corrupts byte 1. `ALL:`/`OTHERS:` with `RESTART` writes through nil pointers. | §10.7 |
| Q17 | Locked objects still accept their own jumps (including `#all:x` they send themselves), but ignore engine messages. Nothing can unlock another object. | §10.6, wiki:Lock |
| Q18 | Labels on line 1 are unreachable. `#send hit` also matches `:hit2`, `:hit 'x`, `:hit-me`. Labels and send tokens are limited to 20 characters. Labels named like commands, or `RESTART`, cannot be reached by `#label`. | §10.3, §10.5 |
| Q19 | Hyperlink targets (`ALL`, `OTHERS`, `SELF`, names) and `RESTART` must be **uppercase** in `!` lines. The link text is truncated to 20 characters before the `;` is located. | §13.4 |
| Q20 | Jumping to the executor's own label while text is pending inserts an empty line. | §10.1 |
| Q21 | Choosing a hyperlink that jumps back into the executor cancels a pending `#die`/`#become` from the same turn. | §3.4 |
| Q22 | One text line plus a trailing blank line opens a window instead of the message bar. Leading blank lines are dropped. | §13.1 |
| Q23 | A turn whose only text is a `!` or `$` line shows it raw in the message bar. | §13.6 |
| Q24 | Only 10 flags exist. A full table overwrites slot 10. An empty flag name is pathological. Reserved condition names cannot be tested as flags. `ALIGNED` is a flag, not `ALLIGNED`. | §11, §7.1 |
| Q25 | Walking adds a move after the program runs, even if the program also moved or is halted. Walking never pushes. `THUD` repeats every blocked tick. | §3.1 |
| Q26 | After `#die`/`#become`, `ElementObjectTick` still applies the walk step to `Board.Stats[statId]`, which is now a different stat (the next one). Derived. | `ELEMENTS.PAS:932-947` |
| Q27 | Scrolls run once on touch, and are then removed. Moving a scroll, or `#die`/`#become <statless kind>` from its own code, makes ZZT remove stat −1 (undefined, crash). `#become <statful kind>` from a scroll creates the stat and then immediately removes it. | §13.5 |
| Q28 | `#play`: `t3` and `s3` last 256 ticks. Pending music is capped at 127 notes, and further `#play` lines are dropped. Music blocks sound effects. `B#` and `C!` are probably silent. | §14 |
| Q29 | With 150 stats on the board (and no message already showing), any message (including `ERR:`) writes into `P2` of the last stat, which locks it if it is an object. Likewise `#shoot`/`#throwstar` into open space with 150 stats write `P1`, step and `P2 = 100` into the last stat. Derived. | §13.6, §4.2 |
| Q30 | A program not ending in `#13`: a trailing `/dir` shows its own last letter as text on the next turn, and a blocked one halts instead of retrying. ZZT's editor always writes the trailing `#13`. Derived. | §1.3, §3.4 |
| Q31 | LF bytes become visible characters at the start of lines. NUL bytes end the program. | §1.1 |
| Q32 | Only the space character separates arguments. A tab ends a word and yields an empty argument. | §1.2 |
| Q33 | `#shoot`/`#throwstar` always end the turn, even when nothing is fired. A point-blank `#shoot` damages the player directly (unless energized) and breaks Breakable walls. | §4.2 |
| Q34 | `#if any player` and `#if blocked i` are always true. `#if` with no condition is true while fewer than 10 flags are set. | §7.1 |
| Q35 | Objects with `Cycle = 0` never run. Messages sent to them are never executed. | §3.1 |
| Q36 | `#endgame` sets health to 0 but the object keeps running this turn. | §4.2 |
| Q37 | `@` only works as the very first byte. On other lines it is a comment. The title keeps case and spaces, while the lookup name is the first word only. | §12 |
| Q38 | `#` followed by a non-word character re-dispatches that character: `#!a;b` is a hyperlink line and `#123` is the text `123`. | §2.5 |
| Q39 | `#die` (and `#become`) destroy the tile the object was standing on (for example Fake) before placing the result. | §4.2 |
| Q40 | `#put`, `#become` or `#change` to `MONITOR` makes ordinary keys (A, E, H, N, P, Q, R, S, W, the vertical bar, Esc) end play. `PLAYER` creates player clones. `PASSAGE` leads to the title board. | §8.4 |
| Q41 | A true `#if x`, blocked `#try d` or failed `#take`/`#give` with **nothing after it** re-dispatches the line's `#13` and adds an empty line to pending text. Derived. | §2.5 |
| Q42 | An empty send word (`#send`, `#send 1st`) jumps to the first label whose name does not start with a letter or `_` (`:1st`, `: x`, `:`). An object with an empty `@` name is reachable as target `''` (`#:x`). Derived. | §10.3, §12 |
| Q43 | A program whose last line lacks `#13` loses that line when opened in ZZT's built-in editor. | §1.1 |

---

## 16. Lint rules

### 16.1 Severity policy

* **ERROR**: definitely wrong in ZZT 3.2. ZZT shows an `ERR:` message and halts the object, or corrupts memory or crashes, or the construct **can never take effect** because of how the parser works (truncation, case-sensitivity, impossible match, ignored value). An ERROR must never fire on code that ZZT 3.2 runs as the author plausibly intended.
* **WARNING**: valid code with a well-defined effect that is very likely not what the author meant, or that depends on board or world state, or that triggers an engine hazard. Each WARNING must be suppressible per line. Store the suppression in the editor's own metadata, outside the program bytes: ZZT has no same-line comment syntax, and adding a comment line would change the program.
* **STYLE**: works as intended. Readability, portability or convention.

Context levels: **P** = the program alone. **B** = needs the board (other objects, names, stat count, whether the program is a scroll or object). **W** = needs the whole world (flags across boards).

The linter **must tokenise exactly like ZZT**: words via §1.3 (uppercase, 20-char truncation, digit-start → empty), numbers via §1.4, label lookup via §10.3, kinds via §8, directions via §6.

### 16.2 Rules

| ID | Sev | Ctx | Rule (what to detect) | Justification |
|---|---|---|---|---|
| L01 | ERROR | P | Program bytes contain LF (0x0A). | §1.1, Q31 |
| L02 | ERROR | P | Program contains a NUL (0x00) byte. | §1.1, Q31 |
| L03 | WARNING | P | Program (imported) does not end with CR. Our serializer must always append CR after the last line. | Q30, Q43 |
| L04 | WARNING | P | A line longer than 255 bytes (text and `#play` are truncated). | §1.5 |
| L05 | WARNING | P | Tab (0x09) in a code line where it separates tokens. | Q32 |
| L10 | WARNING | P | `@…` line that is not byte 0 (it is ignored). Also: line 1 starts with spaces then `@`. | §2.1, Q37 |
| L11 | WARNING | P | A `:label` on line 1 (never reachable, except `RESTART`, which needs no label). | §10.3, Q18 |
| L12 | WARNING | P | `:` followed by space, digit, punctuation or end of line (no named `#send` can reach it; only an exact hyperlink can, or an empty send word, which reaches only the **first** such label, Q42). | §10.3 |
| L13 | WARNING | P | Label whose name is longer than 20 characters and whose 21st character is a letter or `_` (unreachable). | §10.3, §1.3 |
| L14 | WARNING | P | Label named like a command word or `THEN` (bare `#name` runs the command). | §5 |
| L15 | WARNING | P | Label `:restart` (unreachable from code: `RESTART` always means position 0). | §10.5 |
| L16 | WARNING | P | A send word W whose **first** matching label (by §10.3) is not the label literally named W. For example `#send hit` when `:hit2` precedes `:hit`. | §10.3, Q18 |
| L17 | WARNING | P/B | Two **active** labels with the same name when no `#zap` of that name exists in the program or in any object able to target it (later copies are dead). | §10.3, wiki:Label |
| L18 | WARNING | P | A `'` comment line whose first word equals the argument of a `#restore` reachable for this program, and which is not a former label (for example it contains further prose): `#restore` will turn it into a label. | §2.3, §10.7 |
| L20 | ERROR | P | `/` or `?` followed by an invalid direction (`Bad direction`; for `/` repeated every tick). | §2.4, Q14 |
| L21 | WARNING | P | After a `/dir` or `?dir`, the rest of the line starts with anything other than end of line, `/`, `?`, `#`, `'`, `@` (the remainder is shown as text next turn). | §2.4, Q12 |
| L30 | ERROR | P | Bare `#word` (also as the command of `#if`/`#try`/`#take`/`#give`) with no `:`, not a command, not `THEN`, and no **active** label in the program matching by §10.3 (`ERR: Bad command`). Downgrade to WARNING if the program contains `#bind` (code may change) or if only a zapped `'word` exists (works only after `#restore`). | §5 |
| L31 | ERROR | P | Missing or invalid direction after `#go`, `#try`, `#walk`, `#shoot`, `#throwstar`, `#put`, `#if blocked`, or an invalid word after `CW`/`CCW`/`OPP`/`RNDP`. | §6, §3.5 |
| L32 | ERROR | P | `#put` whose direction is statically (0,0): `i`, `idle`, `opp i`, `cw i`, … (`Bad #PUT`). | §4.2 |
| L33 | ERROR | P | Unknown element word in `#put`, `#become`, `#change` (either kind) or `#if any`. This includes a colour followed by a non-element, names with spaces or underscores (`blink_wall`), and nonexistent kinds (`wall`, `text`). | §8.1, §8.3 |
| L34 | WARNING | P | Element word missing after the colour or direction (`#put n`, `#put n red`, `#change gem`, `#become`). It means board edge. Allow suppression for deliberate use. | §8.2, Q10 |
| L35 | ERROR | P | `#give`/`#take` counter word not in `HEALTH AMMO GEMS TORCHES SCORE TIME`. | §9 |
| L36 | ERROR | P | `#give`/`#take` amount missing, 0, negative, or not starting with a digit. | §9 |
| L37 | WARNING | P | Any numeric argument > 32767 (`#give`, `#take`, `#cycle`). Behaviour **UNVERIFIED**. | §1.4 |
| L38 | — | P | The remainder after a `#give`/`#take` amount, after `#try <dir>`, and after `#if <cond>` must be linted **as a command line** with all rules above (it may run). WARNING if it looks like prose (several words, the first not a command or label). | Q2, Q15 |
| L39 | WARNING | P | `#give time` / `#take time`: informational warning that `TIME` counts **elapsed** seconds (give = less time left). | Q3 |
| L40 | ERROR | P | `#char` with missing, 0 or > 255 value. | §4.2, wiki:Char |
| L41 | ERROR | P | `#cycle` with missing or 0 value. | §4.2 |
| L42 | STYLE | P | `#cycle` > 420. | §3.1 |
| L43 | ERROR | P | `#set`, `#clear` or `#if` whose flag word is empty (missing, or starting with a digit or punctuation). | §11, Q34 |
| L44 | WARNING | P | Flag name longer than 20 characters (silently truncated, may collide). | §11 |
| L45 | WARNING | P | `#set`/`#clear` of `NOT`, `ALLIGNED`, `CONTACT`, `BLOCKED`, `ENERGIZED` or `ANY`. | §7.1 |
| L46 | WARNING | P | `#if` on a word that is a near-miss of a condition keyword (`ALIGNED`, `ALIGN`, `ALLIGN`, `ENERGISED`, `ENERGIZE`, `ENERGISE`, `CONTACTS`, `BLOCK`; `ENERGIZE`/`ENERGISE` → `ENERGIZED`: the built-in label is `:energize`, but `OopCheckCondition` only knows `ENERGIZED`). It is tested as a flag. | §7.1, Q24 |
| L47 | WARNING | W | `#if FLAG` where `FLAG` is never `#set` anywhere in the world. Also `#clear FLAG` never set. | §11 |
| L48 | STYLE | W | More than 10 distinct flag names are set in the world (possible slot-10 overwrite at runtime). | §11, Q24 |
| L49 | WARNING | P | `#try` followed by a bare direction word (`N S E W I NORTH … SEEK RND …`) as its else-command. | Q15 |
| L50 | WARNING | P | `#go` (or `#if … go`) with a statically (0,0) direction: freezes forever. `FLOW` gets an informational note (freezes when not walking). | §4.2, Q13 |
| L51 | WARNING | P | `#try i`, `#shoot i`, `#throwstar i`, `#if blocked i`, `#if any player`: constant outcomes. | §6, Q34 |
| L52 | ERROR | P | Colour word + **fixed-colour** element in `#if any` or as the **first** kind of `#change` (can never match): `EMPTY MONITOR PLAYER AMMO TORCH SCROLL DUPLICATOR ENERGIZER STAR BULLET FOREST RICOCHET BEAR RUFFIAN SHARK LION TIGER`. | §8.5, Q6 |
| L53 | WARNING | P | Colour word + fixed-colour element in `#put`, `#become` or the second kind of `#change` (the colour is ignored). | §8.4 |
| L54 | WARNING | P | `#put`/`#become`/`#change` producing an element whose all-zero default stat is surprising: `PLAYER` (clone), `MONITOR` (ordinary keys end play), `PASSAGE` (leads to the title board), `OBJECT` (no code, character 0), `SCROLL` (empty), `BULLET` (P1 = 0, step 0: hits itself and vanishes), `STAR` (P2 = 0 wraps to 255: a long-lived seeking star), and `DUPLICATOR`/`PUSHER`/`TRANSPORTER`/`BLINKWALL` (step 0: inert; the duplicator beeps). Creatures, bombs and centipedes with parameter 0 are normal (STYLE note at most). Not for a `#change` whose second kind has the element of its first (`#change passage cyan passage`): `OopPlaceTile` then only recolours the tile and creates no stat (`OOP.PAS:426-431`). | §8.4, Q5, Q40 |
| L55 | WARNING | P | `#become object` (with or without colour): the object loses its code and character. | Q5, wiki:Become |
| L56 | WARNING | P/B | `#change` whose first kind is `OBJECT`, or any statful kind that may include stats with a lower index than the executor (B). It can remove the executor or shift the stat list. | Q8 |
| L57 | ERROR | P | `#zap restart` / `#restore restart` (any target). | §10.7, Q16 |
| L58 | WARNING | B | `#zap`/`#restore` with a named target, only where the engine bug changes the outcome. Only objects with the name that **hold the label**, active or zapped (`#zap` and `#restore` toggle it at run time), count: `OopFindLabel` skips the others (`goto FindNextStat`, `OOP.PAS:284-295`). (a) Two or more of them have their own code (only the first one is affected; stats bound to one program share it, so zapping the first zaps it for all of them, as written); (b) one of them has a lower stat index than the executor **and** the executor has a label named after the target (active `:` for `#zap`, zapped `'` for `#restore`), which is hit too; (c) for `#restore`, one of them has an exact `'name` line (the inner loop restores it too). A stat whose program opens with `#bind` (see L65) counts with the bound code's name, labels and owner: from its first tick it runs that code and answers to its `@` name (`OOP.PAS:791-799`, `243-251`), so a lower-index stub bound to the named object is the first holder for (b). Never together with L64 (no object has the name). Word it as "the first object named X that has the label". | §10.7, Q16 |
| L59 | STYLE | P | `#restore ALL:/OTHERS:/SELF:x` restores only the first zapped copy per object. | §10.7 |
| L60 | WARNING | P | Untargeted `#restore x` while a later `'x` line is followed by a line starting with a letter or `_` (that copy will not be restored). | §10.7, wiki:Restore |
| L61 | ERROR | P/B | `#bind self`, `#bind all`, `#bind others`; and (B) `#bind <name>` where the executor itself is the lowest-index object named `<name>` (binds to itself: use-after-free). | §4.2 |
| L62 | ERROR | B | `#bind name` with no object on the board whose byte 0 is `@` and whose name word is `name`. Programs cannot gain names at runtime, so it can never succeed. | §4.2, §12 |
| L63 | WARNING | B | `#bind` executed by an object whose program is shared (it is bound, or others bind to it). This frees memory still in use. | Q4, wiki:Bind |
| L64 | WARNING | B | `#send name:x` / `#name:x` / hyperlink with a target name that no object on the board has (silent no-op). | §10.2 |
| L65 | WARNING | P/B | `#send x` (untargeted) or `#self:x` where `x` has no label in the program (silent no-op). (B) A targeted send (`#send name:x`, `#name:x`, `ALL:`, `OTHERS:`) where no object it reaches has the label. A label that exists only zapped does not count as missing when some program on the board `#restore`s it for that object (`ALL:`, `OTHERS:` from another object, the object's name, or the object's own code; same exemption as for the executor's own labels, §16.3). A stat whose program opens with `#bind <name>` (the first instruction, before any label, unconditional; an object whose Cycle is not 0, `GAME.PAS:1572`) holds the bound code's labels from its first tick on (`OOP.PAS:791-799`): its own name reaches only its own code, `ALL:`/`OTHERS:` and the bound code's name reach the bound labels. | §4.2, §10.7 |
| L66 | ERROR | P | A send token (`#send …`, a bare `#…:…`, the argument of `#zap`/`#restore`) longer than 20 characters (truncated). | §10.8 |
| L67 | WARNING | P/B | Object named `ALL`, `OTHERS` or `SELF`. A name containing `:`. An `@` line whose name word is empty (starts with a digit or punctuation). | §12 |
| L68 | STYLE | B | Several objects on a board share a name (sends reach all; `#bind`/`#zap` use the first). | §12 |
| L69 | WARNING | P/B | `#lock` with no `#unlock` on any path before `#end` or end of program (the object goes deaf permanently). Heuristic. A path that runs `#die`, `#become` or `#endgame` (health 0, the game ends: `OOP.PAS:695-696`) first is exempt. A `#give health` later in the same turn undoes `#endgame` (the game ends only when the player's tick finds health ≤ 0, `ELEMENTS.PAS:1340`), so the exemption does not apply then. (B) STYLE when no other program on the board sends to this object (by its name, `ALL` or `OTHERS`; `#send`, `#name:x` or a hyperlink; a stat whose program opens with `#bind` sends what the bound code sends, `OOP.PAS:791-799`, plus what its own lines after a label send, since a send can reach that label before the bind runs) **and** the object has no active label for another engine message the lock blocks: `:energize` (`OopSend(0, 'ALL:ENERGIZE')`, `ELEMENTS.PAS:723`: stat 0 is never the receiver, so the `P2` test at `OOP.PAS:508` applies), `:bombed` (`ELEMENTS.PAS:1282`) or, when it can walk (a `#walk` that is not always (0,0), or a stored step), `:thud` (`ELEMENTS.PAS:944`). The lock then only stops the player's touch and shots from re-triggering it, the deliberate one-shot idiom. With such a handler it stays WARNING and names the handler that can never run again. | §10.4, §10.6 |
| L70 | STYLE | P | `#endgame` followed by further commands in the same turn (they still run). | Q36 |
| L80 | WARNING | P/B | Plain text line > 42 characters (overwrites the frame). Above 50 characters, additionally truncated. A plain line that is certainly the only line of its turn is shown in the message bar instead (`OOP.PAS:850-851`) and is reported only above 50 characters (cut off). "Certainly": some turn shows it, and on every path from every place a turn can start (the top, a label, the step after anything that may end the turn; both ways at every `#if`, `#try` and send that may fall through), no other text line and no blank line after it share the turn. A jump to the object's own label with text pending adds a blank line (§10.1); `#restart`/`RESTART` keep the text pending; after `#bind` the turn may go on in other code. (B) Also not when another object with text `#bind`s to this code. The 33-command limit only splits turns, so it is left out. | §13.3, §13.6 |
| L81 | WARNING | P | Hyperlink display text > 37 characters. `$` text > 43 characters. | §13.3 |
| L82 | ERROR | P | Hyperlink whose target part (before `:`) contains lowercase letters, or hyperlink `!restart;` in lowercase when no `:restart` label exists (both silently do nothing). | §13.4, Q19 |
| L83 | ERROR | P | Hyperlink whose link part (between `!` and `;`) is longer than 20 characters (truncated to its first 20 characters). Exempt the rare case where the target label's 21st character is not a letter or `_`, because the truncated link then still matches it (§10.3). | §13.4 |
| L84 | WARNING | P/B | Hyperlink label not present (untargeted: in the program; targeted: in the target objects, with L65's exemptions for restored zapped labels and opening `#bind`). (B) Also `!OTHERS:x;…` from the only stat on the board besides the player: `OTHERS` then visits no stat at all (`OopIterateStat`, `OOP.PAS:222, 228-236`), so the link does nothing; L65 does not report the `#send` form. `!;text` is exempt. | §13.4 |
| L85 | WARNING | P | Hyperlink label starting with a space or containing characters that no label in the program has literally (only exact text matches). | §13.4 |
| L86 | STYLE | P | `!` line without `;` (shows `!label` itself as the text). | §13.3 |
| L87 | STYLE | P | `!-file;…` help-file links (depend on ZZT's resource file or files on disk). | §13.4 |
| L88 | WARNING | P | A text block (text lines between turn boundaries) that consists of exactly one `!` or `$` line (shown raw in the message bar). | Q23 |
| L89 | STYLE | P | A single text line followed by a blank line in the same turn (window instead of message). | Q22 |
| L90 | WARNING | P | Trailing words after `#end`, `#idle`, `#die`, `#restart`, `#lock`, `#unlock`, `#endgame` and other commands whose remainder is skipped (they are ignored; likely meant as text or comment). | §2.5 |
| L91 | STYLE | P/B | Unreachable lines: after `#end`, `#die`, `#become`, `#restart`, `#go i` or an unconditional self-jump, up to the next entry point. Entry points are `:label` lines **and** `'word` lines that a `#restore word` (in this or any targeting program) can turn into labels. A bare `#label` jump (no `:`) to a label the program has is always a dead end: it lands, or with every copy zapped it is a "Bad command" that stops the object (`OopError`, `OOP.PAS:40-47`, `800-807`). A `#send` or targeted self-jump (`#self:x`, `#all:x`, `#<own name>:x`) is a dead end only when some label it reaches can never be zapped **before the jump runs**. When every such label can be (by this program: no target, `SELF:`, `ALL:` or its own name, and (B) `OTHERS:` when another stat runs the same code (a copy bound in the file, or a stat opening with `#bind` to it): `OTHERS` visits that stat, whose `Data` is this same code (`OOP.PAS:228-236`, `GAME.PAS:261-263`, `OOP.PAS:795-797`); or (B) by another program on the board through its name, `ALL:` or `OTHERS:`, unless that `#zap` comes after `#end`, `#die`, `#become`, `#restart` or `#go i` in its own program with no label and no `'` line between, or between an opening `#bind` and the first entry point of a program that opens with one, which runs the bound code instead, `OOP.PAS:791-799`; its lines after a label still count, since a send can reach that label before the bind runs), the send fails once all copies are zapped and execution falls through: the counted loop (`:loop` several times, then `#zap loop` / `#send loop`; `OOP.PAS:702-710`, `729-732`, `262-301`). This program's own `#zap`s do not count when they lie in the jump's own tail (between it and the next entry point: those lines run only after it fell through, so they cannot make it fall through), in other unreachable lines (computed together, as the largest consistent set: every self-jump starts as a dead end, and one is dropped when a `#zap` outside the lines the remaining dead ends cut off can defeat it, until nothing changes. Until a jump left in the set first falls through, none of those lines has run, so this is sound; it also catches two loops whose only `#zap`s sit in each other's tails, such as a two-state object with `:on` … `#send on` / `#zap off` and `:off` … `#send off` / `#zap on`), or when an unconditional `#restore` of the same word in this object (no target, `SELF:`, `ALL:`) follows with only text, blank lines and labels between, provided no `'` line in the program matches the word, no other `#zap` that reaches this object matches a label the word matches, and the `#zap` has no target or `SELF:` (any target when no other stat runs this code: on shared code `#zap all:` / `others:` zaps a line for each stat that runs it, `OOP.PAS:702-710`). The `#restore` turns back the first zapped line the word matches (`OOP.PAS:712-724`), so only then is that the line the `#zap` just hit and the pair changes nothing; otherwise it may restore a different line and the `#zap` counts. A named `#zap` from another program counts for every object with that name: run again, it reaches the next one once the first has no active copy left (`goto FindNextStat`, `OOP.PAS:284-295`). | §2.2, §10.7 |
| L92 | ERROR | P | Statically more than 1024 text lines in one turn. | §13.1 |
| L95 | ERROR | B | **Scroll** program containing `/`, `?`, `#go`, `#try`, `#become` or `#die` (crash for moves, `#die` and statless `#become`; a statful `#become` is created and immediately removed). | §13.5, Q27 |
| L96 | WARNING | B | Scroll program containing `#idle`, `#shoot`, `#throwstar` (they stop the scroll early), `#walk`, `#cycle`, `#char`, `#lock`, `#bind`, or labels meant for engine messages (never run). | §13.5 |
| L100 | WARNING | P | `#play` note or rest with computed duration 0 (`t3`, `s3`, `t.3`, …): 256-tick note. | §14.2, Q28 |
| L101 | WARNING | P | `#play` computed duration > 255 (wraps; **UNVERIFIED**). | §14.2 |
| L102 | WARNING | P | One `#play` line producing more than 127 notes, rests and drums. | §14.5 |
| L103 | WARNING | P | Consecutive `#play` lines with no turn-ending instruction between them totalling more than 127 notes (later lines dropped). | §14.5, Q28 |
| L104 | WARNING | P | `B#` or `C!` in `#play` (silent; **UNVERIFIED**). | §14.3 |
| L105 | STYLE | P | Digit `3` in `#play` (always a triplet, never a drum). `+` beyond octave 6 or `-` below 1 (no effect). Unrecognised characters (ignored). | §14.1 |
| L110 | WARNING | B | Object stat with `Cycle = 0` (its program never runs). | Q35 |
| L111 | STYLE | B | Object stat with `P2 ≠ 0` in the file (starts locked). | §10.6 |
| L112 | ERROR | B | Board larger than 20 000 bytes when saved (see `01-file-format.md` §4.10). | `GAMEVARS.PAS:149` |
| L113 | WARNING | B | Board with 150 stats (OOP cannot create stats; messages lock the last stat). | Q29, §8.4 |

### 16.3 Things the linter must NOT flag (valid in ZZT 3.2)

* `#if x go n`, `#if x then go n`, `#if x #go n`, `#if x /n`, `#if x label`, `#if x others:label`, `#if a if b cmd`.
* Lower- or mixed-case commands, labels, flags, kinds, directions (`#GiVe GeMs 1`, `:Touch`).
* `#then cmd` (THEN is skipped).
* Chained moves `/n/n?e#shoot s` and a trailing `'comment` after a move.
* `#take gems 5 notenough` (else-command) and `#give gems 1 #x`.
* Labels with trailing digits or punctuation (`:touch2`, `:hit 'note`), when no other label shadows them.
* `@name` with spaces (`@Big Guy`). The lookup name is `BIG`.
* Missing `#end` at the end of a program (end of data halts).
* Labels that exist only in zapped form (`'touch`) in programs that `#restore` them. Likewise a targeted send to a label another object holds zapped, when some program on the board restores it for that object (L65).
* The counted loop: several copies of `:loop`, then `#zap loop` and `#send loop` (or `#self:loop`). The lines after the send run once every copy is zapped (L91). A bare `#loop` is different: with every copy zapped it is a "Bad command" that stops the object (`OopError` sets `DataPos := -1`, `OOP.PAS:40-47`, `800-807`), so the lines after it never run. The `#zap` must be able to run before the send: one written after it, in the lines the send cuts off, never runs, and L91 still reports them.
* A loop in code that several stats run (bound copies, or stats opening with `#bind` to it), ended from another handler by `#zap others:loop`: `OTHERS` reaches a stat that shares the code, so the shared label is zapped and the send falls through (L91).
* `#change passage cyan passage` and other `#change`s to the same element: they only recolour (L54).
* `#send others:x` reaching stats whose program opens with `#bind <the sender's name>`: after their first tick they run the sender's code, labels included (L65).
* `#lock` at the start of a touch handler that ends while locked, when nothing else on the board sends to the object and it has no `:energize`, `:bombed` or (walking) `:thud` handler: a deliberate one-shot (L69 is STYLE then).
* `#send` to `ALL`, `OTHERS`, `SELF` and names. `#all:restart`.
* `!;Cancel` (empty hyperlink).
* Text lines starting with spaces (they are text).
* `#walk i` (stops walking), `/i` and `?i` (waits).
* `#become empty`, `#die` at the end of text, `#put` of statless elements.
* Unknown words inside `#play` (they are ignored and commonly used as separators).

---

## 17. Disagreements, gaps and UNVERIFIED items

### 17.1 Secondary sources versus the source

| Topic | Secondary claim | Source finding | Verdict |
|---|---|---|---|
| `#if` syntax | wiki:If: the command after the condition "does not take a `#` prefix" | Both forms work: an empty word after `#if` re-dispatches on the `#` (`OOP.PAS:602-603`). The forms differ only in retry behaviour for blocked moves (§7.2). | Source wins. The wiki is incomplete. |
| Label digits | wiki:Label: "extra digits at the end of a label are ignored when matching" | Broader: **any** character other than a letter or `_` ends the match (digits, `:`, space, punctuation, high bytes), and the send word itself may contain digits (`#send hit2` matches `:hit23`). | Consistent; source is more general. |
| `#give/#take` parse width | wiki:Take: integer parsing "works in 32 bits" | The source uses `Val(s, OopValue, code)` with `OopValue: integer` (16-bit) and `s: string[20]`. What `Val` does on overflow depends on the Turbo Pascal runtime. | **UNVERIFIED** |
| `#zap` named target | wiki:Zap: only the first matching object is affected | Confirmed, with the mechanism: `OopWord` is overwritten by `OopIterateStat`, which also makes the remaining loop search the executor for a label named after the target (§10.7). | Consistent; source adds a side effect. |
| `#restore` | wiki:Restore: later copies are not restored when the next line starts with a letter | Confirmed (`OopFindString` boundary test after `#13`). | Consistent |
| Drum names | wiki:Play names 0–9 | Names are not in the source. The source gives only frequency tables. | Names are secondary only. |
| Task brief | listed directions "N S E W I IDLE SEEK FLOW RND RNDNE RNDP CW CCW OPP" | The source also has `RNDNS` and the long forms `NORTH SOUTH EAST WEST`. | Source wins. |
| Task brief | listed 27 commands | The source has exactly these 27 commands plus `THEN`. No others exist. | Consistent |

A web page that came up while cross-checking (TCRF "Bugs:ZZT") contained no ZZT-OOP material and was not used.

### 17.2 UNVERIFIED items (derived from the source or Turbo Pascal semantics, not confirmed by an engine run or a second source)

1. Numbers above 32767 in `OopReadValue` (`Val` overflow behaviour).
2. `#play` durations above 255 being taken modulo 256 (`Chr(integer)` without range checking).
3. `B#` / `C!` being silent: depends on Turbo Pascal CRT `Sound(0)`.
4. Exact Hz of table entries at power-of-two boundaries (C of each octave) under TP 6-byte `Real`.
5. Q8 / Q26 (stat-slot shift after removing stats during execution): the mechanism is clear from the source, but the observable outcome depends on the board.
6. Q14 (error message repeating every tick for `#go`/`/` with a bad direction).
7. Q29 (`DisplayMessage` writing `P2` of the last stat when 150 stats exist).
8. Q27 crash details (`RemoveStat(-1)` for scrolls). wiki:ZZT-OOP confirms that some scroll commands crash, without naming them.

---

## 18. Appendix: implementation aids

### 18.1 Highlighter tokenisation (mirror of `OopExecute` dispatch)

```
for each line (split on 0x0D only):
  c = line[0]
  ':'  → LABEL; name = maximal run of [A-Za-z0-9_:] after ':' (display);
         matching identity per §10.3 (letters/_ continue, anything else ends)
  '\'' → COMMENT (may be a zapped label: "'" + name)
  '@'  → NAME if line index 0, else COMMENT-LIKE (ignored)
  '/' or '?' → MOVE: then a direction expression (§6); after it, re-dispatch the rest:
               '/', '?' → MOVE again; '#' → COMMAND; '\'' or '@' → comment; end → done;
               anything else → TEXT (shown next turn; lint L21)
  '#'  → COMMAND: skip spaces; read word (§1.3);
         word empty → re-dispatch the rest of the line from that character;
         'THEN' → skip, read next word;
         command → argument grammar per §4.1 (else-command positions re-enter COMMAND);
         other  → SEND (bare label or target:label)
  '!'  → HYPERLINK: link = line[1..] up to first ';' (first 20 chars only), text after ';'
  '$'  → CENTRED TEXT
  ''   → BLANK
  else → TEXT
#play arguments: tokenise per §14.1 (durations, modifiers, octave, notes+accidental, rests, drums, ignored)
```

### 18.2 Autocomplete vocabularies

* **Commands:** `become bind change char clear cycle die end endgame give go idle if lock play put restart restore send set shoot take throwstar try unlock walk zap` (+ `then`).
* **Directions:** `n north s south e east w west i idle seek flow rnd rndns rndne`. Modifiers: `cw ccw opp rndp`.
* **Conditions:** `not alligned contact blocked energized any`, plus the world's flag names.
* **Colours:** `blue green cyan red purple yellow white`.
* **Kinds:** the OOP words of §8.1 (`empty monitor player ammo torch gem key door scroll passage duplicator bomb energizer star clockwise counter bullet water forest solid normal breakable boulder sliderns sliderew fake invisible blinkwall transporter line ricochet bear ruffian object slime shark spinninggun pusher lion tiger head segment`).
* **Counters:** `health ammo gems torches score time`.
* **Targets:** `all others self` + `@` names of objects on the current board (uppercase in hyperlinks).
* **Labels:** active labels of the program (and of target objects after `name:`), the built-ins `touch shot bombed thud energize`, and `restart`.
* **#play palette:** `t s i q h w . 3 + - c d e f g a b # ! x 0 1 2 4 5 6 7 8 9`.


---

## Verification log

Adversarial fact-check against the local Reconstruction of ZZT source (`reference\reconstruction-of-zzt\SRC\`, byte-identical to the copy the original author used). Every byte value, constant, table row, command name, direction formula, colour value, element name/colour/cycle, text-window coordinate, sound duration and frequency in this document was re-derived from the source. The items below were changed. Everything not listed was confirmed as written. Examples of items confirmed: all 27 command words and their dispatch (`OOP.PAS › OopExecute`); `OopReadWord`/`OopReadValue`/`OopFindString` algorithms; `CW`/`CCW`/`RNDP`/`OPP` formulas (including the swapped `dy, dx` arguments); `RND` probabilities (`GAME.PAS › CalcDirectionRnd`); `SEEK` (`CalcDirectionSeek`); the 54-row element table (names, colours, cycles from `ELEMENTS.PAS › InitElementDefs`); colour values 9..15 (`GAME.PAS › ColorNames`); `OopPlaceTile` and `GetColorForTileMatch`; flag slot rules (`WorldSetFlag`, `WorldGetFlagPosition`); `#put` bounds (`< BOARD_HEIGHT`); `#play` durations, octave limits, drum tables and the computed frequency table (recomputed numerically: all 72 values match); `SoundQueue` 255-byte rule; text-window geometry (`TextWindowInit(5, 3, 50, 18)`, column offsets, 42/37/43-character limits, 15 visible rows, PgUp/PgDn 14); hyperlink `string[20]` truncation; message timer `P2 = ticks div (TickTimeDuration + 1)` = 22 at speed 4; monitor key list.

| # | Section | Was | Now | Source |
|---|---|---|---|---|
| 1 | §0.1 | "The local folder `reference\reconstruction-of-zzt` did not exist" | The folder now exists; the check used it; files are identical to the downloaded copy | local `SRC\` (file compare) |
| 2 | §1.1 | Editor round-trip described only as "splits on `#13`" | Added: `CopyStatDataToTextWindow` reads `DataLen + 1` bytes and only emits a line on `#13`, so an unterminated last line is dropped by ZZT's editor; `TextWindowEdit` adds/removes an empty last line (omission; new Q43) | `GAME.PAS › CopyStatDataToTextWindow` (`for i := 0 to DataLen`); `TXTWIND.PAS › TextWindowEdit` lines 398-399, 511-514 |
| 3 | §2.5, §7.2, §9 | "If nothing follows the condition, nothing happens"; failed `#take` with no else "does nothing" | The empty word re-dispatches the `#13`, which appends an empty line to pending text (omission; new Q41) | `OOP.PAS` lines 602-603 (`goto ReadInstruction`) and 814-816 |
| 4 | §3.4 step 2 | Only a blocked `/dir` can halt via `OopChar = #0` | Also a blocked `#go` whose direction word ends at end-of-data | `OOP.PAS` lines 825-829; `OopReadWord` |
| 5 | §4.2 `#CHANGE` | "using an uninitialised element byte" (both cases) | Bad second kind: `argTile2.Element` uninitialised. Bad first kind: position is already −1, so the second kind parses as the empty word = board edge, and matches of the uninitialised first kind become board edges | `OOP.PAS › OopError` (`DataPos := -1`), `OopParseTile`, lines 757-771 |
| 6 | §4.2 `#ENDGAME` | message "Game over - Press ESCAPE" | exact string `' Game over  -  Press ESCAPE'`, `DisplayMessage(32000, …)`; also `TickTimeDuration := 0`, `SoundBlockQueueing := true` | `ELEMENTS.PAS › ElementPlayerTick` lines 1340-1350 |
| 7 | §4.2 `#SHOOT` | Point-blank damage "plays `SoundQueue(2, #16#1)`" | `BoardShoot` queues `#16#1`, then returns true, so `#shoot` also queues `#48#1#38#1` at the same priority, which replaces it | `GAME.PAS › BoardShoot` lines 1262-1268; `OOP.PAS` lines 645-649; `SOUNDS.PAS › SoundQueue` |
| 8 | §4.2 `#SHOOT`/`#THROWSTAR` | not covered | With 150 stats, `BoardShoot` writes `P1`, `StepX/Y`, `P2 = 100` into the last stat and returns true (omission; Q29 extended) | `GAME.PAS › BoardShoot` lines 1251-1258, `AddStat` |
| 9 | §4.2 `#THROWSTAR` | "like `#shoot` but creates a Star (no sound)" | `#throwstar` queues no sound itself, but `BoardShoot` still queues `#16#1` in the point-blank damage case | `OOP.PAS` lines 650-654; `GAME.PAS › BoardShoot` |
| 10 | §9 pseudo-code | "`GameUpdateSidebar` always, even for unknown counters" | Not called on the failed (else-command) path, because `goto ReadCommand` jumps over it | `OOP.PAS` lines 683-691 |
| 11 | §10.3 table | `: touch` and `:1st` "unreachable by any `#send` word" | Not reachable by name, but an **empty** send word (`#send`, `#send 1st`) searches `#13 ':'` and reaches the first label whose next character is not a letter or `_` (new row; Q42; L12 reworded) | `OOP.PAS › OopFindString`, `OopFindLabel`, `OopReadWord` |
| 12 | §10.4 `TOUCH` | "a duplicator whose **input** side is the player touches the object on its **output** side" | Reversed: player on the **output** side (`X − Step`) triggers the touch proc of the **source** tile (`X + Step`) | `ELEMENTS.PAS › ElementDuplicatorTick` lines 972-975, 981-984 |
| 13 | §12 | Empty `@` name implied untargetable | Objects with an empty name are targetable with an empty target (`#:x`, `#send :x`, `!:x;`) (Q42) | `OOP.PAS › OopFindLabel` (`Copy(sendLabel, 1, 0)`), `OopIterateStat` |
| 14 | §13.4 | `!-file` links "also work in object windows" (only) | Added: inside the loaded help file, choosing a `!label` line sets `Hyperlink`, which is then sent to the executor (`hyperlinkAsSelect = true`); empty file → immediate exit | `OOP.PAS` line 843; `TXTWIND.PAS › TextWindowSelect` lines 300-316 |
| 15 | §13.5, Q27, L95 | Any scroll that is replaced (`#become`, `#die`) causes `RemoveStat(-1)` | Only moves, `#die` and statless `#become` leave no stat at (x, y) → `RemoveStat(-1)`. A statful `#become` creates a stat at (x, y), which `RemoveStat` then removes (no crash, no lasting effect) | `ELEMENTS.PAS › ElementScrollTouch` lines 1036-1039; `OOP.PAS` lines 855-860; `GAME.PAS › GetStatIdAt` |
| 16 | L83 | Over-long hyperlink link part "never matches" | Exempt the case where the label's 21st character is not a letter or `_` (the truncated link still matches) | `TXTWIND.PAS` line 278 (`pointerStr: string[20]`); `OOP.PAS › OopFindString` |
| 17 | Q29 | applied to any message with 150 stats | Applies only when no message timer already exists (an existing one is removed first, freeing a slot) | `GAME.PAS › DisplayMessage` lines 1149-1160 |
| 18 | L91, §16.3 | Any unconditional self-send to an existing label is a dead end | Refined (2026-12-06), after running the official 3.2 worlds through the linter: not when every label it reaches can be zapped before the send runs (counted loop; the send then fails and execution falls through). A zap in the send's own tail or in other unreachable lines, or one undone at once by `#restore`, does not count. The unreachable lines are the largest consistent set (every self-send starts as a dead end; one is dropped when a zap outside the lines the rest cut off can defeat it), so two loops whose only zaps sit in each other's tails are both reported. The code's own `#zap others:` counts when another stat shares the code (bound copy, or one opening with `#bind` to it); another program's `#zap` after its own `#end`, `#die`, `#become`, `#restart` or `#go i` (no label or `'` line between) does not; context P → P/B | `OOP.PAS` lines 702-710 (ZAP), 729-732 (SEND), 487-515 (`OopSend`), 262-301 (`OopFindLabel`), 228-236 (`OopIterateStat`, `OTHERS`), 795-797 (BIND); `GAME.PAS` lines 261-263 (`BoardOpen`, shared `Data`) |
| 19 | L54, §16.3 | `#change` to a surprising statful element always reported | Refined (2026-12-06): not when the second kind's element equals the first kind's (recolour only, no `AddStat`) | `OOP.PAS › OopPlaceTile` lines 426-431 |
| 20 | L65, L84, §16.3 | Targeted sends: reported whenever no reached object has an active label | Refined (2026-12-06): a zapped label restored for that object by some program on the board counts, and a stat opening with `#bind <name>` holds the bound code's labels (an object whose Cycle is not 0: a negative Cycle ticks like its absolute value, since Turbo Pascal's `mod` keeps the sign of the non-negative dividend); context P → P/B | `OOP.PAS` lines 712-724 (RESTORE), 791-799 (BIND); `ELEMENTS.PAS › ElementObjectTick` lines 932-938; `GAME.PAS` line 1572 |
| 21 | L58, Q16, §10.7 | Every `#zap`/`#restore` with a named target; "only the first such object" | Refined (2026-12-06): only when two or more objects with the name and their own code (not bound copies of one program) hold the label, active or zapped, or such a holder precedes the executor and the executor has a label named after the target, or (`#restore`) a holder has an exact `'name` line; never with L64; "the first object with that name that has the label"; context P → B | `OOP.PAS` lines 248 (`OopReadWord` in `OopIterateStat`), 275 (`iStat < statId`), 284-295 (`FindNextStat`), 702-724 |
| 22 | L69 | Only `#unlock`, a self-jump, `#die` and `#become` end the search; always WARNING | Refined (2026-12-06): `#endgame` also ends it (health 0), unless a `#give health` follows in the same turn; STYLE when no other program on the board sends to the object and it has no `:energize`, `:bombed` or (walking) `:thud` handler (then only the player's touch and shots are blocked); context P → P/B | `OOP.PAS` lines 695-696 (ENDGAME), 508 (`OopSend` lock test), 725-726 (LOCK), 631-634 (WALK); `ELEMENTS.PAS` lines 723 (ENERGIZE, statId 0), 944 (THUD), 1282 (BOMBED), 1340 (health test) |
| 23 | L80, §13.6 | Every plain text line over 42 characters reported as overwriting the window frame | Refined (2026-12-07): a line that is certainly the only line of its turn goes to the message bar; it was stored as a `string[50]` window line first, so it is reported only above 50 characters. A self-jump with text pending adds a blank line, `#restart`/`RESTART` keep the text pending, and (B) another object with text that `#bind`s to the code may add lines; context P → P/B | `OOP.PAS` lines 545-546 (`StartParsing`), 289-290 and 699-701 (RESTART), 791-799 (BIND), 814-816 (blank line), 823 (33-command limit), 850-851 (`DisplayMessage`); `TXTWIND.PAS` lines 35, 212 (`TTextWindowLine`, `TextWindowAppend`); `ELEMENTS.PAS` line 67 (bar position) |

Items left as **UNVERIFIED** (unchanged): the eight items in §17.2. They depend on Turbo Pascal runtime behaviour (`Val` overflow, `Chr` of values > 255, CRT `Sound(0)`, 6-byte `Real` rounding) or on engine testing, and cannot be settled from the Pascal source alone.
