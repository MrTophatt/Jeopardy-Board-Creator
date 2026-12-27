import { ApiClient } from '../../features/live-game/services/ApiClient.js';
import { GameService } from '../../features/live-game/services/GameService.js';
import { GamePin } from '../../features/live-game/services/GamePin.js';
import { JoinQrScannerController } from '../../features/live-game/ui/JoinQrScannerController.js';
import { JoinFormBehavior } from '../../features/live-game/ui/JoinFormBehavior.js';
import { StartScreen } from '../../features/start/StartScreen.js';
import { GameSessionController } from '../../features/live-game/session/GameSessionController.js';

class StartPageController {
  constructor() {
    this.sessions = new GameSessionController(new GameService(new ApiClient()));
    this.joinScanner = new JoinQrScannerController();
    this.joinForm = new JoinFormBehavior();
    this.bindEvents();
    new StartScreen();
  }

  bindEvents() {
    // The button opens the form by itself, so it works before this script has loaded.
    document.querySelector('#join-modal').addEventListener('show.bs.modal', () => {
      document.querySelector('#join-error').textContent = '';
    });
    document.querySelector('#join-pin').addEventListener('input', event => {
      event.currentTarget.value = GamePin.normalize(event.currentTarget.value);
    });
    document.querySelector('#join-form').addEventListener('submit', event => {
      this.joinGame(event);
    });
  }

  async joinGame(event) {
    event.preventDefault();
    const pin = GamePin.normalize(document.querySelector('#join-pin').value);
    const name = document.querySelector('#join-name').value.trim();

    await this.joinForm.run(async () => {
      await this.sessions.joinGame(pin, name);
      this.sessions.stopUpdates();
      window.location.assign(GamePin.toPath(pin));
    });
  }
}

export default StartPageController;