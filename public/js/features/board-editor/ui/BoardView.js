import { MAX_CATEGORIES, MAX_ROWS } from '../models/Board.js';
import { BoardReorderController } from '../BoardReorderController.js';
import { BoardMenu } from './BoardMenu.js';
import { clueSummary } from './clueSummary.js';
import { clearPlaceholderOnFocus } from '../../../shared/ui/PlaceholderFocusBehavior.js';

class BoardView {
  constructor(root, options = {}) {
    this.root = root;
    this.viewport = root.closest('.board-viewport');
    this.frame = root.closest('.board-frame');
    this.onOpenClue = options.onOpenClue || (() => {});
    this.onAddRow = options.onAddRow || (() => {});
    this.onAddColumn = options.onAddColumn || (() => {});
    this.onBoardChange = options.onBoardChange || (() => {});
    this.activeCell = null;
    this.menu = new BoardMenu();
    this.reorder = new BoardReorderController(this);
    this.frame.addEventListener('pointerover', event => this.handlePointerOver(event));
    this.frame.addEventListener('pointerleave', () => this.highlight(null));
    this.viewport.addEventListener('scroll', () => this.menu.close(), { passive: true });
    this.root.addEventListener('keydown', event => this.handleKey(event));
    new ResizeObserver(() => this.measureView()).observe(this.viewport);
    this.root.addEventListener('contextmenu', event => this.handleContextMenu(event));
    this.root.addEventListener('focusin', event => this.handleFocus(event));
  }

  render(board, state = {}, options = {}) {
    const shouldAnimateLayout = options.animateLayout !== false && !state.previewing && !state.liveGame;
    const previousPositions = shouldAnimateLayout
      ? this.reorder.capturePositions()
      : new Map();
    this.reorder.clearLayoutAnimation();
    const focusKey = this.root.contains(document.activeElement)
      ? document.activeElement.closest('[data-move-key]')?.dataset.moveKey
      : null;
    this.board = board;
    this.state = state;
    this.menu.close();
    const isEditing = !state.liveGame && !this.isEditorLocked();
    this.frame.classList.toggle('is-editing', isEditing);
    this.root.classList.toggle('is-editing', isEditing);
    this.root.replaceChildren();
    this.root.classList.toggle('is-live-game', Boolean(state.liveGame));
    this.root.style.setProperty('--category-count', board.categories.length);
    this.root.style.setProperty('--row-count', board.points.length);

    this.renderCorner();
    board.categories.forEach((category, columnIndex) => {
      this.renderCategoryHeader(category, columnIndex);
    });

    board.points.forEach((value, rowIndex) => {
      const rowId = board.rowIds[rowIndex];
      this.renderPointHeader(value, rowIndex);
      board.categories.forEach((category, columnIndex) => {
        this.renderClueTile(category, columnIndex, rowIndex, value, rowId);
      });
    });

    if (isEditing) {
      this.renderAddControls();
      this.measureView();
    }
    if (shouldAnimateLayout) {
      this.reorder.animateLayout(previousPositions);
    }
    this.highlight(this.activeCell);
    if (options.savedClueId) {
      this.tile(options.savedClueId)?.classList.add('is-just-saved');
    }
    if (focusKey?.startsWith('clue:')) {
      this.root.querySelector(`.clue-tile[data-move-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
    }
  }

  tile(clueId) {
    return this.root.querySelector(`.clue-tile[data-clue-id="${CSS.escape(clueId)}"]`);
  }

  // Right-clicking a category or its points opens the same menu as its ⋯ button.
  handleContextMenu(event) {
    const header = event.target.closest('.category-header, .point-header');
    if (!header || !this.root.classList.contains('is-editing')) return;
    // A finger held on a text being typed is there to select or paste.
    if (event.pointerType === 'touch' && event.target === document.activeElement) return;
    event.preventDefault();
    if (this.reorder.reorderDrag) return;
    this.openMenu(header, { x: event.clientX, y: event.clientY });
  }

  openMenu(header, point) {
    const { rowId, categoryId } = header.dataset;
    this.menu.open(
      header.querySelector('[data-action="open-menu"]'),
      rowId ? this.rowMenu(rowId) : this.columnMenu(categoryId),
      point
    );
  }

  // What is reached by keyboard must not stay under the pinned headers or the add buttons.
  handleFocus({ target }) {
    if (!this.root.classList.contains('is-editing') || !target.matches(':focus-visible')) return;
    const cell = target.closest('.clue-tile, .category-header, .point-header');
    if (!cell) return;
    const { rowId, categoryId } = cell.dataset;
    if (rowId) this.reveal({ rowId });
    if (categoryId) this.reveal({ categoryId });
  }

  // Arrow keys walk over the board. With Alt they move the row or category instead.
  handleKey(event) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const tile = event.target.closest('.clue-tile');
    if (!step || !tile || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const { categoryId, rowId } = tile.dataset;
    const column = this.board.categories.findIndex(category => category.id === categoryId) + step[0];
    const row = this.board.rowIds.indexOf(rowId) + step[1];
    if (column < 0 || row < 0 || column >= this.board.categories.length || row >= this.board.points.length) return;

    if (!event.altKey) {
      this.tile(this.board.clueId(this.board.categories[column].id, row))?.focus({ preventScroll: true });
    } else if (step[0]) {
      this.reorder.moveCategory(categoryId, this.board.categories[column].id);
    } else {
      this.reorder.moveRow(rowId, row);
    }
  }

  renderCorner() {
    const corner = document.createElement('div');
    corner.className = 'board-corner';
    if (!this.state.liveGame) {
      const clues = this.board.categories.flatMap(category => category.clues);
      const ready = clues.filter(clue => clueSummary(clue).state === 'is-complete').length;
      corner.innerHTML = `<strong>${ready}/${clues.length}</strong><span>ready</span>`;
      corner.title = `${ready} of ${clues.length} clues are ready`;
    }
    this.root.append(corner);
  }

  renderCategoryHeader(category, columnIndex) {
    const header = document.createElement('div');
    header.className = 'category-header';
    header.dataset.categoryId = category.id;
    header.dataset.moveKey = `category-header:${category.id}`;
    this.root.append(header);

    if (this.state.liveGame) {
      const name = document.createElement('span');
      name.className = 'category-name';
      name.textContent = category.name || `Category ${columnIndex + 1}`;
      header.append(name);
      return;
    }

    const label = `category ${columnIndex + 1}`;
    const field = document.createElement('label');
    field.className = 'category-field';
    const name = document.createElement('textarea');
    name.className = 'category-name';
    name.rows = 1;
    name.maxLength = 40;
    name.placeholder = 'Category name';
    name.value = category.name;
    name.setAttribute('aria-label', `Category ${columnIndex + 1} name`);
    clearPlaceholderOnFocus(name);
    // The field repeats its text behind the box, so the box grows to a second line by itself.
    const fit = () => { field.dataset.text = name.value || 'Category name'; };
    fit();
    name.addEventListener('input', () => {
      if (/[\r\n]/.test(name.value)) name.value = name.value.replace(/[\r\n]+/g, ' ');
      fit();
      this.board.setCategoryName(category.id, name.value);
      this.onBoardChange(false, { recordHistory: false });
    });
    name.addEventListener('change', () => this.onBoardChange(false));
    // Enter goes on to the next category, so all names can be typed in one go.
    name.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      const next = this.root.querySelectorAll('.category-name')[columnIndex + (event.shiftKey ? -1 : 1)];
      if (next) next.focus();
      else name.blur();
    });
    field.append(name);

    header.append(this.createHandles({
      drag: 'drag-category',
      icon: 'bi-grip-horizontal',
      label
    }), field);
  }

  renderPointHeader(value, rowIndex) {
    const header = document.createElement('div');
    header.className = 'point-header';
    header.dataset.rowIndex = rowIndex;
    header.dataset.rowId = this.board.rowIds[rowIndex];
    header.dataset.moveKey = `point-tier:${rowIndex}`;
    this.root.append(header);
    if (this.state.liveGame) return;

    const valueInput = document.createElement('input');
    valueInput.className = 'point-value';
    valueInput.type = 'number';
    valueInput.step = '1';
    valueInput.value = value;
    valueInput.setAttribute('aria-label', `Points for row ${rowIndex + 1}`);
    valueInput.addEventListener('change', () => {
      const rawValue = valueInput.value.trim();
      const nextValue = Number(rawValue);
      if (!rawValue || !Number.isFinite(nextValue)) {
        valueInput.value = this.board.points[rowIndex];
        return;
      }
      if (nextValue === this.board.points[rowIndex]) return;

      this.board.setPointValue(rowIndex, nextValue);
      this.onBoardChange(true);
    });
    valueInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        valueInput.blur();
      }
    });

    header.append(valueInput, this.createHandles({
      drag: 'drag-row',
      icon: 'bi-grip-vertical',
      label: `row ${rowIndex + 1}`
    }));
  }

  // The grip and the menu button that every row and category carries in its own header.
  createHandles({ drag, icon, label }) {
    const handles = document.createElement('div');
    handles.className = 'header-handles';
    const grip = this.createIconButton(icon, `Drag to move ${label}`, drag);
    // Dragging needs a pointer. By keyboard the menu does the same.
    grip.tabIndex = -1;
    const more = this.createIconButton('bi-three-dots', `Options for ${label}`, 'open-menu');
    more.setAttribute('aria-haspopup', 'menu');
    more.addEventListener('click', () => {
      if (this.menu.button === more) this.menu.close();
      else this.openMenu(more.closest('.category-header, .point-header'));
    });
    handles.append(grip, more);
    return handles;
  }

  columnMenu(categoryId) {
    const index = this.board.categories.findIndex(category => category.id === categoryId);
    const last = this.board.categories.length - 1;
    const moveTo = target => this.reorder.moveCategory(categoryId, this.board.categories[target].id);
    const insert = target => {
      this.board.insertCategory(target);
      this.onBoardChange(true);
      this.reveal({ categoryId: this.board.categories[target].id });
      this.root.querySelectorAll('.category-name')[target].focus({ preventScroll: true });
    };
    return [
      { label: 'Move left', icon: 'bi-arrow-left', disabled: index === 0, run: () => moveTo(index - 1), focus: { categoryId } },
      { label: 'Move right', icon: 'bi-arrow-right', disabled: index === last, run: () => moveTo(index + 1), focus: { categoryId } },
      null,
      { label: 'Insert category left', icon: 'bi-plus-lg', disabled: !this.board.canAddCategory, run: () => insert(index) },
      { label: 'Insert category right', icon: 'bi-plus-lg', disabled: !this.board.canAddCategory, run: () => insert(index + 1) },
      null,
      { label: 'Delete category', icon: 'bi-trash3', danger: true, disabled: last === 0, run: () => this.deleteCategory(categoryId) }
    ].map(item => item && this.keepFocus(item));
  }

  rowMenu(rowId) {
    const index = this.board.rowIds.indexOf(rowId);
    const last = this.board.points.length - 1;
    const insert = target => {
      this.board.insertRow(target);
      this.onBoardChange(true);
      this.reveal({ rowId: this.board.rowIds[target] });
    };
    return [
      { label: 'Move up', icon: 'bi-arrow-up', disabled: index === 0, run: () => this.reorder.moveRow(rowId, index - 1), focus: { rowId } },
      { label: 'Move down', icon: 'bi-arrow-down', disabled: index === last, run: () => this.reorder.moveRow(rowId, index + 1), focus: { rowId } },
      null,
      { label: 'Insert row above', icon: 'bi-plus-lg', disabled: !this.board.canAddRow, run: () => insert(index) },
      { label: 'Insert row below', icon: 'bi-plus-lg', disabled: !this.board.canAddRow, run: () => insert(index + 1) },
      null,
      { label: 'Delete row', icon: 'bi-trash3', danger: true, disabled: last === 0, run: () => this.deleteRow(rowId) }
    ].map(item => item && this.keepFocus(item));
  }

  // After a move the same row or category stays in view and keeps the focus.
  keepFocus({ focus, run, ...item }) {
    return {
      ...item,
      run: () => {
        run();
        if (!focus) return;
        this.reveal(focus);
        this.header(focus)?.querySelector('[data-action="open-menu"]').focus({ preventScroll: true });
      }
    };
  }

  header({ rowId, categoryId }) {
    return rowId
      ? this.root.querySelector(`.point-header[data-row-id="${CSS.escape(rowId)}"]`)
      : this.root.querySelector(`.category-header[data-category-id="${CSS.escape(categoryId)}"]`);
  }

  // Scroll just far enough to show a whole row or category between the pinned edges.
  reveal({ rowId, categoryId }) {
    const header = this.header({ rowId, categoryId });
    if (!header) return;
    const { start, end } = this.visibleArea(rowId ? 'y' : 'x');
    const size = rowId ? header.offsetHeight : header.offsetWidth;
    const position = rowId
      ? header.offsetTop - this.viewport.scrollTop
      : header.offsetLeft - this.viewport.scrollLeft;
    const change = position < start ? position - start : Math.max(0, position + size - end);
    this.viewport.scrollBy({ [rowId ? 'top' : 'left']: change, behavior: 'instant' });
  }

  // The part of the scrolling area that the pinned headers and the add buttons leave free.
  visibleArea(axis) {
    const corner = this.root.querySelector('.board-corner');
    const style = getComputedStyle(this.root);
    const gap = parseFloat(style.rowGap) || 0;
    const isRow = axis === 'y';
    const strip = this.root.querySelector(isRow ? '.add-row-control' : '.add-column-control');
    const inset = parseFloat(isRow ? style.paddingTop : style.paddingLeft) || 0;
    const space = strip ? parseFloat(getComputedStyle(strip)[isRow ? 'marginTop' : 'marginLeft']) || 0 : 0;
    const viewportSize = isRow ? this.viewport.clientHeight : this.viewport.clientWidth;
    return {
      start: inset + (isRow ? corner.offsetHeight : corner.offsetWidth) + gap,
      end: viewportSize - inset - (strip ? (isRow ? strip.offsetHeight : strip.offsetWidth) + space + gap : 0)
    };
  }

  deleteCategory(categoryId) {
    const category = this.board.getCategory(categoryId);
    const hadContent = Boolean(category.name) || category.clues.some(clue => this.hasContent(clue));
    this.board.removeCategory(categoryId);
    this.onBoardChange(true, {
      animateLayout: false,
      message: hadContent ? 'Category deleted. Use Undo to bring it back.' : ''
    });
  }

  deleteRow(rowId) {
    const index = this.board.rowIds.indexOf(rowId);
    const hadContent = this.board.categories.some(category => this.hasContent(category.clues[index]));
    this.board.removeRow(index);
    this.onBoardChange(true, {
      animateLayout: false,
      message: hadContent ? 'Row deleted. Use Undo to bring it back.' : ''
    });
  }

  renderClueTile(category, columnIndex, rowIndex, value, rowId) {
    const clue = category.clues[rowIndex];
    const clueId = this.board.clueId(category.id, rowIndex);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'clue-tile';
    tile.dataset.clueId = clueId;
    const isUsed = Boolean(this.state.used?.includes(clueId));
    tile.classList.toggle('is-used', isUsed);
    tile.classList.toggle('can-review', isUsed && Boolean(this.state.canReview));
    // Unavailable tiles stay reachable, so the board can still be explored by keyboard.
    if (this.state.readOnly && !(isUsed && this.state.canReview)) tile.setAttribute('aria-disabled', 'true');
    tile.dataset.categoryId = category.id;
    tile.dataset.rowId = rowId;
    tile.dataset.rowIndex = rowIndex;
    tile.dataset.moveKey = `clue:${category.id}:${rowId}`;
    const place = `${category.name || `Category ${columnIndex + 1}`}, ${value} points`;
    tile.setAttribute('aria-label', isUsed ? `${place}, played` : place);

    if (!this.state.liveGame) {
      this.renderEditorTile(tile, clue, value, place);
      tile.addEventListener('click', () => this.onOpenClue(category.id, rowIndex));
      this.root.append(tile);
      return;
    }

    const points = document.createElement('span');
    points.className = 'clue-points';
    points.textContent = value;
    tile.append(points);

    if (clue.mediaUrl || /\{\{(?:audio|video|youtube):/.test(clue.clue)) {
      const mediaIcon = document.createElement('i');
      mediaIcon.className = `bi ${clue.mediaType === 'audio' ? 'bi-volume-up' : 'bi-play-circle'}`;
      mediaIcon.setAttribute('aria-hidden', 'true');
      tile.append(mediaIcon);
    }

    tile.addEventListener('click', () => {
      this.onOpenClue(category.id, rowIndex);
    });

    this.root.append(tile);
  }

  // Show at a glance what is in a tile and what it still needs.
  renderEditorTile(tile, clue, value, place) {
    const { state, label, text, media } = clueSummary(clue);
    tile.classList.add(state);
    tile.setAttribute('aria-label', `${place}, ${label.toLowerCase()}${clue.dailyDouble ? ', Daily Double' : ''}${text ? `: ${text}` : ''}`);

    const icon = name => `<i class="bi ${name}" aria-hidden="true"></i>`;
    const icons = `${clue.dailyDouble ? `<span class="tile-daily-double" title="Daily Double">${icon('bi-star-fill')}</span>` : ''}${media.map(icon).join('')}`;
    tile.innerHTML = `
      <span class="clue-points"></span>
      ${icons && `<span class="tile-icons">${icons}</span>`}
      ${state === 'is-complete' ? `<span class="tile-ready" title="Ready">${icon('bi-check-circle-fill')}</span>` : ''}
      ${state === 'is-partial' ? `<span class="tile-status">${icon('bi-exclamation-circle-fill')} ${label}</span>` : ''}`;
    tile.querySelector('.clue-points').textContent = value;
  }

  // Two bars along the end of the board. They stay on screen, however large the board gets.
  renderAddControls() {
    const add = (label, className, canAdd, onClick) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `board-add-control ${className}`;
      button.disabled = !canAdd;
      button.innerHTML = '<span></span>';
      button.firstChild.textContent = label;
      if (canAdd) button.firstChild.insertAdjacentHTML('afterbegin', '<i class="bi bi-plus-lg" aria-hidden="true"></i> ');
      button.addEventListener('click', onClick);
      this.root.append(button);
    };
    const { canAddRow, canAddCategory } = this.board;
    add(canAddRow ? 'Add row' : `${MAX_ROWS} rows is the most a board can have`, 'add-row-control', canAddRow, this.onAddRow);
    add(canAddCategory ? 'Add category' : `${MAX_CATEGORIES} categories is the most`, 'add-column-control', canAddCategory, this.onAddColumn);
  }

  // The add bars are as long as the part of the window that shows the board, without its scrollbars.
  // Styles alone cannot tell that size. The bars are left out while measuring, so they never cause
  // a scrollbar themselves.
  measureView() {
    if (!this.root.classList.contains('is-editing')) return;
    this.root.style.setProperty('--view-width', '0px');
    this.root.style.setProperty('--view-height', '0px');
    const { clientWidth, clientHeight } = this.viewport;
    this.root.style.setProperty('--view-width', `${clientWidth}px`);
    this.root.style.setProperty('--view-height', `${clientHeight}px`);
  }

  // Show a row or category that was just added at the end.
  scrollToEnd(axis) {
    this.viewport.scrollTo(axis === 'row'
      ? { top: this.viewport.scrollHeight, behavior: 'instant' }
      : { left: this.viewport.scrollWidth, behavior: 'instant' });
  }

  // Light up the points and the category that belong to the tile under the pointer.
  handlePointerOver(event) {
    if (this.state?.liveGame || this.reorder.reorderDrag?.started) return;
    const cell = event.target.closest('.clue-tile, .category-header, .point-header');
    this.highlight(cell && { rowId: cell.dataset.rowId, categoryId: cell.dataset.categoryId });
  }

  highlight(cell) {
    if (this.reorder.reorderDrag?.started) return;
    this.activeCell = cell;
    this.root.querySelectorAll('.is-active').forEach(element => element.classList.remove('is-active'));
    if (!cell || this.state?.liveGame) return;
    if (cell.rowId) this.header({ rowId: cell.rowId })?.classList.add('is-active');
    if (cell.categoryId) this.header({ categoryId: cell.categoryId })?.classList.add('is-active');
  }

  createIconButton(iconName, label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-button';
    button.dataset.action = action;
    button.title = label;
    button.setAttribute('aria-label', label);

    const icon = document.createElement('i');
    icon.className = `bi ${iconName}`;
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);

    return button;
  }

  hasContent(clue) {
    return Boolean(clue?.clue || clue?.answer || clue?.mediaUrl);
  }

  isEditorLocked() {
    return Boolean(this.state.readOnly || this.state.previewing || this.state.boardLocked);
  }
}

export { BoardView };