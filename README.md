<picture><source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png"><img src="docs/hero-light.png" alt="Chess Assistant: the board with the three best moves, and the Game Review summary in Chrome's side panel"></picture>

<p align="center">
  <br>
  <b>The three best moves, Game Review and a bot to practice with.</b><br>
  Free, no account. The engine runs on your computer.
  <br><br>
  <a href="https://fidoiy.github.io/chess-assistant/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/open-dark.png"><img src="docs/open-light.png" height="44" alt="Open the site"></picture></a>
  &nbsp;
  <a href="https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/download-dark.png"><img src="docs/download-light.png" height="44" alt="Download for Chrome"></picture></a>
</p>

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/features-dark.png"><img src="docs/features-light.png" alt="Three best moves shown as arrows; the Game Review summary with accuracy, Game Rating and Advanced Stats; the bot explaining a move"></picture>

> [!WARNING]
> The extension also follows live games. Using it in games against other people is at your own risk.

## Install the extension

1. [Download the ZIP](https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip) and unzip it into a folder you will keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose that folder.

Click the Chess Assistant icon or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> to open the side panel. It stays with that tab on any site you open in it, and other tabs don't show it.

**Updating.** When a new version is out, the panel says so. Download the ZIP, unzip it over the old folder, then press ↻ on Chess Assistant in `chrome://extensions`. Your settings and current game stay.

## Practice with a bot

On the site, press **Practice**, pick everything in one form and press **Start**: Play or Learn, the level, your side and a timer (off, 3+2, 5 or 10 minutes). In Learn the bot explains your moves. With a timer, the clock keeps running in other tabs, warns you under 20 seconds, and running out of time loses the game, or draws it when the opponent can't mate.

While the clock runs, **First move**, **Previous move** and **Next move** only show earlier positions; the board returns to the game after the bot's move. Without a timer, **Previous move** takes your move back.

To plan ahead, drag with the right mouse button to draw arrows, or right-click a square to mark it. A left click on the board clears them.

## Review a game

Paste a Lichess link, PGN, FEN or a list of moves. From Chess.com, paste the PGN. Every move gets a rating, from Brilliant to Blunder, and the summary shows each side's accuracy, Game Rating and Advanced Stats.

- **Tricky**: not the engine's best move, but it sets a real problem for the opponent, such as a mate threat, a double attack or a trap. It is not given when the obvious capture solves the problem, or when the game is already decided.
- **Game rating**: how well this game was played, estimated from accuracy. It is not the player’s rating.
- **Advanced Stats**: a grade and rating for the opening, tactics, strategy and endgame.

<br>

<sub>Built with [Stockfish.js](https://github.com/nmrugg/stockfish.js), [chess.js](https://github.com/jhlywa/chess.js), Inter Tight and sounds by [Kenney](https://www.kenney.nl). All rights reserved, see [LICENSE](LICENSE).</sub>
