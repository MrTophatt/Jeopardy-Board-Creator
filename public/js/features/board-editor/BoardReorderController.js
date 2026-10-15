// Move board rows and columns as one group.
class BoardReorderController {
  constructor(view) {
    this.view = view;
    this.reorderDrag = null;
    this.isAnimatingLayout = false;
    this.layoutTimer = null;
    this.layoutFrame = null;
    this.handleReorderPointerMove = event => this.moveReorder(event);
    this.handleReorderPointerUp = event => this.finishReorder(event, true);
    this.handleReorderPointerCancel = event => this.finishReorder(event, false);

    view.root.addEventListener('pointerdown', event => this.startReorder(event));
  }

  clearLayoutAnimation() {
    window.clearTimeout(this.layoutTimer);
    this.layoutTimer = null;
    window.cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = null;
    this.isAnimatingLayout = false;
  }

  startReorder(event) {
    const view = this.view;
    if (
      view.state.readOnly
      || view.state.previewing
      || view.state.boardLocked
      || event.button !== 0
      || this.reorderDrag
    ) {
      return;
    }

    const handle = event.target.closest('[data-action="drag-row"], [data-action="drag-category"]');
    if (!handle) {
      return;
    }

    this.finishLayoutAnimation();

    const type = handle.dataset.action === 'drag-row' ? 'row' : 'category';
    const actionTab = handle.closest(type === 'row' ? '.row-action-tab' : '.column-action-tab');
    const id = type === 'row'
      ? actionTab?.dataset.rowActionId
      : actionTab?.dataset.categoryActionId;
    const groups = this.getReorderGroups(type);
    const sourceGroup = groups.find(group => group.id === id);
    const movementBounds = this.getReorderBounds(type);
    if (!sourceGroup || !movementBounds || groups.length < 2) {
      return;
    }

    event.preventDefault();
    this.reorderDrag = {
      type,
      id,
      axis: type === 'row' ? 'y' : 'x',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startIndex: sourceGroup.index,
      targetIndex: sourceGroup.index,
      sourceGroup,
      groups,
      movementBounds,
      started: false
    };

    window.addEventListener('pointermove', this.handleReorderPointerMove, { passive: false });
    window.addEventListener('pointerup', this.handleReorderPointerUp);
    window.addEventListener('pointercancel', this.handleReorderPointerCancel);

    try {
      handle.setPointerCapture(event.pointerId);
    } catch (error) {
      // The window listeners still track the pointer if capture is unavailable.
    }
  }

  getReorderGroups(type) {
    const view = this.view;
    const isRow = type === 'row';
    const ids = isRow
      ? view.board.rowIds
      : view.board.categories.map(category => category.id);
    const axis = isRow ? 'y' : 'x';

    return ids.map((id, index) => {
      const elements = isRow
        ? this.getRowElements(id)
        : this.getColumnElements(id);
      const reference = isRow
        ? elements.find(element => element.classList.contains('clue-tile'))
        : elements.find(element => element.classList.contains('category-header'));

      if (!reference) {
        return null;
      }

      const rectangle = reference.getBoundingClientRect();
      const position = axis === 'y' ? rectangle.top : rectangle.left;
      const size = axis === 'y' ? rectangle.height : rectangle.width;

      return {
        id,
        index,
        elements,
        position,
        size,
        center: position + size / 2
      };
    }).filter(Boolean);
  }

  getReorderBounds(type) {
    const view = this.view;
    const isRow = type === 'row';
    const selector = isRow ? '.clue-tile' : '.category-header';
    const rectangles = Array.from(view.root.querySelectorAll(selector), element => {
      return element.getBoundingClientRect();
    });
    if (!rectangles.length) {
      return null;
    }

    const starts = rectangles.map(rectangle => isRow ? rectangle.top : rectangle.left);
    const ends = rectangles.map(rectangle => isRow ? rectangle.bottom : rectangle.right);

    return {
      start: Math.min(...starts),
      end: Math.max(...ends)
    };
  }

  getRowElements(rowId) {
    const view = this.view;
    const clueTiles = Array.from(view.root.querySelectorAll('.clue-tile')).filter(element => {
      return element.dataset.rowId === rowId;
    });
    const actionTab = view.actionTabs.rows.get(rowId);

    return [...clueTiles, ...(actionTab ? [actionTab] : [])];
  }

  getColumnElements(categoryId) {
    const view = this.view;
    const headers = Array.from(view.root.querySelectorAll('.category-header')).filter(element => {
      return element.dataset.categoryId === categoryId;
    });
    const clueTiles = Array.from(view.root.querySelectorAll('.clue-tile')).filter(element => {
      return element.dataset.categoryId === categoryId;
    });
    const actionTab = view.actionTabs.columns.get(categoryId);

    return [...headers, ...clueTiles, ...(actionTab ? [actionTab] : [])];
  }

  moveReorder(event) {
    const view = this.view;
    const drag = this.reorderDrag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }

    const pointerPosition = drag.axis === 'y' ? event.clientY : event.clientX;
    const startingPosition = drag.axis === 'y' ? drag.startY : drag.startX;
    const requestedDelta = pointerPosition - startingPosition;
    const minDelta = drag.movementBounds.start - drag.sourceGroup.position;
    const maxDelta = drag.movementBounds.end - drag.sourceGroup.position - drag.sourceGroup.size;
    const delta = Math.max(minDelta, Math.min(requestedDelta, maxDelta));

    if (!drag.started && Math.abs(delta) < 5) {
      return;
    }

    event.preventDefault();
    if (!drag.started) {
      drag.started = true;
      drag.groups.forEach(group => {
        group.elements.forEach(element => {
          element.style.transition = 'none';
          element.classList.add('is-reorder-shifted');
        });
      });
      drag.sourceGroup.elements.forEach(element => {
        element.classList.remove('is-reorder-shifted');
        element.classList.add('is-reorder-source');
      });
    }

    const movedCenter = drag.sourceGroup.center + delta;
    const targetIndex = this.getReorderTargetIndex(drag, movedCenter);
    drag.targetIndex = targetIndex;

    const destinationOrder = drag.groups
      .filter(group => group !== drag.sourceGroup)
      .sort((left, right) => left.index - right.index);
    destinationOrder.splice(targetIndex, 0, drag.sourceGroup);

    drag.groups.forEach(group => {
      const destinationIndex = destinationOrder.indexOf(group);
      const destinationPosition = drag.groups[destinationIndex]?.position ?? group.position;
      const offset = group === drag.sourceGroup
        ? delta
        : destinationPosition - group.position;
      const transform = drag.axis === 'y'
        ? `translate3d(0, ${offset}px, 0)`
        : `translate3d(${offset}px, 0, 0)`;

      group.elements.forEach(element => {
        element.style.transform = transform;
      });
    });
  }

  getReorderTargetIndex(drag, movedCenter) {
    let targetIndex = drag.startIndex;

    // Check each next slot so the halfway point does not stack up.
    while (targetIndex < drag.groups.length - 1) {
      const currentSlot = drag.groups[targetIndex];
      const nextSlot = drag.groups[targetIndex + 1];
      const halfway = (currentSlot.center + nextSlot.center) / 2;

      if (movedCenter <= halfway) {
        break;
      }

      targetIndex += 1;
    }

    while (targetIndex > 0) {
      const currentSlot = drag.groups[targetIndex];
      const previousSlot = drag.groups[targetIndex - 1];
      const halfway = (previousSlot.center + currentSlot.center) / 2;

      if (movedCenter >= halfway) {
        break;
      }

      targetIndex -= 1;
    }

    return targetIndex;
  }

  finishReorder(event, shouldCommit) {
    const view = this.view;
    const drag = this.reorderDrag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }

    if (shouldCommit) {
      this.moveReorder(event);
    }

    this.stopReorderTracking();
    this.reorderDrag = null;

    if (!drag.started) {
      return;
    }

    if (!shouldCommit || drag.targetIndex === drag.startIndex) {
      this.animateReorderReset(drag);
      return;
    }

    if (drag.type === 'row') {
      this.moveRow(drag.id, drag.targetIndex);
      return;
    }

    const destinationCategory = view.board.categories[drag.targetIndex];
    if (!destinationCategory) {
      this.animateReorderReset(drag);
      return;
    }

    this.moveCategory(drag.id, destinationCategory.id);
  }

  stopReorderTracking() {
    const view = this.view;
    window.removeEventListener('pointermove', this.handleReorderPointerMove);
    window.removeEventListener('pointerup', this.handleReorderPointerUp);
    window.removeEventListener('pointercancel', this.handleReorderPointerCancel);
  }

  animateReorderReset(drag) {
    const view = this.view;
    const elements = drag.groups.flatMap(group => group.elements);
    elements.forEach(element => {
      element.style.removeProperty('transition');
      element.classList.remove('is-reorder-source', 'is-reorder-shifted');
      element.classList.add('is-reorder-returning');
    });

    window.requestAnimationFrame(() => {
      elements.forEach(element => {
        element.style.transform = '';
      });
    });

    window.setTimeout(() => {
      elements.forEach(element => {
        element.classList.remove('is-reorder-returning');
      });
    }, 220);
  }

  moveCategory(fromCategoryId, toCategoryId) {
    const view = this.view;
    if (view.isEditorLocked()) {
      return;
    }

    const fromIndex = view.board.categories.findIndex(category => category.id === fromCategoryId);
    const toIndex = view.board.categories.findIndex(category => category.id === toCategoryId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
      return;
    }

    view.board.moveCategory(fromIndex, toIndex);
    view.onBoardChange(true);
  }

  moveRow(rowId, toIndex) {
    const view = this.view;
    if (view.isEditorLocked()) {
      return;
    }

    const fromIndex = view.board.rowIds.indexOf(rowId);
    if (fromIndex < 0 || fromIndex === toIndex) {
      return;
    }

    view.board.moveRowContents(fromIndex, toIndex);
    view.onBoardChange(true);
  }

  capturePositions() {
    const view = this.view;
    const positions = new Map();
    view.root.querySelectorAll('[data-move-key]').forEach(element => {
      positions.set(element.dataset.moveKey, element.getBoundingClientRect());
    });
    return positions;
  }

  animateLayout(previousPositions) {
    const view = this.view;
    window.clearTimeout(this.layoutTimer);
    this.layoutTimer = null;
    this.isAnimatingLayout = false;

    if (!previousPositions.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const movedElements = [];
    view.root.querySelectorAll('[data-move-key]').forEach(element => {
      const previous = previousPositions.get(element.dataset.moveKey);
      if (!previous) {
        return;
      }

      const current = element.getBoundingClientRect();
      const xOffset = previous.left - current.left;
      const yOffset = previous.top - current.top;
      if (Math.abs(xOffset) < 1 && Math.abs(yOffset) < 1) {
        return;
      }

      element.style.transition = 'none';
      element.style.transform = `translate(${xOffset}px, ${yOffset}px)`;
      movedElements.push(element);
    });

    if (!movedElements.length) {
      return;
    }

    this.isAnimatingLayout = true;
    void view.root.offsetHeight;
    this.layoutFrame = window.requestAnimationFrame(() => {
      this.layoutFrame = null;
      movedElements.forEach(element => {
        element.style.transition = 'transform 220ms cubic-bezier(.2, .7, .25, 1)';
        element.style.transform = '';
      });
    });

    this.layoutTimer = window.setTimeout(() => {
      movedElements.forEach(element => {
        element.style.removeProperty('transition');
      });
      this.isAnimatingLayout = false;
      this.layoutTimer = null;
      view.positionActionTabs();
    }, 250);
  }

  finishLayoutAnimation() {
    const view = this.view;
    const hasReturningItems = view.root.querySelector('.is-reorder-returning');
    if (!this.isAnimatingLayout && !hasReturningItems) {
      return;
    }

    window.clearTimeout(this.layoutTimer);
    this.layoutTimer = null;
    window.cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = null;
    view.root.querySelectorAll('[data-move-key]').forEach(element => {
      element.style.removeProperty('transition');
      element.style.removeProperty('transform');
      element.classList.remove('is-reorder-returning', 'is-reorder-shifted', 'is-reorder-source');
    });
    this.isAnimatingLayout = false;
    view.positionActionTabs();
  }

}

export { BoardReorderController };