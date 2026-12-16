<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png">
  <img src="docs/hero-light.png" alt="Chess Assistant: the board with the three best moves, and Game Review in Chrome's side panel">
</picture>

<p align="center">
  <br>
  <a href="https://fidoiy.github.io/chess-assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/open-dark.png"><img src="docs/open-light.png" height="48" alt="Open the site"></picture></a>
  &nbsp;
  <a href="https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/download-dark.png"><img src="docs/download-light.png" height="48" alt="Download for Chrome"></picture></a>
</p>

<p align="center">Stockfish 18 runs right in your browser. No account needed.</p>

<table>
  <tr>
    <td width="33%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/moves-dark.png"><img src="docs/moves-light.png" alt="Three best moves with their evaluation"></picture>
      <p><b>Three best moves</b><br>For any position, with the evaluation and each side's chance to win.</p>
    </td>
    <td width="33%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/coach-dark.png"><img src="docs/coach-light.png" alt="A move rated and explained"></picture>
      <p><b>Every move explained</b><br>What was good, what was a mistake and which move was stronger.</p>
    </td>
    <td width="33%" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="docs/load-dark.png"><img src="docs/load-light.png" alt="A pasted game, ready for review"></picture>
      <p><b>Paste any game</b><br>A Lichess link, PGN, FEN or a list of moves. From Chess.com, paste the PGN.</p>
    </td>
  </tr>
</table>

## Game Review

Accuracy for both players, a graph of the game and a count of the best moves, mistakes and blunders.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/review-dark.png">
  <img src="docs/review-light.png" alt="Game Review: accuracy of both players and the number of best moves, mistakes and blunders">
</picture>

## Install the Chrome extension

The same board in Chrome's side panel. It needs Chrome 116 or newer and works offline, except for opening Lichess links.

The panel follows the board of the open tab on Lichess analysis and study pages, and on Chess.com analysis pages and games against the computer. It does not read games against other people.

1. **[Download the ZIP](https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip)** and unzip it into a folder you will keep. Chrome runs the extension from there.
2. Open `chrome://extensions` and turn on **Developer mode** in the top right corner.
3. Click **Load unpacked** and choose the unzipped folder, the one with `manifest.json` inside.
4. Click the extension's icon or press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd>.

> [!TIP]
> To update, download the ZIP again, replace the files in the folder and click the reload button on the extension's card.

> [!IMPORTANT]
> Chess Assistant is for analysis and training. Using an engine in a live game against another person breaks the rules of chess sites.

## License

© 2026 fidoiy. All rights reserved. You are welcome to use the site and the extension. Copying, changing, hosting or selling the project needs permission: see [LICENSE](LICENSE).

<sub>Third-party parts keep their own licenses: [Stockfish.js](https://github.com/nmrugg/stockfish.js) (GPLv3), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), Inter Tight (SIL Open Font License) and sounds by [Kenney](https://www.kenney.nl) (CC0).</sub>
