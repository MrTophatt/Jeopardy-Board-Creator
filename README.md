# Jeopardy Board

A board first Jeopardy editor with markdown clues, media embeds, local board storage, and PIN based live games.

## Abuse protection

- A game is deleted when its host has been gone for 2 hours, or when nothing has happened in it for 12 hours (`server/services/GameRoomStore.js`).
- The server holds up to 100 games and 1 GB of boards and files. One network can start 30 games in 10 minutes and join 150 times a minute, which leaves room for a school on one address (`server/app.js`).
- A game holds up to 100 spectators beside its players.
- IP addresses are only counted in memory, never logged.
- The browser only runs script files from this site, so script hidden in a clue does nothing. The rules are in `server/services/ContentPolicy.js`; a new outside service must be added there, and inline scripts do not work.

The privacy policy describes these rules, so change both together.

## Fair buzzers

Buzz order is based on reaction time, not on whose message reaches the server first:

- Game changes are pushed to every device immediately (`/api/game/<PIN>/events`). If that connection drops, the page polls until it is back.
- Each player's device measures its connection and the server clock, so the Buzz button lights up at the same moment for everyone.
- Each device reports the time from the button lighting up to the press. After the first buzz, the server waits briefly (0.25 to 1.5 seconds, depending on the slowest connected player) before deciding the order.
- Travel time is only credited up to what a player's connection can explain, which limits false claims.

Everyone in a game can see player IDs, so they prove nothing. Each player's browser also gets a secret key, and the server only accepts a buzz, wager or leave request with that key.

The rules are in `server/services/BuzzerRound.js`. Players on a computer can also buzz with the space bar.

## Hosting a game

1. Choose **Host** on a board, or **Host folder** to play every board in a folder one after the other. In the editor, **Host** asks which of the two you want.
2. Players join with the PIN, link, or QR code and wait in a lobby. They cannot see the board yet.
3. Choose **Start game**. The title and each category are introduced, then the board opens. The intro can be skipped or turned off.
4. Open a tile, then choose **Show answer to everyone** and **Back to board**. The tile is marked as played by itself. If neither the buzzers nor the answer were opened, it stays available.
5. **Next board** or **Finish game** is always in the top right corner, and appears in the middle of the screen once every tile has been played.

Each player can win or lose a clue's points once. Choosing the other button first undoes a mistake.

The host panel stays available during the game, so people can join or rejoin at any time. It also has these options:

- **Player limit:** up to 30, so every score fits on the screen. With many players the score cards become small; select one to change its points. When the game is full, new people become spectators if spectators are allowed. Otherwise they cannot join.
- **Late joiners:** they can play or only watch.
- **Spectators:** they cannot buzz, but can open any tile already played on the current board. The host can turn spectators off.
- **People:** make someone a player or spectator, remove them, or remove and block them. A removed person can join again with the PIN. A blocked one cannot, until the host chooses **Unblock**. Blocking works per browser, so another device or a private window gets around it.

Questions are sent to players only when the host opens them.

**Presentation tab:** while hosting, choose **Open presentation tab** in the waiting room, or the easel button beside the PIN during the game. It opens `/<PIN>/present`, a screen for a projector or a call with only the board, the PIN, players and points, the open question, and the answer once you reveal it. It follows the game by itself, and also works on another computer. Double-click it for full screen. A video or sound in a clue is started in that tab.

## Daily Doubles

Use the **Daily Double** switch in the clue editor to place as many as you want. When hosting, choose the tiles marked on the board, a number of random tiles, or none. Changes made during a game apply from the next board.

The player or the host enters the wager. The host can also play the tile as a normal clue.

## Board folders

The boards page shows every folder with its boards inside. Click a board to edit it, and a folder's name to fold or unfold it. Drag with a mouse, or hold and drag on a touch screen:

- Drag boards or folders to change their order.
- Drop a board on another board to make a folder.
- Drop a board into a folder, or drag it out.

The **⋯** menu on each board and folder does the same without dragging. Right-clicking opens it too. Deleting a folder keeps its boards.

In the board editor, click a tile to write its clue. A green check means it is ready, an orange note says whether the question or answer is missing. Drag a category by its name, a row by its points, or either one by a tile: sideways moves the category, up or down moves the row. On a touch screen, hold a name or points for a moment first. The **⋯** button or a right click on a name or points opens a menu to move, insert, or delete. A board has at most 10 rows and 11 categories; larger boards made earlier keep what they have. With the keyboard, use the arrow keys to walk over the tiles and **Alt** with an arrow key to move a whole row or category.

When editing a board in a folder, the tabs above it switch between the folder's boards. Drag the tabs to change the order, or use the **×** on a tab to take that board out of the folder or delete it.

## Accessibility

The accessibility button is at the right end of the top bar. It has text size, high contrast, easy-to-read text, reduced motion, reading clues aloud, and a buzzer signal. The choices are saved in that browser. The same window lists the keyboard shortcuts.

## Writing clues

The toolbar works on the text that was used last. Clues are saved as Markdown, but shown formatted while you write. Typing Markdown (`**bold**`, `# heading`, `- list`) works too, and the signs appear when the cursor is beside them.

- **Picture, Video, Sound:** choose a file, paste an address, or paste or drop files into the text. A YouTube address on its own line becomes a video.
- **Pictures:** select one to change its size and alignment, put text beside it, or move it up or down. Drag its corner for any width. Pictures always fit the screen and keep their proportions.
- **Preview** shows both texts with the colors of the game.
- **Save and next** opens the clue below, then the next category.

Shortcuts: Ctrl+B bold, Ctrl+I italic, Ctrl+K link, Ctrl+Enter save, Ctrl+Shift+Enter save and next.

A board has at most 10 rows and 11 categories. There is no limit on boards. A game holds up to 30 players. The media in one hosted game can be about 32 MB per board and 45 MB in total, because it is sent to the server.

## Page URLs

- `/` opens the home page.
- `/?board=<id>` opens a saved board in the editor.
- `/<PIN>/present` shows a running game on a second screen.
- `/?board=<id>&host=1` opens the selected board as a live host.
- `/?folder=<id>&host=1` opens a whole folder as a live host.
- `/boards` opens the local board library.
- `/legal` shows the terms of use and the privacy policy. Update it when the site starts to store or send anything new.
- `/<PIN>` opens a live game for players. PIN letters are uppercase.

The start menu joins a game by submitting the PIN and name once, saving the player session in this browser, and opening the PIN URL. Refreshing a live page restores its saved session.

## Folder map

- `views/pages/start/`, `boards/`, `editor/`, and `live-game/` contain each page template.
- `views/partials/` contains shared board, modal, toolbar, and layout markup.
- `public/js/pages/` contains page setup and route-specific controllers.
- `public/js/features/` contains board editing, clue play, board library, and live game code.
- `public/js/shared/` contains shared helpers and browser storage services.
- `public/css/pages/` contains page-specific styles.
- `public/css/features/` contains board, clue play, and live game styles.
- `public/css/shared/` contains common colors and layout rules. `buttons.css` styles every button.
- `server/routes/pageRoutes.js` selects an EJS page for each browser URL.
- `server/routes/api/gameRoutes.js` contains the live game API routes.
- `server/services/GameRoom.js` contains the rules for a live game, with `GameSettings.js`, `DailyDoubles.js`, and `BuzzerRound.js` beside it.

Boards stay in the current browser's local storage. Live room state remains in the Node process while the server is running. Players can open the host's game link, which ends in `/<PIN>`, then enter their name to join.