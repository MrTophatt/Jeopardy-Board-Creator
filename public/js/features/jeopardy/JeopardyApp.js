import { Board } from '../board-editor/models/Board.js';
import { ApiClient } from '../live-game/services/ApiClient.js';
import { GameService } from '../live-game/services/GameService.js';
import { GamePin } from '../live-game/services/GamePin.js';
import { BoardFileService } from '../../shared/services/BoardFileService.js';
import { BoardLibraryService } from '../../shared/services/BoardLibraryService.js';
import { LocalStorageService } from '../../shared/services/LocalStorageService.js';
import { MediaAssetService } from '../../shared/services/MediaAssetService.js';
import { HistoryManager } from '../../shared/services/HistoryManager.js';
import { clearPlaceholderOnFocus } from '../../shared/ui/PlaceholderFocusBehavior.js';
import { GameSessionController } from '../live-game/session/GameSessionController.js';
import { BoardView } from '../board-editor/ui/BoardView.js';
import { ClueEditor } from '../clue-play/ui/ClueEditor.js';
import { MarkdownRenderer } from '../clue-play/ui/MarkdownRenderer.js';

import { BoardEditorController } from '../board-editor/BoardEditorController.js';
import { CluePlayController } from '../clue-play/CluePlayController.js';
import { HostControlsController } from '../live-game/host/HostControlsController.js';
import { PlayerControlsController } from '../live-game/player/PlayerControlsController.js';
class JeopardyApp {
  constructor() {
    this.storage = new LocalStorageService();
    this.library = new BoardLibraryService();
    this.library.migrateLegacyBoard(this.storage.load());
    this.activeBoardId = this.library.getActiveBoardId();
    if (this.activeBoardId && !this.library.get(this.activeBoardId)) {
      this.activeBoardId = null;
      this.library.setActiveBoardId(null);
    }
    this.boardFiles = new BoardFileService();
    this.api = new ApiClient();
    this.games = new GameService(this.api);
    this.sessions = new GameSessionController(this.games, {
      onHostState: (state, action) => this.receiveHostState(state, action),
      onPlayerState: state => this.receivePlayerState(state),
      onUnavailable: () => this.handleUnavailableGame()
    });
    this.mediaAssets = new MediaAssetService();
    this.markdown = new MarkdownRenderer(this.mediaAssets);
    this.board = this.loadBoard();
    this.history = new HistoryManager(this.board.toJSON());
    this.localUsed = new Set();
    this.activePlayerClueId = null;
    this.currentPlayClue = null;
    this.hostAnswerHidden = false;
    this.publishTimer = null;
    this.previewing = false;

    this.boardView = new BoardView(document.querySelector('#game-board'), {
      onOpenClue: (categoryId, rowIndex) => this.openClue(categoryId, rowIndex),
      onAddRow: () => this.addBoardRow(),
      onAddColumn: () => this.addBoardColumn(),
      onBoardChange: (shouldRender, options) => this.handleBoardChange(shouldRender, options)
    });

    this.clueEditor = new ClueEditor(
      document.querySelector('#clue-editor-modal'),
      this.markdown,
      this.mediaAssets,
      (categoryId, rowIndex, clue) => this.saveClue(categoryId, rowIndex, clue),
      message => this.showToast(message)
    );

    this.boardEditor = new BoardEditorController(this);
    this.cluePlay = new CluePlayController(this);
    this.hostControls = new HostControlsController(this);
    this.playerControls = new PlayerControlsController(this);
    this.createModals();
    this.bindEvents();
    this.render();
    this.initializeGameRoute();
  }


  loadBoard() {
    const record = this.activeBoardId ? this.library.get(this.activeBoardId) : null;
    return record ? Board.fromJSON(record.board) : Board.createDefault();
  }


  get hostGame() {
    return this.sessions.hostGame;
  }


  get playerGame() {
    return this.sessions.playerGame;
  }


  createModals() {
    this.joinModal = new window.bootstrap.Modal(document.querySelector('#join-modal'));
    this.hostModal = new window.bootstrap.Modal(document.querySelector('#host-modal'));
    this.playModal = new window.bootstrap.Modal(document.querySelector('#play-modal'));
    this.toast = new window.bootstrap.Toast(document.querySelector('#app-toast'), {
      delay: 2400
    });
  }


  bindEvents() {
    clearPlaceholderOnFocus(document.querySelector('#board-title'));
    document.querySelector('#start-join-game').addEventListener('click', () => {
      this.openJoin();
    });
    document.querySelector('#board-title').addEventListener('input', event => {
      if (this.isBoardLocked()) {
        event.currentTarget.value = this.board.title;
        return;
      }

      this.board.title = event.target.value;
      this.handleBoardChange(false, { recordHistory: false });
    });
    document.querySelector('#board-title').addEventListener('change', () => {
      if (!this.isBoardLocked()) {
        this.handleBoardChange(false);
      }
    });

    document.querySelector('#back-to-boards').addEventListener('click', () => {
      this.returnToBoards();
    });
    document.querySelector('#preview-board').addEventListener('click', () => {
      this.setPreviewMode(!this.previewing);
    });
    document.querySelector('#exit-preview').addEventListener('click', () => {
      this.setPreviewMode(false);
    });

    document.querySelector('#undo-button').addEventListener('click', () => this.undo());
    document.querySelector('#redo-button').addEventListener('click', () => this.redo());

    document.querySelector('#host-button').addEventListener('click', () => this.openHostPage());
    document.querySelector('#join-pin').addEventListener('input', event => {
      event.currentTarget.value = GamePin.normalize(event.currentTarget.value);
    });
    document.querySelector('#join-form').addEventListener('submit', event => this.joinGame(event));
    document.querySelector('#play-content').addEventListener('click', event => {
      const scoreButton = event.target.closest('[data-score-player]');
      if (scoreButton) {
        this.awardCluePoints(scoreButton);
        return;
      }

      if (event.target.closest('#toggle-buzzers')) {
        this.toggleBuzzers();
      } else if (event.target.closest('#reset-buzzers')) {
        this.resetBuzzers();
      }
    });
    const playModalElement = document.querySelector('#play-modal');
    playModalElement.addEventListener('hide.bs.modal', event => {
      if (this.playerGame && this.activePlayerClueId) {
        event.preventDefault();
      }
    });
    playModalElement.addEventListener('hidden.bs.modal', () => {
      if (this.hostGame?.state.selected) {
        this.hostAction('finish-clue');
      }
    });
    document.querySelector('#host-join-url').addEventListener('click', () => this.copyGameLink());
    document.querySelector('#open-host-controls').addEventListener('click', () => this.openHostControls());
    document.querySelector('#end-session').addEventListener('click', () => this.endGame());
    document.querySelector('#reset-board').addEventListener('click', () => this.resetBoard());
    document.querySelector('#reset-points').addEventListener('click', () => this.resetPoints());
    document.querySelector('#live-leave-game').addEventListener('click', () => this.leaveGame());

    document.querySelector('#import-button').addEventListener('click', () => {
      document.querySelector('#board-file').click();
    });
    document.querySelector('#board-file').addEventListener('change', event => this.importBoard(event));
    document.querySelector('#export-button').addEventListener('click', () => this.exportBoard());
  }


  render() {
    document.querySelector('#board-title').value = this.board.title;
    this.updateHistoryControls();
    this.updateEditorControls();
    this.renderBoard();
    this.saveBoard();
  }


  async initializeGameRoute() {
    const query = new URLSearchParams(window.location.search);
    const requestedBoardId = query.get('board');
    if (requestedBoardId) {
      const record = this.library.get(requestedBoardId);
      if (!record) {
        window.location.replace('/boards');
        return;
      }

      this.activeBoardId = requestedBoardId;
      this.library.setActiveBoardId(requestedBoardId);
      this.board = Board.fromJSON(record.board);
      this.history = new HistoryManager(this.board.toJSON());
      this.localUsed.clear();
      this.previewing = false;
      document.querySelector('#preview-board').innerHTML = '<i class="bi bi-eye" aria-hidden="true"></i><span>Preview</span>';
      document.querySelector('#board-title').value = this.board.title;
      this.showEditorScreen();
      this.render();

      if (query.get('host') === '1') {
        const savedHost = this.sessions.readSession(this.sessions.hostSessionKey);
        if (savedHost?.pin && savedHost?.token) {
          const restoredState = await this.sessions.restoreHostGame(savedHost);
          if (restoredState || this.sessions.restoreTimer) {
            return;
          }
        }

        await this.startHosting();
      }
      return;
    }

    const routePin = GamePin.fromPath(window.location.pathname);
    if (routePin) {
      document.querySelector('#join-pin').value = routePin;
    }

    const restored = await this.sessions.restoreSavedSession(routePin);
    if (restored || this.hostGame || this.playerGame) {
      this.showEditorScreen();
      return;
    }

    if (routePin) {
      this.showStartScreen();
      if (!this.sessions.restoreTimer) {
        this.joinModal.show();
      }
      return;
    }

    this.showStartScreen();
  }


  showStartScreen() {
    document.querySelector('#start-screen').classList.remove('d-none');
    document.querySelector('#editor-screen').classList.add('d-none');
  }


  showEditorScreen() {
    this.joinModal?.hide();
    document.querySelector('#start-screen').classList.add('d-none');
    document.querySelector('#editor-screen').classList.remove('d-none');
  }


  returnToBoards() {
    if (this.hostGame || this.playerGame) {
      return;
    }

    this.previewing = false;
    document.querySelector('#preview-board').innerHTML = '<i class="bi bi-eye" aria-hidden="true"></i><span>Preview</span>';
    this.saveBoard();
    window.location.assign('/boards');
  }


  setGameUrl(pin) {
    window.history.replaceState({}, '', GamePin.toPath(pin));
  }


  renderBoard(options = {}) {
    const state = this.hostGame?.state || this.playerGame?.state || {};
    document.body.classList.toggle('host-mode', Boolean(this.hostGame));
    const isLiveSession = Boolean(this.hostGame || this.playerGame);
    const isPreviewing = this.previewing && !isLiveSession;
    document.querySelector('#editor-screen').classList.toggle('is-previewing', isPreviewing);
    document.querySelector('#board-workspace').classList.toggle('is-previewing', isPreviewing);
    document.querySelector('.board-display-title-wrap').classList.toggle('d-none', !isPreviewing && !isLiveSession);
    document.querySelector('#board-display-title').textContent = this.board.title || 'Untitled board';
    const used = this.hostGame || this.playerGame
      ? [...(state.used || [])]
      : [...(state.used || []), ...this.localUsed];
    this.renderLiveScoreboard(state);
    this.boardView.render(this.board, {
      used,
      readOnly: Boolean(this.playerGame),
      boardLocked: Boolean(this.hostGame),
      liveGame: isLiveSession || isPreviewing,
      previewing: this.previewing
    }, options);
  }


  showToast(message) {
    document.querySelector('#toast-message').textContent = message;
    this.toast.show();
  }


  escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
  }

  handleBoardChange(...args) {
    return this.boardEditor.handleBoardChange(...args);
  }

  undo(...args) {
    return this.boardEditor.undo(...args);
  }

  redo(...args) {
    return this.boardEditor.redo(...args);
  }

  applyHistorySnapshot(...args) {
    return this.boardEditor.applyHistorySnapshot(...args);
  }

  updateHistoryControls(...args) {
    return this.boardEditor.updateHistoryControls(...args);
  }

  updateEditorControls(...args) {
    return this.boardEditor.updateEditorControls(...args);
  }

  isBoardLocked(...args) {
    return this.boardEditor.isBoardLocked(...args);
  }

  addBoardRow(...args) {
    return this.boardEditor.addBoardRow(...args);
  }

  addBoardColumn(...args) {
    return this.boardEditor.addBoardColumn(...args);
  }

  setPreviewMode(...args) {
    return this.boardEditor.setPreviewMode(...args);
  }

  saveBoard(...args) {
    return this.boardEditor.saveBoard(...args);
  }

  scheduleBoardPublish(...args) {
    return this.boardEditor.scheduleBoardPublish(...args);
  }

  publishBoard(...args) {
    return this.boardEditor.publishBoard(...args);
  }

  saveClue(...args) {
    return this.boardEditor.saveClue(...args);
  }

  exportBoard(...args) {
    return this.boardEditor.exportBoard(...args);
  }

  importBoard(...args) {
    return this.boardEditor.importBoard(...args);
  }

  openClue(...args) {
    return this.cluePlay.openClue(...args);
  }

  openPlayerClue(...args) {
    return this.cluePlay.openPlayerClue(...args);
  }

  openPlayClue(...args) {
    return this.cluePlay.openPlayClue(...args);
  }

  clueWithExtraMedia(...args) {
    return this.cluePlay.clueWithExtraMedia(...args);
  }

  cluePlayerPanelMarkup(...args) {
    return this.cluePlay.cluePlayerPanelMarkup(...args);
  }

  awardCluePoints(...args) {
    return this.cluePlay.awardCluePoints(...args);
  }

  toggleBuzzers(...args) {
    return this.cluePlay.toggleBuzzers(...args);
  }

  resetBuzzers(...args) {
    return this.cluePlay.resetBuzzers(...args);
  }

  resetBoard(...args) {
    return this.cluePlay.resetBoard(...args);
  }

  resetPoints(...args) {
    return this.cluePlay.resetPoints(...args);
  }

  updateHostPlayState(...args) {
    return this.cluePlay.updateHostPlayState(...args);
  }

  setPlayAnswerVisible(...args) {
    return this.cluePlay.setPlayAnswerVisible(...args);
  }

  updatePlayerBuzzControls(...args) {
    return this.cluePlay.updatePlayerBuzzControls(...args);
  }

  renderPlayActions(...args) {
    return this.cluePlay.renderPlayActions(...args);
  }

  renderLiveScoreboard(...args) {
    return this.hostControls.renderLiveScoreboard(...args);
  }

  createLiveScoreCard(...args) {
    return this.hostControls.createLiveScoreCard(...args);
  }

  createScoreAdjustmentButton(...args) {
    return this.hostControls.createScoreAdjustmentButton(...args);
  }

  adjustLivePlayerScore(...args) {
    return this.hostControls.adjustLivePlayerScore(...args);
  }

  hostAction(...args) {
    return this.hostControls.hostAction(...args);
  }

  startHosting(...args) {
    return this.hostControls.startHosting(...args);
  }

  openHostPage(...args) {
    return this.hostControls.openHostPage(...args);
  }

  openHostControls(...args) {
    return this.hostControls.openHostControls(...args);
  }

  updateHostControls(...args) {
    return this.hostControls.updateHostControls(...args);
  }

  openJoin(...args) {
    return this.playerControls.openJoin(...args);
  }

  joinGame(...args) {
    return this.playerControls.joinGame(...args);
  }

  showPlayerLobby(...args) {
    return this.playerControls.showPlayerLobby(...args);
  }

  buzzIn(...args) {
    return this.playerControls.buzzIn(...args);
  }

  receiveHostState(...args) {
    return this.hostControls.receiveHostState(...args);
  }

  handleUnavailableGame(...args) {
    return this.playerControls.handleUnavailableGame(...args);
  }

  receivePlayerState(...args) {
    return this.playerControls.receivePlayerState(...args);
  }

  syncPlayerClue(...args) {
    return this.playerControls.syncPlayerClue(...args);
  }

  refreshPlayAnswer(...args) {
    return this.playerControls.refreshPlayAnswer(...args);
  }

  updatePlayerScore(...args) {
    return this.playerControls.updatePlayerScore(...args);
  }

  copyGameLink(...args) {
    return this.hostControls.copyGameLink(...args);
  }

  copyTextToClipboard(...args) {
    return this.hostControls.copyTextToClipboard(...args);
  }

  endGame(...args) {
    return this.hostControls.endGame(...args);
  }

  leaveGame(...args) {
    return this.playerControls.leaveGame(...args);
  }

  setPlayerMode(...args) {
    return this.playerControls.setPlayerMode(...args);
  }

}

export { JeopardyApp };