import { Board } from '../../board-editor/models/Board.js';
import { GamePin } from '../services/GamePin.js';
import { categoryIdFrom, rowIndexFrom } from '../../../shared/clueIds.js';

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
    document.querySelector('#join-name').value = '';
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

    try {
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
    } catch (error) {
      document.querySelector('#join-error').textContent = error.message;
    }
  }

  showPlayerLobby(announce = true) {
    const app = this.app;
    app.showEditorScreen();
    document.querySelector('#live-bar').classList.remove('d-none');
    document.querySelector('#live-pin').textContent = app.playerGame.pin;
    document.querySelector('#live-label').textContent = `Joined as ${app.playerGame.name}`;
    document.querySelector('#open-host-controls').classList.add('d-none');
    document.querySelector('#live-leave-game').classList.remove('d-none');
    app.setPlayerMode(true);
    app.updatePlayerScore(app.playerGame.state);
    if (announce) {
      app.showToast(`Joined as ${app.playerGame.name}.`);
    }
  }

  async buzzIn() {
    const app = this.app;
    if (!app.playerGame) {
      return;
    }

    try {
      const state = await app.sessions.buzz();
      if (!state) {
        return;
      }

      const order = state.buzzOrder || [];
      const position = order.indexOf(app.playerGame.playerId);
      app.updatePlayerBuzzControls(state);
      app.showToast(position === 0
        ? 'You buzzed in first.'
        : `You are number ${position + 1} in the buzz order.`);
    } catch (error) {
      app.showToast(error.message);
    }
  }

  handleUnavailableGame() {
    const app = this.app;
    app.showToast('This game is no longer available.');
    app.leaveGame();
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

    app.board = Board.fromJSON(state.board);
    app.updatePlayerScore(state);
    app.renderBoard();
    app.syncPlayerClue(state);
  }

  syncPlayerClue(state) {
    const app = this.app;
    if (!state.selected) {
      if (app.activePlayerClueId) {
        app.activePlayerClueId = null;
        app.playModal.hide();
      }
      return;
    }

    if (app.activePlayerClueId !== state.selected) {
      const [categoryId, rowText] = state.selected.split(':');
      const rowIndex = Number(rowText);
      const categoryExists = app.board.categories.some(category => category.id === categoryId);
      if (categoryExists && Number.isInteger(rowIndex)) {
        app.openPlayerClue(categoryId, rowIndex);
      }
      return;
    }

    app.updatePlayerBuzzControls(state);
    if (state.revealed) {
      app.refreshPlayAnswer(categoryIdFrom(state.selected), rowIndexFrom(state.selected));
    } else {
      app.setPlayAnswerVisible(false, categoryIdFrom(state.selected), rowIndexFrom(state.selected));
    }
  }

  async refreshPlayAnswer(categoryId, rowIndex) {
    const app = this.app;
    const answerElement = document.querySelector('#play-answer');
    const category = app.board.categories.find(item => item.id === categoryId);
    const clue = category?.clues[rowIndex];
    if (!answerElement || !clue) {
      return;
    }

    const answer = await app.markdown.render(clue.answer || '');
    answerElement.innerHTML = `<div class="play-answer-label">CORRECT RESPONSE</div>${answer}`;
    answerElement.classList.remove('d-none');
  }

  updatePlayerScore(state) {
    const app = this.app;
    const player = state.players?.find(item => item.id === app.playerGame?.playerId);
    if (player) {
      document.querySelector('#live-label').textContent = `Joined as ${app.playerGame.name} · ${player.score} pts`;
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