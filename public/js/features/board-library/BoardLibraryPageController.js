import { Board } from '../board-editor/models/Board.js';
import { BoardLibraryService } from '../../shared/services/BoardLibraryService.js';
import { FolderLibraryService } from '../../shared/services/FolderLibraryService.js';
import { LocalStorageService } from '../../shared/services/LocalStorageService.js';
import { accessibility } from '../../shared/ui/Accessibility.js';
import { askForText } from '../../shared/ui/askForText.js';
import { PointerDrag } from '../../shared/ui/PointerDrag.js';

const titleOf = record => (record?.board.title || '').trim() || 'Untitled board';

// Every folder shows its boards, so boards can be dragged between folders and the page.
class BoardLibraryPageController {
  constructor() {
    this.library = new BoardLibraryService();
    this.library.migrateLegacyBoard(new LocalStorageService().load());
    this.folders = new FolderLibraryService(this.library);
    this.main = document.querySelector('.boards-main');
    this.list = document.querySelector('#board-list');
    this.folderList = document.querySelector('#folder-list');

    document.querySelector('#new-board').addEventListener('click', () => this.createBoard());
    document.querySelector('#empty-create-board').addEventListener('click', () => this.createBoard());
    document.querySelector('#new-folder').addEventListener('click', () => this.createFolder());
    // Going back in the browser may show an old copy of this page.
    window.addEventListener('pageshow', event => { if (event.persisted) this.render(); });

    this.main.addEventListener('contextmenu', event => this.openMenu(event));
    this.drag = new PointerDrag(this.main, {
      item: '.board-item, .folder-panel',
      ignore: 'button:not([data-draggable]), .dropdown-menu',
      scale: 0.5,
      animates: () => !accessibility.reducesMotion,
      findTarget: (...pointer) => this.findTarget(...pointer),
      onDrop: (item, target, rect) => this.drop(item, target, rect)
    });

    this.render();
    this.showFolder(new URLSearchParams(window.location.search).get('folder'));
  }

  render() {
    const folders = this.folders.list();
    const loose = this.folders.looseBoards();
    this.folderList.replaceChildren(...folders.map((folder, index) => this.createFolderPanel(folder, index, folders.length)));
    this.list.replaceChildren(...loose.map((record, index) => this.createBoardCard(record, { index, records: loose })));

    const total = this.library.list().length;
    document.querySelector('#empty-state').classList.toggle('d-none', total > 0 || folders.length > 0);
    document.querySelector('#loose-title').classList.toggle('d-none', !folders.length);
    document.querySelector('#loose-empty').classList.toggle('d-none', !folders.length || loose.length > 0);
  }

  // Coming back from the editor, bring the folder that was open into view.
  showFolder(folderId) {
    if (this.folders.get(folderId)?.isCollapsed) {
      this.folders.setCollapsed(folderId, false);
      this.render();
    }
    const panel = folderId && this.main.querySelector(`.folder-panel[data-folder="${CSS.escape(folderId)}"]`);
    if (panel) panel.scrollIntoView({ block: 'center', behavior: 'instant' });
  }

  // Right-clicking opens the same menu as the button with three dots, next to the pointer.
  openMenu(event) {
    const item = event.target.closest('.board-item, .folder-panel');
    if (!item || event.pointerType === 'touch' || this.drag.drag || event.target.closest('.dropdown-menu')) return;
    event.preventDefault();
    const { Dropdown } = window.bootstrap;
    this.main.querySelectorAll('.card-menu > .show[data-bs-toggle]').forEach(open => Dropdown.getInstance(open)?.hide());
    const toggle = [...item.querySelectorAll('.card-menu > [data-bs-toggle]')].find(button => button.closest('.board-item, .folder-panel') === item);
    const { clientX: x, clientY: y } = event;
    Dropdown.getInstance(toggle)?.dispose();
    const menu = new Dropdown(toggle, { reference: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } });
    toggle.addEventListener('hidden.bs.dropdown', () => window.setTimeout(() => menu._element && menu.dispose()), { once: true });
    menu.show();
  }

  /* Dragging */

  findTarget(x, y, item, landing) {
    const under = document.elementFromPoint(x, y);
    if (!under || !this.main.contains(under) || landing.contains(under)) return null;
    const panel = under.closest('.folder-panel');
    if (item.matches('.folder-panel')) {
      return panel ? this.beside(panel, y > panel.getBoundingClientRect().top + panel.offsetHeight / 2) : null;
    }

    const card = under.closest('.board-item');
    if (card) {
      const part = this.partOf(card, x, y);
      // The middle of a board outside a folder means "make a folder from these two".
      if (!panel && part >= 0.25 && part < 0.75) return { onto: card };
      return this.beside(card, part >= 0.5);
    }
    if (panel?.matches('.is-collapsed')) return { onto: panel };
    // Dropped on the title bar of a folder, a board goes last.
    if (under.closest('.folder-panel-header')) return { list: panel.querySelector('.board-grid'), before: null };
    return this.nearestPlace(x, y, panel ? panel.querySelector('.board-grid') : this.list, landing);
  }

  beside(element, isAfter) {
    let before = element;
    if (isAfter) {
      do before = before.nextElementSibling;
      while (before?.matches('.is-drag-source, .drag-ghost, .drag-landing'));
    }
    return { list: element.parentElement, before };
  }

  // How far the pointer is across a card, from 0 to 1. Cards that fill the row are measured downwards.
  partOf(card, x, y) {
    const rect = card.getBoundingClientRect();
    const isGrid = rect.width < card.parentElement.clientWidth * 0.7;
    return isGrid ? (x - rect.left) / rect.width : (y - rect.top) / rect.height;
  }

  // Between the cards of a group, a board goes beside the closest one.
  nearestPlace(x, y, list, landing) {
    const distance = card => {
      const rect = card.getBoundingClientRect();
      return Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
    };
    const cards = [...list.querySelectorAll('.board-item:not(.drag-ghost, .is-drag-source)')];
    if (!cards.length) return { list, before: null };
    const closest = cards.sort((left, right) => distance(left) - distance(right))[0];
    return closest === landing ? null : this.beside(closest, this.partOf(closest, x, y) >= 0.5);
  }

  async drop(item, { list, before, onto }, rect) {
    if (item.matches('.folder-panel')) {
      this.save(() => this.folders.moveFolder(item.dataset.folder, before?.dataset.folder), { selector: '.folder-panel', rect, key: item.dataset.folder });
      return;
    }

    const boardId = item.dataset.board;
    if (onto?.matches('.board-item')) {
      await this.combine(onto.dataset.board, boardId, rect);
      return;
    }

    const title = titleOf(this.library.get(boardId));
    const folderId = (onto || list).closest('.folder-panel')?.dataset.folder || null;
    this.save(() => this.folders.moveBoard(boardId, folderId, before?.dataset.board), { rect, key: boardId });
    accessibility.announce(`${title} moved${folderId ? ` in ${this.folders.get(folderId).name}` : ''}.`);
  }

  async combine(targetId, boardId, rect) {
    let folderId = null;
    this.save(() => { folderId = this.folders.combine(targetId, boardId, 'New folder'); }, { rect, key: boardId });
    const folder = folderId && this.folders.get(folderId);
    if (folder) await this.renameFolder(folder, 'Name the new folder');
  }

  // Save, redraw, and let everything glide from its old place to the new one.
  save(change, { rect = null, key = null, selector = '.board-item' } = {}) {
    const keyOf = element => element.dataset.board || element.dataset.folder;
    const old = new Map([...this.main.querySelectorAll(`${selector}:not(.is-drag-source)`)].map(element => [keyOf(element), element.getBoundingClientRect()]));
    if (rect) old.set(key, rect);
    try {
      change();
    } catch (error) {
      window.alert('Could not save this change in this browser.');
    }
    this.render();
    if (accessibility.reducesMotion) return;
    this.main.querySelectorAll(selector).forEach(element => {
      const from = old.get(keyOf(element));
      const to = element.getBoundingClientRect();
      if (!from || !to.width || !from.width || (Math.abs(from.left - to.left) < 1 && Math.abs(from.top - to.top) < 1)) return;
      element.animate(
        [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }],
        { duration: 220, easing: 'cubic-bezier(.2, .7, .25, 1)' }
      );
    });
  }

  /* Folders */

  createFolderPanel(folder, index, count) {
    const records = this.folders.boards(folder.id);
    const panel = document.createElement('section');
    panel.className = `folder-panel${folder.isCollapsed ? ' is-collapsed' : ''}`;
    panel.dataset.folder = folder.id;
    panel.setAttribute('aria-label', `Folder ${folder.name}`);

    const header = document.createElement('header');
    header.className = 'folder-panel-header';
    const title = document.createElement('h2');
    title.innerHTML = `<button class="folder-panel-heading" type="button" data-draggable aria-expanded="${!folder.isCollapsed}">
      <i class="bi bi-chevron-down folder-panel-chevron" aria-hidden="true"></i><i class="bi bi-folder-fill folder-panel-icon" aria-hidden="true"></i><span><span></span><small></small></span></button>`;
    const heading = title.firstElementChild;
    heading.addEventListener('click', () => this.toggleFolder(folder.id, panel));
    heading.querySelector('span span').textContent = folder.name;
    heading.querySelector('small').textContent = records.length > 1
      ? `${records.length} boards, played in this order`
      : records.length ? '1 board' : 'Empty';

    const actions = document.createElement('div');
    actions.className = 'folder-panel-actions';
    const host = this.button('Host folder', 'btn-primary', 'bi-broadcast-pin', () => this.hostFolder(folder.id));
    host.setAttribute('aria-label', `Host folder ${folder.name}`);
    host.disabled = !records.length;
    const add = this.button('Add board', 'btn-secondary', 'bi-plus-lg', () => this.createBoard(folder.id));
    add.setAttribute('aria-label', `Add a new board to ${folder.name}`);
    const ids = this.folders.list().map(item => item.id);
    const move = beforeId => this.save(() => this.folders.moveFolder(folder.id, beforeId), { selector: '.folder-panel' });
    actions.append(host, add, this.menu(`More options for ${folder.name}`, [
      ['Rename', 'bi-pencil', () => this.renameFolder(folder)],
      index > 0 && ['Move up', 'bi-arrow-up', () => move(ids[index - 1])],
      index < count - 1 && ['Move down', 'bi-arrow-down', () => move(ids[index + 2])],
      ['Delete folder, keep boards', 'bi-trash3', () => this.deleteFolder(folder)]
    ]));
    header.append(title, actions);

    const boards = document.createElement('div');
    boards.className = 'board-grid is-compact';
    boards.id = `folder-${folder.id}`;
    heading.setAttribute('aria-controls', boards.id);
    boards.append(...records.map((record, place) => this.createBoardCard(record, { index: place, records, folder })));
    if (!records.length) {
      const empty = document.createElement('p');
      empty.className = 'drop-note';
      empty.textContent = 'Drag boards here, or add a new one.';
      boards.append(empty);
    }
    panel.append(header, boards);
    return panel;
  }

  toggleFolder(folderId, panel) {
    const isCollapsed = !panel.classList.contains('is-collapsed');
    panel.classList.toggle('is-collapsed', isCollapsed);
    panel.querySelector('.folder-panel-heading').setAttribute('aria-expanded', String(!isCollapsed));
    try {
      this.folders.setCollapsed(folderId, isCollapsed);
    } catch (error) {
      // It is still folded on this page.
    }
  }

  async createFolder() {
    const name = await askForText({ title: 'New folder', label: 'Folder name', action: 'Create' });
    if (name) this.save(() => this.folders.create(name));
  }

  async renameFolder(folder, title = 'Rename folder') {
    const name = await askForText({ title, label: 'Folder name', value: folder.name });
    if (name) this.save(() => this.folders.rename(folder.id, name));
  }

  deleteFolder(folder) {
    if (folder.boardIds.length && !window.confirm(`Delete the folder “${folder.name}”? Its boards are kept.`)) return;
    this.save(() => this.folders.delete(folder.id));
  }

  hostFolder(folderId) {
    window.location.assign(`/?${new URLSearchParams({ folder: folderId, host: '1' })}`);
  }

  /* Boards */

  createBoardCard(record, { index, records, folder = null }) {
    const board = Board.fromJSON(record.board);
    const name = titleOf(record);
    const card = document.createElement('article');
    card.className = 'card board-library-card board-item';
    card.dataset.board = record.id;

    // The whole card opens the board. The link makes that work for keyboards and new tabs too.
    const title = document.createElement('h2');
    title.className = 'card-title board-card-title';
    const link = document.createElement('a');
    link.href = `/?${new URLSearchParams({ board: record.id })}`;
    link.textContent = folder ? `${index + 1}. ${name}` : name;
    link.setAttribute('aria-label', `Edit ${name}`);
    title.append(link);
    card.title = `Edit ${name}`;
    card.addEventListener('click', event => {
      if (!event.target.closest('button, a, .card-menu')) this.openBoard(record.id);
    });

    const body = document.createElement('div');
    body.className = 'card-body board-card-body';
    body.append(title, this.createBoardPreview(board));

    const actions = document.createElement('footer');
    actions.className = 'card-footer board-card-actions d-flex align-items-center gap-2';
    const host = this.button('Host', 'btn-secondary', 'bi-broadcast-pin', () => this.openBoard(record.id, true));
    host.setAttribute('aria-label', `Host ${name}`);

    // The menu does everything dragging does, for keyboards and assistive tools.
    const move = (folderId, beforeId) => this.save(() => this.folders.moveBoard(record.id, folderId, beforeId));
    const place = folder?.id || null;
    actions.append(host, this.menu(`More options for ${name}`, [
      index > 0 && ['Move earlier', 'bi-arrow-left', () => move(place, records[index - 1].id)],
      index < records.length - 1 && ['Move later', 'bi-arrow-right', () => move(place, records[index + 2]?.id)],
      folder && ['Take out of folder', 'bi-box-arrow-up', () => move(null)],
      ...this.folders.list().filter(item => item.id !== place).map(item => [`Move to ${item.name}`, 'bi-folder', () => move(item.id)]),
      ['Move to a new folder', 'bi-folder-plus', async () => {
        const folderName = await askForText({ title: 'New folder', label: 'Folder name', action: 'Create' });
        if (folderName) this.save(() => this.folders.moveBoard(record.id, this.folders.create(folderName)));
      }],
      ['Delete board', 'bi-trash3', () => this.deleteBoard(record.id), 'text-danger']
    ]));

    card.append(body, actions);
    return card;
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

  createBoard(folderId = null) {
    try {
      const boardId = this.library.create(Board.createDefault().toJSON());
      if (folderId) this.folders.moveBoard(boardId, folderId);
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
    if (!window.confirm(`Delete “${titleOf(this.library.get(boardId))}”?`)) {
      return;
    }

    this.save(() => this.library.delete(boardId));
  }

  /* Small parts */

  button(label, className, icon, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn ${className}`;
    button.innerHTML = `<i class="bi ${icon} me-1" aria-hidden="true"></i>`;
    button.append(label);
    button.addEventListener('click', onClick);
    return button;
  }

  // Entries are [label, icon, action, className]. Empty entries are left out.
  menu(label, entries) {
    const wrap = document.createElement('div');
    wrap.className = 'dropdown card-menu';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn btn-secondary';
    toggle.dataset.bsToggle = 'dropdown';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', label);
    toggle.title = 'More options';
    toggle.innerHTML = '<i class="bi bi-three-dots" aria-hidden="true"></i>';
    const menu = document.createElement('ul');
    menu.className = 'dropdown-menu dropdown-menu-end';
    entries.filter(Boolean).forEach(([text, icon, onClick, className = '']) => {
      const item = document.createElement('li');
      const button = this.button(text, '', icon, onClick);
      button.className = `dropdown-item ${className}`;
      item.append(button);
      menu.append(item);
    });
    wrap.append(toggle, menu);
    return wrap;
  }
}

export { BoardLibraryPageController };