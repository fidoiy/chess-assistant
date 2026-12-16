<picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png"><img src="docs/hero-light.png" alt="Chess Assistant: the board with the three best moves, and Game Review in Chrome's side panel"></picture>

<p align="center">
  <br>
  <a href="https://fidoiy.github.io/chess-assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/open-dark.png"><img src="docs/open-light.png" height="44" alt="Open the site"></picture></a>
  &nbsp;
  <a href="https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/download-dark.png"><img src="docs/download-light.png" height="44" alt="Download for Chrome"></picture></a>
  <br><br>
  Stockfish 18 runs right in your browser. No account needed.
</p>

<table>
  <tr>
    <td width="33%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/moves-dark.png"><img src="docs/moves-light.png" alt="Three best moves with their evaluation"></picture><br><b>Best moves</b><br>The three strongest moves in any position.</td>
    <td width="33%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/coach-dark.png"><img src="docs/coach-light.png" alt="A move rated and explained"></picture><br><b>Game Review</b><br>Accuracy and a comment on every move.</td>
    <td width="33%" valign="top"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/bot-dark.png"><img src="docs/bot-light.png" alt="A bot that explains your moves"></picture><br><b>Practice</b><br>Play a bot, with comments on your moves or without help.</td>
  </tr>
</table>

**Review any game:** paste a Lichess link, PGN, FEN or a list of moves. From Chess.com, paste the PGN.

## Chrome extension

Best moves and Game Review in Chrome's side panel, next to the board you have open on Lichess or Chess.com.

1. [Download the ZIP](https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip) and unzip it into a folder you will keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose that folder.
4. Open the panel with the extension's icon or <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd>.

<details>
<summary>Good to know</summary>

- Needs Chrome 116 or newer. Works offline, except for opening Lichess links.
- Follows analysis pages, Lichess studies, Chess.com games against the computer, and live games. Using it in games against other people is at your own risk.
- Shows moves only for your side.
- To update, replace the files in the folder with a new ZIP and click reload on the extension's card.

</details>

<sub>All rights reserved, see [LICENSE](LICENSE). Third-party parts: [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPLv3), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), Inter Tight (OFL), sounds by [Kenney](https://www.kenney.nl) (CC0).</sub>
