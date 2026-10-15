import { Board } from '../board-editor/models/Board.js';
import { BoardLibraryService } from '../../shared/services/BoardLibraryService.js';
import { LocalStorageService } from '../../shared/services/LocalStorageService.js';

class BoardLibraryPageController {
  constructor() {
    this.library = new BoardLibraryService();
    this.library.migrateLegacyBoard(new LocalStorageService().load());
    this.list = document.querySelector('#board-list');
    this.emptyState = document.querySelector('#empty-state');

    document.querySelector('#new-board').addEventListener('click', () => this.createBoard());
    this.list.addEventListener('click', event => this.handleCardAction(event));
    document.querySelector('#empty-create-board').addEventListener('click', () => this.createBoard());

    this.render();
  }

  render() {
    const records = this.library.list();
    this.list.replaceChildren();
    this.emptyState.classList.toggle('d-none', records.length > 0);

    // Build one card for each board saved in this browser.
    records.forEach(record => {
      const board = Board.fromJSON(record.board);
      this.list.append(this.createBoardCard(record.id, board));
    });
  }

  createBoardCard(boardId, board) {
    const column = document.createElement('div');
    column.className = 'col';

    const card = document.createElement('article');
    card.className = 'card board-library-card h-100';

    const body = document.createElement('div');
    body.className = 'card-body board-card-body p-3';

    const title = document.createElement('h2');
    title.className = 'card-title board-card-title mt-1 mb-3';
    title.textContent = board.title.trim() || 'Untitled board';

    const preview = this.createBoardPreview(board);

    const actions = document.createElement('footer');
    actions.className = 'card-footer board-card-actions d-flex align-items-center gap-2 p-3';
    actions.append(
      this.createAction('Edit', 'edit', boardId, title.textContent, 'btn btn-outline-secondary btn-sm', 'bi-pencil'),
      this.createAction('Host', 'host', boardId, title.textContent, 'btn btn-outline-primary btn-sm', 'bi-broadcast-pin'),
      this.createAction('Delete', 'delete', boardId, title.textContent, 'btn btn-outline-danger btn-sm board-card-delete', 'bi-trash3')
    );

    body.append(title, preview);
    card.append(body, actions);
    column.append(card);
    return column;
  }

  createBoardPreview(board) {
    const preview = document.createElement('div');
    const columns = Math.max(board.categories.length, 1);
    const rows = Math.max(board.points.length, 1);
    preview.className = 'board-preview';
    preview.style.setProperty('--preview-columns', columns);
    preview.style.setProperty('--preview-rows', rows);
    preview.setAttribute('role', 'img');
    preview.setAttribute('aria-label', `Preview of ${board.title.trim() || 'Untitled board'}`);

    // Show category names and point values in a small board view.
    board.categories.forEach(category => {
      const cell = document.createElement('span');
      cell.className = 'board-preview-cell board-preview-category';
      cell.textContent = category.name.trim() || 'Category';
      preview.append(cell);
    });

    board.points.forEach(points => {
      board.categories.forEach(() => {
        const cell = document.createElement('span');
        cell.className = 'board-preview-cell board-preview-points';
        cell.textContent = points;
        preview.append(cell);
      });
    });

    return preview;
  }

  createAction(label, action, boardId, boardTitle, className, icon) {
    const button = document.createElement('button');
    button.className = className;
    button.type = 'button';
    button.dataset.boardAction = action;
    button.dataset.boardId = boardId;
    button.setAttribute('aria-label', `${label} ${boardTitle}`);
    button.title = `${label} ${boardTitle}`;

    const iconElement = document.createElement('i');
    iconElement.className = `bi ${icon}${action === 'delete' ? '' : ' me-1'}`;
    iconElement.setAttribute('aria-hidden', 'true');
    button.append(iconElement);

    if (action !== 'delete') {
      button.append(document.createTextNode(label));
    }

    return button;
  }

  handleCardAction(event) {
    const button = event.target.closest('[data-board-action]');
    if (!button) {
      return;
    }

    const { boardAction, boardId } = button.dataset;
    if (boardAction === 'delete') {
      this.deleteBoard(boardId);
      return;
    }

    this.openBoard(boardId, boardAction === 'host');
  }

  createBoard() {
    try {
      const boardId = this.library.create(Board.createDefault().toJSON());
      this.openBoard(boardId);
    } catch (error) {
      window.alert('Could not save a new board in this browser.');
    }
  }

  openBoard(boardId, shouldHost = false) {
    this.library.setActiveBoardId(boardId);
    const query = new URLSearchParams({ board: boardId });
    if (shouldHost) {
      query.set('host', '1');
    }

    window.location.assign(`/?${query.toString()}`);
  }

  deleteBoard(boardId) {
    const record = this.library.get(boardId);
    const board = record ? Board.fromJSON(record.board) : null;
    const title = board?.title.trim() || 'Untitled board';
    if (!window.confirm(`Delete “${title}”?`)) {
      return;
    }

    this.library.delete(boardId);
    this.render();
  }
}

export { BoardLibraryPageController };