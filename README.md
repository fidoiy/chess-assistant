# Chess Assistant

Stockfish 18 shows the three best moves for any position. It runs in your browser: no account, no server.

**Open the site:** https://fidoiy.github.io/chess-assistant/

## Chrome extension

The same board in Chrome's side panel. It needs Chrome 116 or newer and works offline.

**[Download the extension (ZIP)](https://fidoiy.github.io/chess-assistant/chess-assistant-extension.zip)**

1. Unzip the file into a folder you will keep. Chrome runs the extension from there.
2. Open `chrome://extensions` and turn on **Developer mode** in the top right corner.
3. Click **Load unpacked** and choose the unzipped folder, the one with `manifest.json` inside.
4. Click the extension's icon or press `Alt+Shift+C`.

To update, download the ZIP again, replace the files in the folder and click the reload button on the extension's card.

## Run it yourself

You need [Node.js](https://nodejs.org) 18 or newer.

```
git clone https://github.com/fidoiy/chess-assistant.git
cd chess-assistant
node server.mjs --open
```

On Windows, double-click `start.bat`, or `start-phone.bat` to open the site from a phone on the same Wi-Fi.

- `npm run build:extension` builds the extension into `dist/extension`.
- `npm test` checks the logic.
- `npm run test:e2e` and `npm run test:extension` check the site and the extension in a browser. Run `npm install` and `npx playwright install chromium webkit` once first.

## Fair play

This is a tool for analysis and training. Using an engine in a live game against another person breaks the rules of chess sites.

## Licenses

[Stockfish.js](https://github.com/nmrugg/stockfish.js) is GPLv3, [chess.js](https://github.com/jhlywa/chess.js) is BSD-2-Clause, and the Inter Tight font is under the SIL Open Font License. The chess pieces and rating icons were drawn for this project. If you redistribute the site or the extension, follow the terms of the GPL.
