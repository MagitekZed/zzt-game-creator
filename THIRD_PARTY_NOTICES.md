# Third-party notices

ZZT Game Creator bundles or derives data from the following works. Each keeps its own license.

## The Reconstruction of ZZT — MIT

- Files: `public/playtest/engine/ZZT.EXE`, `public/playtest/engine/ZZT.DAT`, `public/samples/DEMO.ZZT`, `src/core/__fixtures__/DEMO.ZZT`.
- Engine data and rules encoded in `src/core/` (element table, editor defaults, file format) are derived from its source.
- Source: https://github.com/asiekierka/reconstruction-of-zzt (release v1.0)

```
Copyright (c) 2020 Adrian Siekierka

Based on a reconstruction of code from ZZT,
Copyright 1991 Epic MegaGames, used with permission.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Zeta (HTML5 build 1.2.0) — MIT

- Files: `public/playtest/zeta/*` (except `uzip.min.js`, below).
- Source: https://zeta.asie.pl/ — https://codeberg.org/asie/zeta

```
Copyright (c) 2018-2026 Adrian Siekierka

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## UZIP.js — MIT

- File: `public/playtest/zeta/uzip.min.js` (shipped inside the Zeta web build).
- Copyright (c) 2018 Photopea. MIT License (full text in the file header).

## IBM EGA 8x14 font bitmaps — CC BY-SA 4.0

- Data: the EGA 8x14 glyph bitmaps used by the board renderer, taken from the `oldschool-ega-8x14` arrays of [pcface](https://github.com/susam/pcface) by Susam Pal, which are derived from the [Ultimate Oldschool PC Font Pack](https://int10h.org/oldschool-pc-fonts/) by VileR.
- License: Creative Commons Attribution-ShareAlike 4.0 International, https://creativecommons.org/licenses/by-sa/4.0/. The font data file in this repository is distributed under the same license.

## ZZT

ZZT was created by Tim Sweeney and published by Epic MegaGames in 1991. "ZZT" is used here only to describe compatibility.

## The original ZZT worlds — not included

Town, Caves, Dungeons and Underground City, plus the Tour, are not included. Epic's 1997 licence for ZZT 3.2 allows passing them on only as the complete, unaltered archive, so the editor links to that archive on the [Museum of ZZT](https://museumofzzt.com/file/view/zzt/) instead. Download and unzip it, then open TOWN.ZZT or any of the other worlds here with **File › Open…** (Ctrl+O, or ⌘O on a Mac), or with **Open a .ZZT file…** on the Home screen. (The bundled demo world comes from the Reconstruction of ZZT, above.)
