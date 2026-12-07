# ZZT Game Creator

A modern, browser-based world editor for the original **ZZT 3.2** engine.

Worlds you make here are saved as standard `.ZZT` files and played by the real ZZT engine, so gameplay is exactly the same as in ZZT. The modern parts are in the editor: undo/redo, selections and copy/paste, a ZZT-OOP code editor with highlighting and linting, limit meters, board-link overviews, and one-click playtesting in the browser.

> Status: early development.

## Example game

*Inkwell: The Unfinished Map* is a complete 14-board adventure made with this editor, with a story that has a beginning, a middle and an end. It ships with the app: choose **Play Inkwell** on the Home screen, or **Open Inkwell in the editor** to see how each board and ZZT-OOP program is built. The world is generated from source in [`src/examples/inkwell`](src/examples/inkwell) with the editor's own core, and a test keeps the shipped `public/samples/INKWELL.ZZT` byte-identical to it.

## Credits

ZZT was created by Tim Sweeney (Epic MegaGames, 1991). Engine behaviour is checked against
[The Reconstruction of ZZT](https://github.com/asiekierka/reconstruction-of-zzt) by Adrian Siekierka (MIT License, used with permission of Epic MegaGames).

The original ZZT worlds (Town, Caves, Dungeons, Underground City and the Tour) are not included: Epic's 1997 licence allows passing them on only as the complete, unaltered archive. The Home screen links to it on the [Museum of ZZT](https://museumofzzt.com/file/view/zzt/) instead; unzip it and open the `.ZZT` files in the editor. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
