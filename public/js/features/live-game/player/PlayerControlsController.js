import { Board } from '../../board-editor/models/Board.js';
import { GamePin } from '../services/GamePin.js';

// Handle joining, buzzing, and leaving.
class PlayerControlsController {
  constructor(app) {
    this.app = app;
  }

  openJoin() {
    const app = this.app;
    if (app.hostGame || app.playerGame) {
      app.showToast('End or leave the current game before joining another.');
      return;
    }

    document.querySelector('#join-error').textContent = '';
    document.querySelector('#join-pin').value = GamePin.fromPath(window.location.pathname) || '';
    app.joinModal.show();
  }

  async joinGame(event) {
    const app = this.app;
    event.preventDefault();

    if (app.hostGame || app.playerGame) {
      document.querySelector('#join-error').textContent = 'End or leave the current game before joining another.';
      return;
    }

    const pin = GamePin.normalize(document.querySelector('#join-pin').value);
    const name = document.querySelector('#join-name').value.trim();

    await app.joinForm.run(async () => {
      const result = await app.sessions.joinGame(pin, name);
      app.setGameUrl(pin);
      app.board = Board.fromJSON(result.state.board);
      const joinModalElement = document.querySelector('#join-modal');
      joinModalElement.addEventListener('hidden.bs.modal', () => {
        app.showPlayerLobby();
        app.syncPlayerClue(app.playerGame?.state || result.state);
      }, { once: true });
      app.joinModal.hide();
      app.renderBoard();
    });
  }

  showPlayerLobby(announce = true) {
    const app = this.app;
    app.showEditorScreen();
    document.querySelector('#live-bar').classList.remove('d-none');
    document.querySelector('#live-pin').textContent = app.playerGame.pin;
    document.querySelector('#open-host-controls').classList.add('d-none');
    document.querySelector('#live-leave-game').classList.remove('d-none');
    app.setPlayerMode(true);
    app.updatePlayerScore(app.playerGame.state);
    app.showStage.update(app.playerGame.state);
    if (announce && app.playerGame.state.phase !== 'lobby') {
      app.showToast(app.isSpectator ? `You are watching as ${app.playerGame.name}.` : `Joined as ${app.playerGame.name}.`);
    }
  }

  async buzzIn(pressedAt) {
    const app = this.app;
    const button = document.querySelector('#buzz-in-button');
    if (!app.playerGame || !button || button.disabled) {
      return;
    }

    // Show the press right away; the position follows once everyone had a fair chance.
    const press = {};
    this.buzzPress = press;
    this.awaitingPosition = true;
    app.updatePlayerBuzzControls(app.playerGame.state);

    try {
      await app.sessions.buzz(pressedAt);
    } catch (error) {
      this.awaitingPosition = false;
      app.showToast(error.message);
    } finally {
      if (this.buzzPress === press) {
        this.buzzPress = null;
      }
      if (app.playerGame) {
        app.updatePlayerBuzzControls(app.playerGame.state);
      }
    }
  }

  announceBuzzPosition(position) {
    if (!this.awaitingPosition || position === -1) {
      return;
    }

    this.awaitingPosition = false;
    this.app.showToast(position === 0
      ? 'You buzzed in first.'
      : `You are number ${position + 1} in the buzz order.`);
  }

  handleUnavailableGame(role) {
    const app = this.app;
    app.showToast({
      host: 'This game is no longer running. Host the board again to continue.',
      removed: 'The host removed you from this game.'
    }[role] || 'This game has ended.');
    window.setTimeout(() => {
      window.location.assign(role === 'host' ? '/boards' : '/');
    }, 2500);
  }

  receivePlayerState(state) {
    const app = this.app;
    if (!app.playerGame) {
      return;
    }

    if (!app.isPlayerMode) {
      app.setGameUrl(app.playerGame.pin);
      app.showPlayerLobby(false);
    }

    // The buzzer comes before any drawing work, so slower phones are not held back.
    if (app.activePlayerClueId === state.selected) {
      app.updatePlayerBuzzControls(state);
    }

    if (this.boardSource !== state.board) {
      this.boardSource = state.board;
      app.board = Board.fromJSON(state.board);
    }
    this.updateRole(state);
    app.updatePlayerScore(state);
    app.renderBoard();
    app.showStage.update(state);
    if (state.phase !== 'board' && app.currentPlayClue?.mode === 'review') {
      app.playModal.hide();
    }
    app.syncPlayerClue(state);
  }

  updateRole(state) {
    const app = this.app;
    const wasSpectator = this.wasSpectator;
    this.wasSpectator = app.isSpectator;
    document.body.classList.toggle('spectator-mode', app.isSpectator);
    if (wasSpectator !== undefined && wasSpectator !== app.isSpectator) {
      app.showToast(app.isSpectator ? 'The host made you a spectator.' : 'You are now playing!');
    }
  }

  updatePlayerScore(state) {
    const app = this.app;
    if (app.isSpectator) {
      document.querySelector('#live-label').textContent = `Watching as ${app.playerGame.name}`;
      document.querySelector('#live-player-name').textContent = app.playerGame.name;
      document.querySelector('#live-player-points').textContent = 'Spectator';
      return;
    }
    const player = state.players?.find(item => item.id === app.playerGame?.playerId);
    if (player) {
      document.querySelector('#live-label').textContent = `Joined as ${app.playerGame.name} · ${player.score} pts`;
      document.querySelector('#live-player-name').textContent = app.playerGame.name;
      document.querySelector('#live-player-points').textContent = `${player.score} pts`;
    }
  }

  async requestLeaveGame() {
    const app = this.app;
    if (!app.playerGame || !window.confirm('Leave this game? You will lose your score.')) return;

    const buttons = document.querySelectorAll('[data-leave-game]');
    buttons.forEach(button => { button.disabled = true; });
    try {
      await this.leaveGame();
    } catch (error) {
      buttons.forEach(button => { button.disabled = false; });
      app.showToast(error.message || 'Could not leave the game. Please try again.');
    }
  }

  async leaveGame() {
    const app = this.app;
    await app.sessions.leavePlayerGame();
    app.activePlayerClueId = null;
    app.localUsed.clear();
    window.location.assign('/');
  }

  setPlayerMode(isPlayer) {
    const app = this.app;
    app.isPlayerMode = isPlayer;
    document.body.classList.toggle('player-mode', isPlayer);
    app.updateEditorControls();
    app.updateHistoryControls();
  }
}

export { PlayerControlsController };