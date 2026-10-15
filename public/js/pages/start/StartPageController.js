import { ApiClient } from '../../features/live-game/services/ApiClient.js';
import { GameService } from '../../features/live-game/services/GameService.js';
import { GamePin } from '../../features/live-game/services/GamePin.js';
import { GameSessionController } from '../../features/live-game/session/GameSessionController.js';

class StartPageController {
  constructor() {
    this.joinModal = new window.bootstrap.Modal(document.querySelector('#join-modal'));
    this.sessions = new GameSessionController(new GameService(new ApiClient()));
    this.bindEvents();
    document.querySelector('#start-screen').classList.remove('d-none');
  }

  bindEvents() {
    document.querySelector('#start-join-game').addEventListener('click', () => {
      this.openJoinModal();
    });
    document.querySelector('#join-pin').addEventListener('input', event => {
      event.currentTarget.value = GamePin.normalize(event.currentTarget.value);
    });
    document.querySelector('#join-form').addEventListener('submit', event => {
      this.joinGame(event);
    });
  }

  openJoinModal() {
    document.querySelector('#join-error').textContent = '';
    this.joinModal.show();
  }

  async joinGame(event) {
    event.preventDefault();
    const pin = GamePin.normalize(document.querySelector('#join-pin').value);
    const name = document.querySelector('#join-name').value.trim();

    try {
      await this.sessions.joinGame(pin, name);
      this.sessions.stopPolling();
      window.location.assign(GamePin.toPath(pin));
    } catch (error) {
      document.querySelector('#join-error').textContent = error.message;
    }
  }
}

export default StartPageController;