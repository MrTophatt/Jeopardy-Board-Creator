import { BoardPanController } from './BoardPanController.js';

const MOBILE_LAYOUT = '(max-width: 850px), (max-height: 500px) and (pointer: coarse)';

// Keep the same score controls when switching between the board and a phone dialog.
class MobileLiveLayoutController {
  constructor(app) {
    this.app = app;
    this.media = window.matchMedia(MOBILE_LAYOUT);
    this.viewport = document.querySelector('.board-viewport');
    this.scoreboard = document.querySelector('#live-scoreboard');
    this.scoreSlot = document.querySelector('#live-scoreboard-slot');
    this.scoresElement = document.querySelector('#scores-modal');
    this.scoresBody = document.querySelector('#scores-modal-body');
    this.scoresModal = new window.bootstrap.Modal(this.scoresElement);
    this.scoresOpen = false;
    this.pendingRender = null;
    this.pan = new BoardPanController(this.viewport, {
      isEnabled: () => this.isMobileLive && !document.querySelector('.modal.show'),
      onIdle: () => this.flushBoardRender(),
    });

    document.querySelector('#open-live-scores').addEventListener('click', () => {
      if (this.isMobileLive) this.scoresModal.show();
    });
    this.scoresElement.addEventListener('show.bs.modal', () => { this.scoresOpen = true; });
    this.scoresElement.addEventListener('hidden.bs.modal', () => {
      this.scoresOpen = false;
      this.update();
      if (this.app.hostGame || this.app.playerGame) {
        const target = this.isMobileLive ? document.querySelector('#open-live-scores') : this.viewport;
        target.focus({ preventScroll: true });
      }
    });
    this.media.addEventListener('change', () => this.update());
    this.update();
  }

  get isMobileLive() {
    return this.media.matches && Boolean(this.app.hostGame || this.app.playerGame);
  }

  update() {
    const mobileLive = this.isMobileLive;
    this.viewport.classList.toggle('is-touch-pannable', mobileLive);
    this.pan.update();
    if (!mobileLive && this.scoresOpen) {
      // Restore only after Bootstrap has released focus and its backdrop.
      this.closeScores();
    } else {
      const destination = mobileLive ? this.scoresBody : this.scoreSlot;
      if (this.scoreboard.parentElement !== destination) destination.append(this.scoreboard);
    }
  }

  // Bootstrap ignores hide() during a fade-in; wait for it before closing.
  closeScores() {
    if (!this.scoresOpen) return Promise.resolve();
    return new Promise(resolve => {
      this.scoresElement.addEventListener('hidden.bs.modal', resolve, { once: true });
      const hide = () => this.scoresModal.hide();
      this.scoresElement.addEventListener('shown.bs.modal', hide, { once: true });
      this.scoresElement.addEventListener('hidden.bs.modal', () => {
        this.scoresElement.removeEventListener('shown.bs.modal', hide);
      }, { once: true });
      hide();
    });
  }

  renderBoard(render) {
    if (this.pan.isInteracting) {
      this.pendingRender = render;
      return;
    }
    this.pendingRender = null;
    this.renderPreservingScroll(render);
  }

  renderPreservingScroll(render) {
    const { scrollLeft, scrollTop } = this.viewport;
    render();
    this.viewport.scrollLeft = scrollLeft;
    this.viewport.scrollTop = scrollTop;
  }

  flushBoardRender() {
    const render = this.pendingRender;
    this.pendingRender = null;
    if (render) this.renderPreservingScroll(render);
  }
}

export { MobileLiveLayoutController };