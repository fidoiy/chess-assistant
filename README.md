<picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png"><img src="docs/hero-light.png" alt="Chess Assistant: the board with the three best moves, and Game Review in Chrome's side panel"></picture>

<p align="center">
  <br>
  The three best moves, Game Review and a bot to practice with.<br>
  Free, no account, right in your browser.
  <br><br>
  <a href="https://fidoiy.github.io/chess-assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/open-dark.png"><img src="docs/open-light.png" height="44" alt="Open the site"></picture></a>
  &nbsp;
  <a href="https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/download-dark.png"><img src="docs/download-light.png" height="44" alt="Download for Chrome"></picture></a>
</p>

<br>

> [!WARNING]
> The extension also follows live games. Using it in games against other people is at your own risk.

## Install the extension

1. [Download the ZIP](https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip) and unzip it into a folder you will keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose that folder.

Click the Chess Assistant icon (or press Alt+Shift+C) to open the side panel. It stays with that tab on any site you open in it, and other tabs don't show it.

## Update the extension

When a new version is out, the panel shows a short notice:

1. **Download** the ZIP and unzip it over the old folder.
2. Open the **Extensions page** and press ↻ on Chess Assistant.

Your settings and current game stay.

## Review a game

Paste a Lichess link, PGN, FEN or a list of moves. From Chess.com, paste the PGN.

The report rates every move, from Brilliant and Tricky to Blunder, and shows each side's accuracy, an estimated game rating and grades for the opening, tactics, strategy and endgame.

- **Tricky**: not the engine's best move, but it sets a real problem for the opponent, such as a mate threat, a double attack or a trap. It is not given when the obvious capture solves the problem, or when the game is already decided.
- **Game Rating** estimates how well this game was played from its accuracy. It is not the player's rating.

<br>

<sub>Built with [Stockfish.js](https://github.com/nmrugg/stockfish.js), [chess.js](https://github.com/jhlywa/chess.js), Inter Tight and sounds by [Kenney](https://www.kenney.nl). All rights reserved, see [LICENSE](LICENSE).</sub>
