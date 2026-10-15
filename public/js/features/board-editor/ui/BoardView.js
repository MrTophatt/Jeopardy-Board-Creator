import { BoardReorderController } from '../BoardReorderController.js';
import { clearPlaceholderOnFocus } from '../../../shared/ui/PlaceholderFocusBehavior.js';

class BoardView {
  constructor(root, options = {}) {
    this.root = root;
    this.onOpenClue = options.onOpenClue || (() => {});
    this.onAddRow = options.onAddRow || (() => {});
    this.onAddColumn = options.onAddColumn || (() => {});
    this.onBoardChange = options.onBoardChange || (() => {});
    this.activeCell = null;
    this.clearSelectionTimer = null;
    this.actionTabs = {
      rows: new Map(),
      columns: new Map()
    };
    this.addControls = {};
    this.reorder = new BoardReorderController(this);
    this.root.addEventListener('pointerover', event => this.handlePointerOver(event));
    this.root.addEventListener('pointerout', event => this.handlePointerOut(event));
    window.addEventListener('resize', () => this.positionActionTabs());
  }

  render(board, state = {}, options = {}) {
    const shouldAnimateLayout = options.animateLayout !== false && !state.previewing;
    const previousPositions = shouldAnimateLayout
      ? this.reorder.capturePositions()
      : new Map();
    this.reorder.clearLayoutAnimation();
    this.board = board;
    this.state = state;
    this.actionTabs = {
      rows: new Map(),
      columns: new Map()
    };
    this.addControls = {};
    this.actionOverlay = null;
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

    this.renderActionTabs();
    if (shouldAnimateLayout) {
      this.reorder.animateLayout(previousPositions);
    }
    this.refreshActiveTabs(false);
  }

  renderCorner() {
    const corner = document.createElement('div');
    corner.className = 'board-corner';
    corner.setAttribute('aria-hidden', 'true');
    this.root.append(corner);
  }

  renderCategoryHeader(category, columnIndex) {
    const header = document.createElement('div');
    header.className = 'category-header';
    header.dataset.categoryId = category.id;
    header.dataset.moveKey = `category-header:${category.id}`;

    const name = document.createElement('input');
    name.className = 'category-name';
    name.type = 'text';
    name.maxLength = 40;
    name.placeholder = 'Enter Category Name';
    name.value = category.name;
    name.readOnly = Boolean(this.state.readOnly || this.state.previewing || this.state.boardLocked);
    clearPlaceholderOnFocus(name);
    name.setAttribute('aria-label', `Category ${columnIndex + 1} name`);
    name.addEventListener('input', () => {
      if (this.isEditorLocked()) {
        name.value = category.name;
        return;
      }

      this.board.setCategoryName(category.id, name.value);
      this.onBoardChange(false, { recordHistory: false });
    });
    name.addEventListener('change', () => {
      if (!this.isEditorLocked()) {
        this.onBoardChange(false);
      }
    });

    header.append(name);
    this.root.append(header);
  }

  renderPointHeader(value, rowIndex) {
    const header = document.createElement('div');
    header.className = 'point-header';
    header.dataset.rowIndex = rowIndex;
    header.dataset.moveKey = `point-tier:${rowIndex}`;

    const valueInput = document.createElement('input');
    valueInput.className = 'point-value';
    valueInput.type = 'number';
    valueInput.step = '1';
    valueInput.value = value;
    valueInput.readOnly = Boolean(this.state.readOnly || this.state.previewing || this.state.boardLocked);
    valueInput.setAttribute('aria-label', `Points for row ${rowIndex + 1}`);
    valueInput.addEventListener('change', () => {
      if (this.isEditorLocked()) {
        valueInput.value = this.board.points[rowIndex];
        return;
      }

      const rawValue = valueInput.value.trim();
      const nextValue = Number(rawValue);

      if (!rawValue || !Number.isFinite(nextValue)) {
        valueInput.value = this.board.points[rowIndex];
        return;
      }

      if (nextValue === this.board.points[rowIndex]) {
        return;
      }

      this.board.setPointValue(rowIndex, nextValue);
      this.onBoardChange(true);
    });
    valueInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        valueInput.blur();
      }
    });

    const adjustments = document.createElement('div');
    adjustments.className = 'point-adjustments';
    adjustments.classList.toggle(
      'd-none',
      Boolean(this.state.readOnly || this.state.previewing || this.state.boardLocked)
    );

    const increment = this.createIconButton('bi-arrow-up-short', 'Increase points by 1', 'increment-points');
    const decrement = this.createIconButton('bi-arrow-down-short', 'Decrease points by 1', 'decrement-points');
    increment.addEventListener('click', () => this.changePointValue(rowIndex, 1));
    decrement.addEventListener('click', () => this.changePointValue(rowIndex, -1));

    adjustments.append(increment, decrement);
    header.append(valueInput, adjustments);
    this.root.append(header);
  }

  renderClueTile(category, columnIndex, rowIndex, value, rowId) {
    const clue = category.clues[rowIndex];
    const clueId = this.board.clueId(category.id, rowIndex);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'clue-tile';
    tile.classList.toggle('has-content', Boolean(clue.clue || clue.answer));
    tile.classList.toggle('is-used', this.state.used?.includes(clueId));
    tile.disabled = Boolean(this.state.readOnly && !this.state.used?.includes(clueId));
    tile.dataset.categoryId = category.id;
    tile.dataset.rowId = rowId;
    tile.dataset.rowIndex = rowIndex;
    tile.dataset.moveKey = `clue:${category.id}:${rowId}`;
    tile.setAttribute('aria-label', `${category.name || `Category ${columnIndex + 1}`}, ${value} points`);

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

  renderActionTabs() {
    if (this.state.readOnly || this.state.previewing || this.state.boardLocked) {
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'board-controls-overlay';

    this.board.rowIds.forEach((rowId, rowIndex) => {
      this.renderRowActionTab(rowId, rowIndex, overlay);
    });
    this.board.categories.forEach((category, columnIndex) => {
      this.renderColumnActionTab(category, columnIndex, overlay);
    });
    this.renderAddControls(overlay);

    this.root.append(overlay);
    this.actionOverlay = overlay;
    this.positionActionTabs();
  }

  renderAddControls(overlay) {
    const addRowButton = this.createAddControl('Add row', 'add-row-control', this.onAddRow);
    const addColumnButton = this.createAddControl('Add column', 'add-column-control', this.onAddColumn);

    overlay.append(addRowButton, addColumnButton);
    this.addControls = {
      row: addRowButton,
      column: addColumnButton
    };
  }

  createAddControl(label, className, onClick) {
    const button = document.createElement('button');
    const glyph = document.createElement('span');
    button.type = 'button';
    button.className = `board-add-control ${className}`;
    glyph.className = 'board-add-glyph';
    glyph.textContent = '+';
    button.append(glyph);
    button.dataset.moveKey = `board-add-control:${className}`;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.addEventListener('click', () => {
      if (!this.isEditorLocked()) {
        onClick();
      }
    });

    return button;
  }

  renderRowActionTab(rowId, rowIndex, overlay) {
    const actionTab = document.createElement('div');
    actionTab.className = 'action-tab row-action-tab';
    actionTab.dataset.rowActionId = rowId;
    actionTab.dataset.rowIndex = rowIndex;
    actionTab.dataset.moveKey = `row-action:${rowId}`;

    const dragHandle = this.createIconButton('bi-grip-vertical', 'Drag to move this row', 'drag-row');

    const removeButton = this.createIconButton('bi-trash3', 'Delete row', 'delete-row');
    removeButton.disabled = Boolean(
      this.state.readOnly || this.state.previewing || this.state.boardLocked || this.board.points.length <= 1
    );
    removeButton.addEventListener('click', () => {
      if (this.isEditorLocked()) {
        return;
      }

      const currentIndex = this.board.rowIds.indexOf(rowId);
      if (currentIndex < 0 || this.board.points.length <= 1) {
        return;
      }

      this.board.removeRow(currentIndex);
      this.onBoardChange(true, { animateLayout: false });
    });

    actionTab.append(dragHandle, removeButton);
    overlay.append(actionTab);
    this.actionTabs.rows.set(rowId, actionTab);
  }

  renderColumnActionTab(category, columnIndex, overlay) {
    const actionTab = document.createElement('div');
    actionTab.className = 'action-tab column-action-tab';
    actionTab.dataset.categoryActionId = category.id;
    actionTab.dataset.columnIndex = columnIndex;
    actionTab.dataset.moveKey = `column-action:${category.id}`;

    const dragHandle = this.createIconButton('bi-grip-horizontal', 'Drag to move this column', 'drag-category');

    const removeButton = this.createIconButton('bi-trash3', 'Delete category', 'delete-category');
    removeButton.disabled = Boolean(
      this.state.readOnly || this.state.previewing || this.state.boardLocked || this.board.categories.length <= 1
    );
    removeButton.addEventListener('click', () => {
      if (this.isEditorLocked()) {
        return;
      }

      if (this.board.categories.length <= 1) {
        return;
      }

      this.board.removeCategory(category.id);
      this.onBoardChange(true, { animateLayout: false });
    });

    actionTab.append(dragHandle, removeButton);
    overlay.append(actionTab);
    this.actionTabs.columns.set(category.id, actionTab);
  }

  positionActionTabs() {
    if (this.reorder.isAnimatingLayout || !this.actionOverlay || !this.board) {
      return;
    }

    const boardRect = this.root.getBoundingClientRect();
    const originLeft = boardRect.left + this.root.clientLeft;
    const originTop = boardRect.top + this.root.clientTop;

    this.actionTabs.rows.forEach((tab, rowId) => {
      const rowTiles = Array.from(this.root.querySelectorAll('.clue-tile')).filter(tile => {
        return tile.dataset.rowId === rowId;
      });
      const pointHeader = Array.from(this.root.querySelectorAll('.point-header')).find(header => {
        return Number(header.dataset.rowIndex) === Number(tab.dataset.rowIndex);
      });
      const lastTile = rowTiles[rowTiles.length - 1];
      if (!lastTile || !pointHeader) {
        return;
      }

      const tileRect = lastTile.getBoundingClientRect();
      const rowRect = pointHeader.getBoundingClientRect();
      const left = tileRect.right - originLeft + 3;
      const top = rowRect.top - originTop + (rowRect.height - tab.offsetHeight) / 2;
      tab.style.left = `${left}px`;
      tab.style.top = `${top}px`;
    });

    this.actionTabs.columns.forEach((tab, categoryId) => {
      const categoryHeader = Array.from(this.root.querySelectorAll('.category-header')).find(header => {
        return header.dataset.categoryId === categoryId;
      });
      const categoryTiles = Array.from(this.root.querySelectorAll('.clue-tile')).filter(tile => {
        return tile.dataset.categoryId === categoryId;
      });
      const lastTile = categoryTiles[categoryTiles.length - 1];
      if (!categoryHeader || !lastTile) {
        return;
      }

      const headerRect = categoryHeader.getBoundingClientRect();
      const tileRect = lastTile.getBoundingClientRect();
      const left = headerRect.left - originLeft + (headerRect.width - tab.offsetWidth) / 2;
      const top = tileRect.bottom - originTop + 3;
      tab.style.left = `${left}px`;
      tab.style.top = `${top}px`;
    });

    const categoryHeaders = Array.from(this.root.querySelectorAll('.category-header'));
    const lastCategoryHeader = categoryHeaders[categoryHeaders.length - 1];
    const addColumnButton = this.addControls.column;
    if (lastCategoryHeader && addColumnButton) {
      const headerRect = lastCategoryHeader.getBoundingClientRect();
      const left = headerRect.right - originLeft + 6;
      const top = headerRect.top - originTop + (headerRect.height - addColumnButton.offsetHeight) / 2;
      addColumnButton.style.left = `${left}px`;
      addColumnButton.style.top = `${top}px`;
    }

    const firstPointHeader = this.root.querySelector('.point-header');
    const lastRowId = this.board.rowIds[this.board.rowIds.length - 1];
    const firstCategoryId = this.board.categories[0]?.id;
    const lastRowTile = Array.from(this.root.querySelectorAll('.clue-tile')).find(tile => {
      return tile.dataset.rowId === lastRowId && tile.dataset.categoryId === firstCategoryId;
    });
    const addRowButton = this.addControls.row;
    if (firstPointHeader && lastRowTile && addRowButton) {
      const pointRect = firstPointHeader.getBoundingClientRect();
      const tileRect = lastRowTile.getBoundingClientRect();
      const left = pointRect.left - originLeft + (pointRect.width - addRowButton.offsetWidth) / 2;
      const top = tileRect.bottom - originTop + 6;
      addRowButton.style.left = `${left}px`;
      addRowButton.style.top = `${top}px`;
    }
  }

  handlePointerOver(event) {
    if (this.reorder.reorderDrag?.started) {
      return;
    }

    const tile = event.target.closest('.clue-tile');
    if (tile) {
      window.clearTimeout(this.clearSelectionTimer);
      this.activeCell = {
        rowId: tile.dataset.rowId,
        categoryId: tile.dataset.categoryId
      };
      this.refreshActiveTabs();
      return;
    }

    if (event.target.closest('.row-action-tab, .column-action-tab')) {
      window.clearTimeout(this.clearSelectionTimer);
    }
  }

  handlePointerOut(event) {
    if (this.reorder.reorderDrag?.started) {
      return;
    }

    const fromTile = event.target.closest('.clue-tile');
    const fromActionTab = event.target.closest('.row-action-tab, .column-action-tab');
    if (!fromTile && !fromActionTab) {
      return;
    }

    const toTile = event.relatedTarget?.closest?.('.clue-tile');
    if (toTile) {
      return;
    }

    const toRowTab = event.relatedTarget?.closest?.('.row-action-tab');
    if (toRowTab && toRowTab.dataset.rowActionId === this.activeCell?.rowId) {
      return;
    }

    const toColumnTab = event.relatedTarget?.closest?.('.column-action-tab');
    if (toColumnTab && toColumnTab.dataset.categoryActionId === this.activeCell?.categoryId) {
      return;
    }

    this.clearSelectionTimer = window.setTimeout(() => {
      this.activeCell = null;
      this.refreshActiveTabs();
    }, 120);
  }

  refreshActiveTabs(shouldPosition = true) {
    if (shouldPosition) {
      this.positionActionTabs();
    }

    const selectedRowIndex = this.activeCell
      ? (this.board?.rowIds.indexOf(this.activeCell.rowId) ?? -1)
      : -1;
    const selectedCategoryId = this.activeCell?.categoryId;
    const categoryExists = this.board?.categories.some(category => category.id === selectedCategoryId);

    this.root.querySelectorAll('.clue-tile.is-selected').forEach(tile => {
      tile.classList.remove('is-selected');
    });
    this.root.querySelectorAll('.action-tab.is-active').forEach(tab => {
      tab.classList.remove('is-active');
    });
    this.root.querySelectorAll('.point-header.is-active').forEach(header => {
      header.classList.remove('is-active');
    });

    if (selectedRowIndex < 0 || !selectedCategoryId || !categoryExists) {
      return;
    }

    const selectedTile = Array.from(this.root.querySelectorAll('.clue-tile')).find(tile => {
      return tile.dataset.rowId === this.activeCell.rowId && tile.dataset.categoryId === selectedCategoryId;
    });
    selectedTile?.classList.add('is-selected');

    const selectedPointHeader = Array.from(this.root.querySelectorAll('.point-header')).find(header => {
      return Number(header.dataset.rowIndex) === selectedRowIndex;
    });
    selectedPointHeader?.classList.add('is-active');

    const rowTab = Array.from(this.root.querySelectorAll('.row-action-tab')).find(tab => {
      return tab.dataset.rowActionId === this.activeCell.rowId;
    });
    rowTab?.classList.add('is-active');

    const columnTab = Array.from(this.root.querySelectorAll('.column-action-tab')).find(tab => {
      return tab.dataset.categoryActionId === selectedCategoryId;
    });
    columnTab?.classList.add('is-active');
  }

  changePointValue(rowIndex, delta) {
    if (this.isEditorLocked()) {
      return;
    }

    const nextValue = this.board.points[rowIndex] + delta;
    this.board.setPointValue(rowIndex, nextValue);
    this.onBoardChange(true);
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

  isEditorLocked() {
    return Boolean(this.state.readOnly || this.state.previewing || this.state.boardLocked);
  }
}

export { BoardView };