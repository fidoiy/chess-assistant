# Chess Assistant

Set up any position or play a game, and Stockfish 18 shows the three best moves. The engine runs in your browser: no account, no paid API, and no internet connection needed once you have the files.

**Try it online:** https://fidoiy.github.io/chess-assistant/

## Features

- **Three best moves** for the side to move, with evaluations. Each move is drawn on the board along the path the piece takes.
- **Move ratings** from Brilliant to Blunder, including Book, Forced, Miss and Missed win.
- **Position editor**: place pieces by tapping or dragging, or paste a FEN.
- **Game history** with back, forward and restart. Your game is saved in the browser.
- Light and dark themes, and a layout for phones.

## Getting started

You need [Node.js](https://nodejs.org) 18 or newer. There is nothing to install or build.

```
git clone https://github.com/fidoiy/chess-assistant.git
cd chess-assistant
node server.mjs --open
```

On Windows you can double-click a file instead:

- `start.bat` starts the site and opens it in your browser.
- `start-phone.bat` also prints an address you can open from a phone on the same Wi-Fi network. Windows may ask you to allow network access.

The `public` folder is a static site, so you can also upload it to any static host.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `1` `2` `3` | Play the suggested move |
| `←` `→` | Step through the game |
| `Home` | Go to the start |
| `Tab`, arrow keys, `Enter` | Move around the board and play |

## Tests

`npm test` checks the rules, position validation, move ratings and the real Stockfish engine. It needs nothing but Node.js.

`npm run test:e2e` opens the site in Chromium and WebKit (the Safari engine) at phone and desktop sizes, and checks play, the position editor, themes and layout. Install the test browsers once first:

```
npm install
npx playwright install chromium webkit
```

## Fair play

This is a tool for analysis and training. Using an engine during a live game against another person breaks the rules of chess sites, unless your opponent has agreed to it.

## Licenses

- [Stockfish.js](https://github.com/nmrugg/stockfish.js) 18.0.5: GPLv3, see `public/vendor/STOCKFISH-LICENSE.txt`
- [chess.js](https://github.com/jhlywa/chess.js) 1.4.0: BSD-2-Clause, see `public/vendor/CHESSJS-LICENSE.txt`
- Inter Tight font: SIL Open Font License, see `public/fonts/OFL.txt`
- The chess pieces and rating icons were drawn for this project.

If you redistribute the site, follow the terms of the GPL.
