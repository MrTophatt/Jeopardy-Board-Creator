# Jeopardy Board

A board first Jeopardy editor with markdown clues, media embeds, local board storage, and PIN based live games.

## Run locally

```sh
npm install
npm start
```

Open [http://localhost:3001](http://localhost:3001). Express serves the EJS pages and game API. Bootstrap, Bootstrap Icons, Marked, DOMPurify, and EJS are installed from npm.

## Free public deployment on Render

The repository includes a Render Blueprint that deploys this Express app as a free web service. Render gives it a stable `onrender.com` address and managed HTTPS; no router changes or paid custom domain are needed.

1. Put this project in a GitHub or GitLab repository.
2. Create a Render account, choose **New → Blueprint**, and connect the repository. Render reads `render.yaml`, installs dependencies with `npm ci`, and starts the app with `npm start`.
3. After deployment, use the service's `https://…onrender.com` URL as the permanent link.

Free services sleep after 15 minutes without traffic, so the first visit after a quiet period may take longer while Render starts the app. Live game rooms are stored in server memory and are lost whenever the service restarts or sleeps. See Render's [free service limits](https://render.com/docs/free) and [deployment guide](https://render.com/docs/your-first-deploy).

The optional `npm run tunnel:quick` command creates a temporary `trycloudflare.com` link for local demos; it is not needed for the Render deployment.

Boards are saved in each visitor's browser. Active live-game rooms are held in server memory, so they are lost when the app restarts.

## Page URLs

- `/` opens the start menu.
- `/?board=<id>` opens a saved board in the editor.
- `/?board=<id>&host=1` opens the selected board as a live host.
- `/boards` opens the local board library.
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
- `public/css/shared/` contains common colors and layout rules.
- `server/routes/pageRoutes.js` selects an EJS page for each browser URL.
- `server/routes/api/gameRoutes.js` contains the existing live game API routes.

Boards stay in the current browser's local storage. Live room state remains in the Node process while the server is running. Players can open the host's game link, such as `http://localhost:3001/ABC123`, then enter their name to join.