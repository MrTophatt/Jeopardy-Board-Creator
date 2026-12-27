import { Board } from './models/Board.js';
// Keep board editing actions together.
class BoardEditorController {
  constructor(app) {
    this.app = app;
  }

  handleBoardChange(shouldRender, options = {}) {
    const app = this.app;
    if (app.hostGame) {
      return;
    }

    if (options.recordHistory !== false) {
      app.history.record(app.board.toJSON());
    }

    const isSaved = app.saveBoard();
    if (options.message && isSaved) {
      app.showToast(options.message);
    }
    if (shouldRender) {
      app.renderBoard({ animateLayout: options.animateLayout !== false, savedClueId: options.savedClueId });
    }
    app.updateHistoryControls();
    app.scheduleBoardPublish();
  }


  undo() {
    const app = this.app;
    if (app.isBoardLocked()) {
      return;
    }

    const snapshot = app.history.undo();
    if (snapshot) {
      app.applyHistorySnapshot(snapshot);
    }
  }


  redo() {
    const app = this.app;
    if (app.isBoardLocked()) {
      return;
    }

    const snapshot = app.history.redo();
    if (snapshot) {
      app.applyHistorySnapshot(snapshot);
    }
  }


  applyHistorySnapshot(snapshot) {
    const app = this.app;
    if (app.isBoardLocked()) {
      return;
    }

    app.board = Board.fromJSON(snapshot);
    document.querySelector('#board-title').value = app.board.title;
    app.saveBoard();
    app.renderBoard();
    app.updateHistoryControls();
    app.scheduleBoardPublish();
  }


  updateHistoryControls() {
    const app = this.app;
    const locked = app.isBoardLocked();
    document.querySelector('#undo-button').disabled = !app.history.canUndo() || locked;
    document.querySelector('#redo-button').disabled = !app.history.canRedo() || locked;
  }


  updateEditorControls() {
    const app = this.app;
    const locked = app.isBoardLocked();
    const isHosting = Boolean(app.hostGame);
    const isPlayer = Boolean(app.playerGame);
    document.querySelector('#board-title').disabled = locked;

    document.querySelector('#back-to-boards').disabled = isPlayer || isHosting;
    document.querySelector('#preview-board').disabled = isPlayer || isHosting;
    document.querySelector('#host-button').disabled = isPlayer;
    document.querySelector('.toolbar-more').disabled = isPlayer;
    document.querySelector('#import-button').disabled = isPlayer || isHosting;
  }


  isBoardLocked() {
    const app = this.app;
    return Boolean(app.previewing || app.playerGame || app.hostGame);
  }


  addBoardRow() {
    const app = this.app;
    if (app.isBoardLocked()) {
      return;
    }

    app.board.addRow();
    app.handleBoardChange(true);
    app.boardView.scrollToEnd('row');
  }


  addBoardColumn() {
    const app = this.app;
    if (app.isBoardLocked()) {
      return;
    }

    app.board.addCategory();
    app.handleBoardChange(true);
    app.boardView.scrollToEnd('column');
  }


  setPreviewMode(isPreviewing) {
    const app = this.app;
    if (app.hostGame || app.playerGame) {
      return;
    }

    app.previewing = isPreviewing;
    const button = document.querySelector('#preview-board');
    button.innerHTML = app.previewing
      ? '<i class="bi bi-pencil" aria-hidden="true"></i><span>Edit board</span>'
      : '<i class="bi bi-eye" aria-hidden="true"></i><span>Preview</span>';
    app.updateEditorControls();
    app.updateHistoryControls();
    app.renderBoard({ animateLayout: false });
  }


  saveBoard() {
    const app = this.app;
    if (!app.activeBoardId || app.hostGame || app.playerGame) {
      return;
    }

    try {
      app.activeBoardId = app.library.save(app.activeBoardId, app.board.toJSON());
      return true;
    } catch (error) {
      app.showToast('This board could not be saved. Your browser storage may be full.');
      return false;
    }
  }


  scheduleBoardPublish() {
    const app = this.app;
    window.clearTimeout(app.publishTimer);
    if (!app.hostGame) {
      return;
    }

    app.publishTimer = window.setTimeout(() => app.publishBoard(), 350);
  }


  async publishBoard() {
    const app = this.app;
    if (!app.hostGame) {
      return;
    }

    try {
      await app.sessions.action('sync', { board: app.board.toJSON() });
    } catch (error) {
      app.showToast(error.message);
    }
  }


  saveClue(categoryId, rowIndex, clue) {
    const app = this.app;
    if (app.isBoardLocked()) {
      return;
    }

    app.board.setClue(categoryId, rowIndex, clue);
    const place = `${app.board.getCategory(categoryId).name || 'Clue'} for ${app.board.points[rowIndex]}`;
    app.handleBoardChange(true, { savedClueId: app.board.clueId(categoryId, rowIndex), message: `Saved: ${place}` });
  }


  async exportBoard() {
    const app = this.app;
    try {
      const exportBoard = await app.mediaAssets.inlineBoardMedia(app.board.toJSON());
      app.boardFiles.download(exportBoard);
    } catch (error) {
      app.showToast(error.message || 'Could not prepare the board export.');
    }
  }


  async importBoard(event) {
    const app = this.app;
    if (app.hostGame || app.playerGame) {
      event.currentTarget.value = '';
      const message = app.hostGame
        ? 'End the live game before importing a board.'
        : 'Leave the live game before importing a board.';
      app.showToast(message);
      return;
    }

    const file = event.currentTarget.files[0];
    if (!file) {
      return;
    }

    try {
      const imported = await app.boardFiles.read(file);
      const boardWithLocalMedia = await app.mediaAssets.storeEmbeddedMedia(imported);
      app.board = Board.fromJSON(boardWithLocalMedia);
      app.handleBoardChange(true);
      document.querySelector('#board-title').value = app.board.title;
      app.showToast('Board imported.');
    } catch (error) {
      app.showToast(error.message || 'Could not read that board file.');
    } finally {
      event.currentTarget.value = '';
    }
  }


}

export { BoardEditorController };