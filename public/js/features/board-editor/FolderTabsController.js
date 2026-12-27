import { FolderLibraryService } from '../../shared/services/FolderLibraryService.js';
import { accessibility } from '../../shared/ui/Accessibility.js';
import { PointerDrag } from '../../shared/ui/PointerDrag.js';
import { askToChoose } from '../../shared/ui/askToChoose.js';
import { Board } from './models/Board.js';

// Switch between and arrange all the boards of a folder without leaving the editor.
class FolderTabsController {
  constructor(app) {
    this.app = app;
    this.folders = new FolderLibraryService(app.library);
    this.element = document.querySelector('#folder-tabs');
    this.element.addEventListener('keydown', event => this.handleKey(event));
    this.drag = new PointerDrag(this.element, {
      item: '[data-tab-board]',
      ignore: '.folder-tab-remove',
      animates: () => !accessibility.reducesMotion,
      scroller: this.element,
      findTarget: (x, y, item, landing) => this.findTarget(x, landing),
      onDrop: (item, { before }) => this.move(item.dataset.tabBoard, before?.dataset.tabBoard)
    });
    window.addEventListener('popstate', () => {
      const boardId = new URLSearchParams(window.location.search).get('board');
      if (boardId) this.open(boardId, null);
      // The board from that page may have been deleted since.
      if (boardId !== app.activeBoardId) this.setUrl(app.activeBoardId, 'replace');
    });
  }

  get folder() {
    return this.app.activeBoardId ? this.folders.folderOf(this.app.activeBoardId) : null;
  }

  tab(boardId) {
    return this.element.querySelector(`[data-tab-board="${CSS.escape(boardId)}"]`);
  }

  render() {
    const app = this.app;
    const folder = app.hostGame || app.playerGame ? null : this.folder;
    this.element.classList.toggle('d-none', !folder);
    if (!folder) return;

    const focused = document.activeElement?.closest('[data-tab-board]')?.dataset.tabBoard;
    const { scrollLeft } = this.element;
    const name = document.createElement('span');
    name.className = 'folder-tabs-name';
    name.innerHTML = '<i class="bi bi-folder2-open" aria-hidden="true"></i> ';
    name.append(folder.name);
    const tabs = this.folders.boards(folder.id).map((record, index) => {
      const isCurrent = record.id === app.activeBoardId;
      const title = (isCurrent ? app.board.title : record.board.title || '').trim() || 'Untitled board';
      const tab = document.createElement('span');
      tab.className = `folder-tab${isCurrent ? ' is-current' : ''}`;
      tab.dataset.tabBoard = record.id;
      const open = this.button(`${index + 1}. ${title}`, 'folder-tab-open', () => this.open(record.id));
      open.title = 'Drag to change the order';
      open.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Delete');
      if (isCurrent) open.setAttribute('aria-current', 'page');
      const remove = this.button('', 'folder-tab-remove', () => this.remove(record.id, title));
      remove.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';
      remove.title = 'Remove this board';
      remove.setAttribute('aria-label', `Remove ${title}`);
      tab.append(open, remove);
      return tab;
    });
    const add = this.button('Add board', 'btn btn-secondary folder-tab-add', () => this.addBoard(folder.id));
    add.insertAdjacentHTML('afterbegin', '<i class="bi bi-plus-lg" aria-hidden="true"></i>');
    this.element.replaceChildren(name, ...tabs, add);
    this.element.scrollLeft = scrollLeft;
    if (focused) this.tab(focused)?.firstElementChild.focus({ preventScroll: true });
  }

  button(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  // Each board has its own address. "push" lets the browser's back button return to the last one.
  setUrl(boardId, mode) {
    const url = `/?${new URLSearchParams({ board: boardId })}`;
    if (mode === 'push') window.history.pushState({}, '', url);
    if (mode === 'replace') window.history.replaceState({}, '', url);
  }

  // Take a board out of the folder, or delete it. Its neighbour opens when it was the open board.
  async remove(boardId, title) {
    const app = this.app;
    const { folder } = this;
    const choice = await askToChoose({
      title: `Remove “${title}”?`,
      text: `You can take it out of ${folder.name} and keep it on Your boards, or delete it for good.`,
      choices: [
        { label: 'Take out of folder', value: 'out', icon: 'bi-box-arrow-up', className: 'btn-secondary' },
        { label: 'Delete board', value: 'delete', icon: 'bi-trash3', className: 'btn-danger' }
      ]
    });
    if (!choice) return;

    if (boardId === app.activeBoardId) {
      const index = folder.boardIds.indexOf(boardId);
      const neighbour = folder.boardIds[index + 1] || folder.boardIds[index - 1];
      if (neighbour) {
        this.open(neighbour, 'replace');
        // It could not be saved, so nothing is removed either.
        if (app.activeBoardId === boardId) return;
      }
    }

    try {
      if (choice === 'delete') app.library.delete(boardId);
      else this.folders.moveBoard(boardId, null);
    } catch (error) {
      app.showToast('Could not save this change in this browser.');
      return;
    }
    if (choice === 'delete' && boardId === app.activeBoardId) {
      window.location.replace('/boards');
      return;
    }
    app.histories.delete(boardId);
    this.render();
    app.showToast(choice === 'delete' ? `${title} was deleted.` : `${title} was taken out of ${folder.name}.`);
  }

  // Slide to another board without loading the page again.
  open(boardId, historyMode = 'push') {
    const app = this.app;
    if (boardId === app.activeBoardId || app.hostGame || app.playerGame || !app.library.get(boardId)) return;
    // Stay on this board when its last changes could not be saved.
    if (app.saveBoard() === false) return;
    const ids = this.folder?.boardIds || [];
    const direction = ids.indexOf(boardId) < ids.indexOf(app.activeBoardId) ? -1 : 1;
    this.setUrl(boardId, historyMode);
    app.switchBoard(boardId, direction);
    this.tab(boardId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    accessibility.announce(`Editing ${app.board.title.trim() || 'Untitled board'}`);
  }

  addBoard(folderId) {
    const app = this.app;
    if (app.saveBoard() === false) return;
    try {
      const boardId = app.library.create(Board.createDefault().toJSON());
      this.folders.moveBoard(boardId, folderId);
      this.open(boardId);
    } catch (error) {
      app.showToast('Could not save a new board in this browser.');
    }
  }

  findTarget(x, landing) {
    const tabs = [...this.element.querySelectorAll('[data-tab-board]:not(.drag-ghost, .drag-landing, .is-drag-source)')];
    // A tab gives way once the pointer passes its middle.
    const middle = tab => {
      const rect = tab.getBoundingClientRect();
      return rect.left + rect.width / 2;
    };
    const own = landing.getBoundingClientRect();
    if (x >= own.left && x <= own.right) return null;
    const next = tabs.find(tab => x < middle(tab));
    return { list: this.element, before: next || this.element.querySelector('.folder-tab-add') };
  }

  move(boardId, beforeId) {
    try {
      this.folders.moveBoard(boardId, this.folder.id, beforeId);
    } catch (error) {
      this.app.showToast('Could not save the new order in this browser.');
    }
    this.render();
    const place = this.folder.boardIds.indexOf(boardId) + 1;
    accessibility.announce(`Moved to position ${place} of ${this.folder.boardIds.length}`);
  }

  // Alt and an arrow key move the focused tab. Delete removes it.
  handleKey(event) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const tab = event.target.closest('[data-tab-board]');
    const boardId = tab?.dataset.tabBoard;
    if (tab && event.key === 'Delete') tab.querySelector('.folder-tab-remove').click();
    if (!step || !boardId || !event.altKey) return;
    event.preventDefault();
    const ids = this.folder.boardIds;
    const index = ids.indexOf(boardId);
    if (!ids[index + step]) return;
    this.move(boardId, step < 0 ? ids[index - 1] : ids[index + 2]);
  }
}

export { FolderTabsController };