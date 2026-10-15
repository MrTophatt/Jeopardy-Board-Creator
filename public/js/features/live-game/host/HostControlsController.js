import { Board } from '../../board-editor/models/Board.js';
import { HistoryManager } from '../../../shared/services/HistoryManager.js';

// Keep host tools in one place.
class HostControlsController {
  constructor(app) {
    this.app = app;
  }

  renderLiveScoreboard(state = {}) {
    const app = this.app;
    const scoreboard = document.querySelector('#live-scoreboard');
    const status = document.querySelector('#live-scoreboard-status');
    const playerList = document.querySelector('#live-scoreboard-list');
    const workspace = document.querySelector('#board-workspace');
    const isHost = Boolean(app.hostGame);
    const isInSession = isHost || Boolean(app.playerGame);

    if (!isInSession) {
      scoreboard.classList.add('d-none');
      scoreboard.classList.remove('is-empty');
      workspace.classList.remove('has-live-scoreboard');
      status.textContent = '';
      playerList.replaceChildren();
      return;
    }

    scoreboard.classList.remove('d-none');
    workspace.classList.add('has-live-scoreboard');
    const players = Array.isArray(state.players) ? state.players : [];
    playerList.style.setProperty('--player-count', Math.max(players.length, 1));
    scoreboard.classList.toggle('is-empty', players.length === 0);
    status.textContent = players.length
      ? `${players.length} ${players.length === 1 ? 'player' : 'players'}`
      : 'Waiting for players to join';

    const playerIds = new Set(players.map(player => player.id));
    Array.from(playerList.children).forEach(card => {
      if (!playerIds.has(card.dataset.playerId)) {
        card.remove();
      }
    });

    players.forEach(player => {
      let card = Array.from(playerList.children).find(item => {
        return item.dataset.playerId === player.id;
      });

      if (!card) {
        card = app.createLiveScoreCard(player, isHost);
      }

      card.querySelector('.live-score-name').textContent = player.name;
      card.querySelector('.live-score-total').textContent = `${player.score} pts`;
      playerList.append(card);
    });
  }

  createLiveScoreCard(player, isHost) {
    const app = this.app;
    const card = document.createElement('article');
    card.className = 'card live-score-card h-100';
    card.dataset.playerId = player.id;

    const cardBody = document.createElement('div');
    cardBody.className = 'card-body d-flex flex-column align-items-center justify-content-center gap-1 p-2';

    const identity = document.createElement('div');
    identity.className = 'live-score-identity d-flex flex-column align-items-center gap-1 text-center';

    const name = document.createElement('span');
    name.className = 'live-score-name';
    name.textContent = player.name;

    const total = document.createElement('strong');
    total.className = 'live-score-total';
    total.textContent = `${player.score} pts`;
    identity.append(name, total);
    cardBody.append(identity);

    if (isHost) {
      const editor = document.createElement('div');
      editor.className = 'live-score-editor input-group input-group-sm';

      const scoreInput = document.createElement('input');
      scoreInput.className = 'form-control form-control-sm live-score-input';
      scoreInput.type = 'number';
      scoreInput.step = '1';
      scoreInput.min = '0';
      scoreInput.required = true;
      scoreInput.value = '100';
      scoreInput.setAttribute('aria-label', `Points to add or subtract for ${player.name}`);
      scoreInput.addEventListener('input', () => {
        scoreInput.setCustomValidity('');
      });

      const subtractButton = app.createScoreAdjustmentButton(
        'bi-dash-lg',
        `Subtract points from ${player.name}`,
        () => app.adjustLivePlayerScore(player.id, player.name, scoreInput, -1)
      );
      const addButton = app.createScoreAdjustmentButton(
        'bi-plus-lg',
        `Add points to ${player.name}`,
        () => app.adjustLivePlayerScore(player.id, player.name, scoreInput, 1)
      );

      editor.append(subtractButton, scoreInput, addButton);
      cardBody.append(editor);
    }

    card.append(cardBody);
    return card;
  }

  createScoreAdjustmentButton(iconName, label, onClick) {
    const app = this.app;
    const button = document.createElement('button');
    button.className = 'btn btn-outline-secondary btn-sm';
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<i class="bi ${iconName}" aria-hidden="true"></i>`;
    button.addEventListener('click', onClick);
    return button;
  }

  async adjustLivePlayerScore(playerId, playerName, input, direction) {
    const app = this.app;
    const rawAmount = input.value.trim();
    const amount = Number(rawAmount);

    if (!rawAmount || !Number.isSafeInteger(amount) || amount < 0) {
      input.setCustomValidity('Enter a whole-number amount of zero or more.');
      input.reportValidity();
      return;
    }

    if (amount === 0) {
      return;
    }

    const delta = direction * amount;
    const state = await app.hostAction('adjust-score', { playerId, delta });
    if (!state) {
      return;
    }

    const sign = delta > 0 ? '+' : '-';
    app.showToast(`${playerName}'s score changed by ${sign}${amount}.`);
  }

  async hostAction(action, details = {}) {
    const app = this.app;
    if (!app.hostGame) {
      return null;
    }

    try {
      return await app.sessions.action(action, details);
    } catch (error) {
      app.showToast(error.message);
      return null;
    }
  }

  async startHosting() {
    const app = this.app;
    if (app.hostGame) {
      app.openHostControls();
      return;
    }

    if (app.playerGame) {
      app.showToast('Leave the joined game before hosting a game.');
      return;
    }

    try {
      const sessionBoard = await app.mediaAssets.inlineBoardMedia(app.board.toJSON(), {
        maxBytes: 32 * 1024 * 1024
      });
      const result = await app.sessions.hostBoard(sessionBoard);
      app.setGameUrl(result.pin);
      app.updateEditorControls();
      document.querySelector('#live-bar').classList.remove('d-none');
      document.querySelector('#live-pin').textContent = result.pin;
      app.renderBoard();
      app.updateHostControls(result.state);
      document.querySelector('#live-label').textContent = 'Live game';
      document.querySelector('#open-host-controls').classList.remove('d-none');
      document.querySelector('#live-leave-game').classList.add('d-none');
      app.openHostControls();
    } catch (error) {
      app.showToast(error.message);
    }
  }

  openHostPage() {
    const app = this.app;
    if (app.hostGame || app.playerGame || !app.activeBoardId) {
      return;
    }

    app.saveBoard();
    const query = new URLSearchParams({
      board: app.activeBoardId,
      host: '1'
    });
    window.location.assign(`/?${query.toString()}`);
  }

  openHostControls() {
    const app = this.app;
    if (!app.hostGame) {
      return;
    }

    document.querySelector('#host-pin').textContent = app.hostGame.pin;
    document.querySelector('#host-join-url-text').textContent = `${window.location.origin}/${app.hostGame.pin}`;
    app.updateHostControls(app.hostGame.state);
    app.hostModal.show();
  }

  updateHostControls(state) {
    const app = this.app;
    if (!state) {
      return;
    }

    const players = state.players || [];
    const count = players.length;
    document.querySelector('#host-player-count').textContent = count
      ? `${count} ${count === 1 ? 'player' : 'players'} joined`
      : 'Waiting for players';
    document.querySelector('#host-player-list').innerHTML = players.map(player => `
      <div class="host-player-row list-group-item d-flex align-items-center justify-content-between">
        <span>${app.escapeHtml(player.name)}</span>
        <strong>${player.score} pts</strong>
      </div>
    `).join('');
  }

  receiveHostState(state, action) {
    const app = this.app;
    if (action === 'restore') {
      app.showEditorScreen();
      app.setGameUrl(app.hostGame.pin);
      app.board = Board.fromJSON(state.board);
      app.history = new HistoryManager(app.board.toJSON());
      document.querySelector('#board-title').value = app.board.title;
      app.saveBoard();
      document.querySelector('#live-bar').classList.remove('d-none');
      document.querySelector('#live-pin').textContent = app.hostGame.pin;
      document.querySelector('#live-label').textContent = 'Live game';
      document.querySelector('#open-host-controls').classList.remove('d-none');
      document.querySelector('#live-leave-game').classList.add('d-none');
      app.updateEditorControls();
    }

    app.updateHostControls(state);
    app.updateHostPlayState(state);
    if (action !== 'sync') {
      app.renderBoard();
    }

    if (action === 'restore') {
      if (state.selected) {
        const categoryId = categoryIdFrom(state.selected);
        const rowIndex = rowIndexFrom(state.selected);
        const categoryExists = app.board.categories.some(category => category.id === categoryId);
        if (categoryExists && Number.isInteger(rowIndex)) {
          app.openPlayClue(categoryId, rowIndex, 'host');
          return;
        }
      }

      app.openHostControls();
    }
  }

  async copyGameLink() {
    const app = this.app;
    if (!app.hostGame) {
      return;
    }

    const gameUrl = `${window.location.origin}/${app.hostGame.pin}`;
    await app.copyTextToClipboard(gameUrl, 'Game link copied.');
  }

  async copyTextToClipboard(value, successMessage) {
    const app = this.app;
    try {
      await navigator.clipboard.writeText(value);
      app.showToast(successMessage);
    } catch (error) {
      app.showToast(value);
    }
  }

  async endGame() {
    const app = this.app;
    if (!app.hostGame) {
      return;
    }

    try {
      await app.sessions.endHostGame();
    } catch (error) {
      app.showToast(error.message);
      return;
    }

    document.querySelector('#live-bar').classList.add('d-none');
    app.hostModal.hide();
    window.location.assign('/boards');
  }
}

export { HostControlsController };