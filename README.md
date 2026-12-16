<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png">
  <img src="docs/hero-light.png" alt="Chess Assistant: the board with the three best moves, and Game Review in Chrome's side panel">
</picture>

<h3 align="center">
  <a href="https://fidoiy.github.io/chess-assistant/">Open the site</a>
  &nbsp;·&nbsp;
  <a href="https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip">Download for Chrome</a>
</h3>

<p align="center">Stockfish 18 runs in your browser. No account, no server.</p>

## What it does

| | |
|:--|:--|
| **Three best moves** | For any position, with the evaluation and each side's chance to win. |
| **Game Review** | Every move rated and explained, with accuracy for both sides and a graph of the game. |
| **Reads any notation** | A Lichess game or study link, PGN, FEN or a plain list of moves. From Chess.com, paste the PGN. |
| **Position setup** | Place the pieces yourself and get the best moves. On the site only. |
| **Phone and desktop** | Light and dark themes. |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/review-dark.png">
  <img src="docs/review-light.png" alt="Game Review: accuracy of both players and the number of best moves, mistakes and blunders">
</picture>

## Install the Chrome extension

The same board in Chrome's side panel, without sound. It needs Chrome 116 or newer and works offline, except for opening Lichess links.

1. **[Download the ZIP](https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip)** and unzip it into a folder you will keep. Chrome runs the extension from there.
2. Open `chrome://extensions` and turn on **Developer mode** in the top right corner.
3. Click **Load unpacked** and choose the unzipped folder, the one with `manifest.json` inside.
4. Click the extension's icon or press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd>.

> [!TIP]
> To update, download the ZIP again, replace the files in the folder and click the reload button on the extension's card.

## Fair play

> [!IMPORTANT]
> This is a tool for analysis and training. Using an engine in a live game against another person breaks the rules of chess sites.

<details>
<summary><b>Run it yourself</b></summary>

<br>

You need [Node.js](https://nodejs.org) 18 or newer.

```
git clone https://github.com/fidoiy/chess-assistant.git
cd chess-assistant
node server.mjs --open
```

On Windows, double-click `start.bat`, or `start-phone.bat` to open the site from a phone on the same Wi-Fi.

| Command | What it does |
|:--|:--|
| `npm run build:extension` | Builds the extension into `dist/extension` |
| `npm test` | Checks the logic |
| `npm run test:e2e` | Checks the site in a browser |
| `npm run test:extension` | Checks the extension in Chromium |
| `node tools/readme-images.mjs` | Retakes the pictures on this page while the site is running |

Before the browser checks and the pictures, run `npm install` and `npx playwright install chromium webkit` once.

</details>

<details>
<summary><b>Licenses</b></summary>

<br>

[Stockfish.js](https://github.com/nmrugg/stockfish.js) is GPLv3, [chess.js](https://github.com/jhlywa/chess.js) is BSD-2-Clause, and the Inter Tight font is under the SIL Open Font License. The sounds are made from [Kenney's](https://www.kenney.nl) CC0 recordings. The chess pieces and rating icons were drawn for this project. If you redistribute the site or the extension, follow the terms of the GPL.

</details>
