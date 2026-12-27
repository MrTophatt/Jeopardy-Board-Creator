import { Board } from '../../board-editor/models/Board.js';
import { HistoryManager } from '../../../shared/services/HistoryManager.js';
import { categoryIdFrom, rowIndexFrom } from '../../../shared/clueIds.js';
import { askToChoose } from '../../../shared/ui/askToChoose.js';
import { HostSettingsForm } from './HostSettingsForm.js';

// Keep host tools in one place.
class HostControlsController {
  constructor(app) {
    this.app = app;
    this.settings = new HostSettingsForm(settings => app.hostAction('settings', { settings }));
    const on = (selector, handler) => document.querySelector(selector).addEventListener('click', handler);
    on('#host-player-list', event => this.handlePersonClick(event));
    window.addEventListener('resize', () => this.fitScoreboard());
    on('#start-game', () => this.startGame());
    on('#host-finish-game', () => this.finishGame());
    document.querySelectorAll('[data-advance]').forEach(button => button.addEventListener('click', () => this.advance()));
    document.querySelector('#host-modal').addEventListener('hide.bs.modal', event => {
      if (app.hostGame?.state.phase === 'lobby') event.preventDefault();
    });
  }

  async startGame() {
    const app = this.app;
    const { state } = app.hostGame;
    if (!state.players.length && !window.confirm('Nobody has joined yet. Start anyway?')) return;
    if (await app.hostAction('start')) app.hostModal.hide();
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

    players.forEach((player, index) => {
      let card = Array.from(playerList.children).find(item => {
        return item.dataset.playerId === player.id;
      });

      if (!card) {
        card = app.createLiveScoreCard(player, isHost);
      }

      card.querySelector('.live-score-position').textContent = String(index + 1);
      card.querySelector('.live-score-name').textContent = player.name;
      card.title = player.name;
      card.querySelector('.live-score-total').textContent = `${player.score} pts`;
      // Moving a card that is already in place would close the keyboard while typing.
      if (playerList.children[index] !== card) {
        playerList.insertBefore(card, playerList.children[index] || null);
      }
    });
    this.fitScoreboard();
  }

  // Full cards while they fit in one row, small ones after that. The box with the PIN keeps its own space.
  fitScoreboard() {
    const scoreboard = document.querySelector('#live-scoreboard');
    const count = document.querySelector('#live-scoreboard-list').children.length;
    const bar = document.querySelector('#live-bar').offsetWidth + 30;
    const needed = count * 170;
    scoreboard.style.setProperty('--bar-space', `${bar}px`);
    scoreboard.classList.toggle('is-wide', needed > window.innerWidth - bar * 2 - 40);
    scoreboard.classList.toggle('is-crowded', needed > window.innerWidth - bar - 40);
  }

  createLiveScoreCard(player, isHost) {
    const app = this.app;
    const card = document.createElement('li');
    card.className = 'card live-score-card h-100';
    card.dataset.playerId = player.id;

    const cardBody = document.createElement('div');
    cardBody.className = 'card-body d-flex flex-column align-items-center justify-content-center gap-1 p-2';

    const identity = document.createElement('div');
    identity.className = 'live-score-identity d-flex flex-column align-items-center gap-1 text-center';

    const position = document.createElement('span');
    position.className = 'live-score-position';
    position.setAttribute('aria-hidden', 'true');

    const name = document.createElement('span');
    name.className = 'live-score-name';
    name.textContent = player.name;

    const total = document.createElement('strong');
    total.className = 'live-score-total';
    total.textContent = `${player.score} pts`;
    identity.append(position, name, total);
    cardBody.append(identity);

    if (isHost) {
      // A small card opens its controls when it has the focus.
      card.tabIndex = 0;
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

      const kickButton = app.createScoreAdjustmentButton(
        'bi-person-x',
        `Remove ${player.name} from the game`,
        () => this.kick(player.id, player.name)
      );
      kickButton.className = 'btn btn-danger live-score-kick';

      editor.append(subtractButton, scoreInput, addButton);
      cardBody.append(editor);
      card.append(kickButton);
    }

    card.append(cardBody);
    return card;
  }

  createScoreAdjustmentButton(iconName, label, onClick) {
    const app = this.app;
    const button = document.createElement('button');
    button.className = 'btn btn-secondary';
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

  // Hosts one board, or several that are played one after the other.
  async startHosting(boards = [this.app.board.toJSON()]) {
    const app = this.app;
    if (this.isStarting) {
      return;
    }
    if (app.hostGame) {
      app.openHostControls();
      return;
    }

    if (app.playerGame) {
      app.showToast('Leave the joined game before hosting a game.');
      return;
    }

    this.isStarting = true;
    try {
      const ready = [];
      for (const board of boards) {
        ready.push(await app.mediaAssets.inlineBoardMedia(board, { maxBytes: 32 * 1024 * 1024 }));
      }
      if (JSON.stringify(ready).length > 45 * 1024 * 1024) {
        throw new Error('The combined media is too large to host in one game. Host fewer boards at a time.');
      }
      const result = await app.sessions.hostBoards(ready, this.settings.saved());
      app.setGameUrl(result.pin);
      this.showHostBar(result.pin);
      app.receiveHostState(result.state, 'start-hosting');
      app.openHostControls();
    } catch (error) {
      app.showToast(error.message);
    } finally {
      this.isStarting = false;
    }
  }

  showHostBar(pin) {
    this.app.updateEditorControls();
    document.querySelector('#live-bar').classList.remove('d-none');
    document.querySelector('#live-pin').textContent = pin;
    document.querySelector('#live-label').textContent = 'Live game';
    document.querySelector('#open-host-controls').classList.remove('d-none');
    document.querySelectorAll('[data-present]').forEach(link => {
      link.href = `/${pin}/present`;
      link.classList.remove('d-none');
    });
    document.querySelector('#live-leave-game').classList.add('d-none');
  }

  // One button for both: in a folder it asks what to host.
  async openHostPage() {
    const app = this.app;
    if (app.hostGame || app.playerGame || !app.activeBoardId) {
      return;
    }

    const { folder } = app.folderTabs;
    let hostsFolder = false;
    if (folder?.boardIds.length > 1) {
      const choice = await askToChoose({
        title: 'What do you want to host?',
        text: 'Boards in a folder are played one after the other, and scores carry over.',
        choices: [
          { label: `Only “${app.board.title.trim() || 'Untitled board'}”`, value: 'board', icon: 'bi-grid-3x3-gap', className: 'btn-secondary' },
          { label: `All ${folder.boardIds.length} boards in “${folder.name}”`, value: 'folder', icon: 'bi-folder-fill', className: 'btn-secondary' }
        ]
      });
      if (!choice) return;
      hostsFolder = choice === 'folder';
    }

    app.saveBoard();
    const query = new URLSearchParams(hostsFolder ? { folder: folder.id, host: '1' } : { board: app.activeBoardId, host: '1' });
    window.location.assign(`/?${query.toString()}`);
  }

  openHostControls() {
    const app = this.app;
    if (!app.hostGame) {
      return;
    }

    document.querySelector('#host-pin').textContent = app.hostGame.pin;
    const joinUrl = `${window.location.origin}/${app.hostGame.pin}`;
    document.querySelector('#host-join-url-text').textContent = joinUrl;
    const qrFigure = document.querySelector('#host-join-qr');
    const qrImage = document.querySelector('#host-join-qr-image');
    const qrSource = `/api/join-qr?url=${encodeURIComponent(joinUrl)}`;
    if (qrImage.getAttribute('src') !== qrSource) {
      qrFigure.hidden = true;
      qrImage.onload = () => { qrFigure.hidden = false; };
      qrImage.onerror = () => { qrFigure.hidden = true; };
      qrImage.src = qrSource;
    }
    app.updateHostControls(app.hostGame.state);
    app.hostModal.show();
  }

  updateHostControls(state) {
    if (!state) {
      return;
    }

    const isLobby = state.phase === 'lobby';
    const modal = document.querySelector('#host-modal');
    modal.classList.toggle('is-lobby', isLobby);
    modal.querySelector('.modal-dialog').classList.toggle('modal-fullscreen', isLobby);
    document.querySelector('#host-modal-title').textContent = isLobby ? 'Waiting room' : 'Host game';
    document.querySelector('#start-game').classList.toggle('d-none', !isLobby);
    document.querySelector('#host-done').classList.toggle('d-none', isLobby);
    modal.querySelector('.btn-close').classList.toggle('d-none', isLobby);
    document.querySelector('#host-game-actions').classList.toggle('d-none', isLobby);
    const hasNext = state.boardNumber < state.boardCount;
    // On the last board the button in the corner of the screen already does this.
    document.querySelector('#host-finish-game').classList.toggle('d-none', !hasNext || state.phase !== 'board');
    this.settings.show(state);
    this.renderPeople(state);
    this.updateAdvanceButton(state);
  }

  renderPeople(state) {
    const { players, spectators, settings } = state;
    const limit = ` of ${settings.playerLimit}`;
    document.querySelector('#host-player-count').textContent = players.length || limit
      ? `${players.length}${limit} ${players.length === 1 && !limit ? 'player' : 'players'}`
      : 'Waiting for players';

    const list = document.querySelector('#host-player-list');
    const row = (person, role) => {
      const name = this.app.escapeHtml(person.name);
      const move = role === 'player'
        ? (settings.allowSpectators ? `<button class="btn btn-secondary" type="button" data-person-role="spectator" aria-label="Make ${name} a spectator">Make spectator</button>` : '')
        : `<button class="btn btn-secondary" type="button" data-person-role="player" aria-label="Make ${name} a player">Make player</button>`;
      return `
        <li class="host-person" data-person="${person.id}" data-name="${name}">
          <span class="host-person-name">${name}</span>
          ${role === 'player' ? `<strong>${person.score} pts</strong>` : ''}
          ${move}
          <button class="btn btn-danger" type="button" data-person-kick aria-label="Remove ${name}"><i class="bi bi-person-x" aria-hidden="true"></i> Remove</button>
        </li>`;
    };
    const blockedRow = person => {
      const name = this.app.escapeHtml(person.name);
      return `
        <li class="host-person" data-person="${person.id}" data-name="${name}">
          <span class="host-person-name">${name}</span>
          <button class="btn btn-secondary" type="button" data-person-unblock aria-label="Unblock ${name}">Unblock</button>
        </li>`;
    };
    const markup = `
      ${players.length ? `<ul class="host-people">${players.map(person => row(person, 'player')).join('')}</ul>` : '<p class="host-people-empty">Players appear here when they join.</p>'}
      ${spectators.length ? `<h4>${spectators.length} watching</h4><ul class="host-people">${spectators.map(person => row(person, 'spectator')).join('')}</ul>` : ''}
      ${state.blocked?.length ? `<h4>Blocked</h4><ul class="host-people">${state.blocked.map(blockedRow).join('')}</ul>` : ''}`;
    if (markup !== this.peopleMarkup) {
      this.peopleMarkup = markup;
      list.innerHTML = markup;
    }
  }

  async handlePersonClick(event) {
    const person = event.target.closest('[data-person]');
    if (!person) return;
    const playerId = person.dataset.person;
    const role = event.target.closest('[data-person-role]')?.dataset.personRole;
    if (role) {
      await this.app.hostAction('set-role', { playerId, role });
    } else if (event.target.closest('[data-person-kick]')) {
      await this.kick(playerId, person.dataset.name);
    } else if (event.target.closest('[data-person-unblock]')) {
      if (await this.app.hostAction('unblock', { playerId })) {
        this.app.showToast(`${person.dataset.name} can join again.`);
      }
    }
  }

  async kick(playerId, name) {
    const choice = await askToChoose({
      title: `Remove ${name}?`,
      text: 'Their score will be lost. If you block them, they cannot join this game again from the same browser.',
      choices: [
        { label: 'Remove', value: 'remove', className: 'btn-secondary', icon: 'bi-person-x' },
        { label: 'Remove and block', value: 'block', className: 'btn-danger', icon: 'bi-slash-circle' }
      ]
    });
    if (!choice) return;
    const block = choice === 'block';
    if (await this.app.hostAction('kick', { playerId, block })) {
      this.app.showToast(`${name} was ${block ? 'removed and blocked' : 'removed'}.`);
    }
  }

  unplayedTiles({ board, used }) {
    const tiles = (board?.categories || []).reduce((total, category) => total + category.clues.length, 0);
    return Math.max(0, tiles - used.length);
  }

  // The next step is always in the corner. Once every tile is played it is offered in the middle too.
  updateAdvanceButton(state) {
    const isPlaying = state.phase === 'board' && !state.selected;
    const isDone = isPlaying && state.used.length > 0 && this.unplayedTiles(state) === 0;
    const hasNext = state.boardNumber < state.boardCount;
    document.querySelectorAll('[data-advance]').forEach(button => {
      button.innerHTML = `${hasNext ? 'Next board' : 'Finish game'} <i class="bi ${hasNext ? 'bi-arrow-right' : 'bi-trophy'}" aria-hidden="true"></i>`;
    });
    const corner = document.querySelector('.advance-button');
    corner.classList.toggle('d-none', state.phase !== 'board');
    corner.classList.toggle('btn-primary', isDone);
    corner.classList.toggle('btn-secondary', !isDone);
    document.querySelector('#board-done').classList.toggle('d-none', !isDone);
  }

  async advance() {
    const { state } = this.app.hostGame;
    if (state.boardNumber < state.boardCount) await this.nextBoard();
    else await this.finishGame();
  }

  // Leaving tiles behind is easy to do by mistake, so ask first.
  confirmUnplayed(question) {
    const left = this.unplayedTiles(this.app.hostGame.state);
    return !left || window.confirm(`${left} ${left === 1 ? 'tile has' : 'tiles have'} not been played. ${question}`);
  }

  async nextBoard() {
    if (!this.confirmUnplayed('Move on to the next board?')) return;
    if (await this.app.hostAction('next-board')) this.app.hostModal.hide();
  }

  async finishGame() {
    if (!this.confirmUnplayed('Finish the game and show the final scores?')) return;
    if (await this.app.hostAction('finish-game', { finished: true })) this.app.hostModal.hide();
  }

  receiveHostState(state, action) {
    const app = this.app;
    if (action === 'restore') {
      app.showEditorScreen();
      app.setGameUrl(app.hostGame.pin);
      this.showHostBar(app.hostGame.pin);
    }

    if (this.boardSource !== state.board) {
      this.boardSource = state.board;
      app.board = Board.fromJSON(state.board);
      app.history = new HistoryManager(app.board.toJSON());
      document.querySelector('#board-title').value = app.board.title;
    }

    app.updateHostControls(state);
    app.updateHostPlayState(state);
    app.renderBoard();
    app.showStage.update(state);

    if (action === 'restore') {
      const categoryExists = state.selected
        && app.board.categories.some(category => category.id === categoryIdFrom(state.selected));
      if (categoryExists) {
        app.openPlayClue(categoryIdFrom(state.selected), rowIndexFrom(state.selected), 'host');
      } else if (state.phase === 'lobby') {
        app.openHostControls();
      }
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
    if (app.hostGame.state.phase !== 'finished' && !window.confirm('Close this game for everyone? The scores will be lost.')) {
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