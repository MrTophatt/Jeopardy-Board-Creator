const SCROLL_EDGE = 56;
const SCROLL_SPEED = 14;
const DRAG_DISTANCE = 5;
const TILE_DRAG_DISTANCE = 8;
const HOLD_TIME = 350;

// Move board rows and columns as one group.
class BoardReorderController {
  constructor(view) {
    this.view = view;
    this.reorderDrag = null;
    this.isAnimatingLayout = false;
    this.layoutTimer = null;
    this.layoutFrame = null;
    this.press = null;
    this.handlePressMove = event => this.movePress(event);
    this.handlePressEnd = event => this.endPress(event);
    this.handleReorderPointerMove = event => this.moveReorder(event);
    this.handleReorderPointerUp = event => this.finishReorder(event, true);
    this.handleReorderPointerCancel = event => this.finishReorder(event, false);

    view.frame.addEventListener('pointerdown', event => this.startPress(event));
    // Pressing a header may start a drag, so the text in it is only entered on release.
    view.frame.addEventListener('mousedown', event => {
      if (this.press?.header) event.preventDefault();
    });
    // Once something is held, the finger moves it instead of scrolling the board.
    view.frame.addEventListener('touchmove', event => {
      if (this.reorderDrag) event.preventDefault();
    }, { passive: false });
    // Letting go after holding is not a tap: that would move the focus away from the menu.
    view.frame.addEventListener('touchend', event => {
      if (this.wasHeld) event.preventDefault();
      this.wasHeld = false;
    }, { passive: false });
  }

  clearLayoutAnimation() {
    window.clearTimeout(this.layoutTimer);
    this.layoutTimer = null;
    window.cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = null;
    this.isAnimatingLayout = false;
  }

  // A header can be dragged by any part of it. A tile can be dragged too: sideways it moves its
  // category, up or down its row. With a finger these scroll the board, so a header must be held
  // for a moment first, and only its grip works at once.
  startPress(event) {
    const view = this.view;
    if (event.button !== 0 || this.press || this.reorderDrag || view.state.liveGame || view.isEditorLocked()) return;
    const header = event.target.closest('.category-header, .point-header');
    const tile = event.target.closest('.clue-tile');
    if (!header && !tile) return;

    const isTouch = event.pointerType === 'touch';
    const grip = event.target.closest('[data-action^="drag-"]');
    const isEditing = event.target === document.activeElement && event.target.matches('.category-name, .point-value');
    if (isEditing || event.target.closest('[data-action="open-menu"]') || (isTouch && tile)) return;

    this.wasHeld = false;
    const { rowId, categoryId } = (header || tile).dataset;
    const start = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    this.press = { ...start, header, rowId, categoryId, isTouch, grip };
    window.addEventListener('pointermove', this.handlePressMove);
    window.addEventListener('pointerup', this.handlePressEnd);
    window.addEventListener('pointercancel', this.handlePressEnd);
    if (isTouch && !grip) {
      this.press.timer = window.setTimeout(() => {
        this.startReorder(start, rowId ? 'row' : 'category', rowId || categoryId);
        if (!this.reorderDrag) return;
        // Lift it right away, so the finger knows it can move.
        this.reorderDrag.isHeld = true;
        this.moveReorder({ ...start, preventDefault() {} });
        navigator.vibrate?.(15);
      }, HOLD_TIME);
    }
  }

  movePress(event) {
    const { press } = this;
    if (event.pointerId !== press.pointerId) return;
    const x = Math.abs(event.clientX - press.clientX);
    const y = Math.abs(event.clientY - press.clientY);
    if (Math.max(x, y) < (press.header ? DRAG_DISTANCE : TILE_DRAG_DISTANCE)) return;
    if (press.isTouch && !press.grip) {
      this.stopPress();
      return;
    }
    const isRow = press.header ? Boolean(press.rowId) : y > x;
    this.startReorder(press, isRow ? 'row' : 'category', isRow ? press.rowId : press.categoryId);
    if (this.reorderDrag) this.moveReorder(event);
  }

  // Released without dragging: a plain click, which enters the text of a header.
  endPress(event) {
    const { press } = this;
    if (event.pointerId !== press.pointerId) return;
    this.stopPress();
    if (event.type !== 'pointerup' || !press.header || press.grip) return;
    const field = press.header.querySelector('.category-name, .point-value');
    if (document.activeElement === field) return;
    field.focus({ preventScroll: true });
    if (field.matches('.point-value')) field.select();
    else field.setSelectionRange(field.value.length, field.value.length);
  }

  stopPress() {
    window.clearTimeout(this.press?.timer);
    this.press = null;
    window.removeEventListener('pointermove', this.handlePressMove);
    window.removeEventListener('pointerup', this.handlePressEnd);
    window.removeEventListener('pointercancel', this.handlePressEnd);
  }

  startReorder(event, type, id) {
    this.stopPress();
    // Points that are being typed are saved first, as that can change the order of the rows.
    if (this.view.root.contains(document.activeElement)) document.activeElement.blur();
    this.finishLayoutAnimation();

    const groups = this.getReorderGroups(type);
    const sourceGroup = groups.find(group => group.id === id);
    const movementBounds = this.getReorderBounds(type);
    if (!sourceGroup || !movementBounds || groups.length < 2) {
      return;
    }

    this.reorderDrag = {
      type,
      id,
      axis: type === 'row' ? 'y' : 'x',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startScroll: this.scrollPosition(type === 'row' ? 'y' : 'x'),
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
    document.documentElement.classList.add('is-dragging-board');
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

    return clueTiles;
  }

  getColumnElements(categoryId) {
    const view = this.view;
    const headers = Array.from(view.root.querySelectorAll('.category-header')).filter(element => {
      return element.dataset.categoryId === categoryId;
    });
    const clueTiles = Array.from(view.root.querySelectorAll('.clue-tile')).filter(element => {
      return element.dataset.categoryId === categoryId;
    });

    return [...headers, ...clueTiles];
  }

  moveReorder(event) {
    const view = this.view;
    const drag = this.reorderDrag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }

    const pointerPosition = drag.axis === 'y' ? event.clientY : event.clientX;
    const startingPosition = drag.axis === 'y' ? drag.startY : drag.startX;
    drag.pointer = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, preventDefault() {} };
    // Everything is measured on the board itself, so scrolling counts as movement.
    const requestedDelta = pointerPosition - startingPosition + this.scrollPosition(drag.axis) - drag.startScroll;
    const minDelta = drag.movementBounds.start - drag.sourceGroup.position;
    const maxDelta = drag.movementBounds.end - drag.sourceGroup.position - drag.sourceGroup.size;
    const delta = Math.max(minDelta, Math.min(requestedDelta, maxDelta));

    if (!drag.started && !drag.isHeld && Math.abs(delta) < 1) {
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
      this.scrollFrame = window.requestAnimationFrame(() => this.scrollWhileDragging());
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

  scrollPosition(axis) {
    const { viewport } = this.view;
    return axis === 'y' ? viewport.scrollTop : viewport.scrollLeft;
  }

  // Holding a row or column near the edge scrolls the board, faster when closer to the edge.
  scrollWhileDragging() {
    const drag = this.reorderDrag;
    if (!drag?.started) return;

    const { viewport } = this.view;
    const area = viewport.getBoundingClientRect();
    const isRow = drag.axis === 'y';
    const pointer = isRow ? drag.pointer.clientY - area.top : drag.pointer.clientX - area.left;
    const { start, end } = this.view.visibleArea(drag.axis);
    // A small board needs smaller edges, or there is no calm place left to drop something.
    const edge = Math.min(SCROLL_EDGE, (end - start) / 8);
    const pull = pointer < start + edge
      ? pointer - start - edge
      : Math.max(0, pointer - end + edge);
    if (pull) {
      const before = this.scrollPosition(drag.axis);
      const step = Math.max(-1, Math.min(1, pull / edge)) * SCROLL_SPEED;
      viewport.scrollBy({ [isRow ? 'top' : 'left']: step, behavior: 'instant' });
      if (this.scrollPosition(drag.axis) !== before) this.moveReorder(drag.pointer);
    }
    this.scrollFrame = window.requestAnimationFrame(() => this.scrollWhileDragging());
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
    this.wasHeld = drag.isHeld;
    // The release also counts as a click, which would open the tile under the pointer.
    const stopClick = click => click.stopPropagation();
    window.addEventListener('click', stopClick, { capture: true });
    window.setTimeout(() => window.removeEventListener('click', stopClick, { capture: true }), 0);

    if (!drag.started) {
      return;
    }

    if (!shouldCommit || drag.targetIndex === drag.startIndex) {
      this.animateReorderReset(drag);
      const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (shouldCommit && drag.isHeld && moved < 10) {
        // Held and let go in place: the options, as with a right click.
        const header = view.header(drag.type === 'row' ? { rowId: drag.id } : { categoryId: drag.id });
        view.openMenu(header, { x: event.clientX, y: event.clientY });
      }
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
    document.documentElement.classList.remove('is-dragging-board');
    window.cancelAnimationFrame(this.scrollFrame);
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
    view.frame.querySelectorAll('[data-move-key]').forEach(element => {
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

    // Measure everything before moving anything. Doing both by turns lays the board out again for
    // every tile, which froze large boards for seconds.
    const moves = [...view.frame.querySelectorAll('[data-move-key]')]
      .filter(element => previousPositions.has(element.dataset.moveKey))
      .map(element => {
        const previous = previousPositions.get(element.dataset.moveKey);
        const current = element.getBoundingClientRect();
        return { element, x: previous.left - current.left, y: previous.top - current.top };
      })
      .filter(({ x, y }) => Math.abs(x) >= 1 || Math.abs(y) >= 1);
    moves.forEach(({ element, x, y }) => {
      element.style.transition = 'none';
      element.style.transform = `translate(${x}px, ${y}px)`;
    });
    const movedElements = moves.map(({ element }) => element);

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
    }, 250);
  }

  finishLayoutAnimation() {
    const view = this.view;
    const hasReturningItems = view.frame.querySelector('.is-reorder-returning');
    if (!this.isAnimatingLayout && !hasReturningItems) {
      return;
    }

    window.clearTimeout(this.layoutTimer);
    this.layoutTimer = null;
    window.cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = null;
    view.frame.querySelectorAll('[data-move-key]').forEach(element => {
      element.style.removeProperty('transition');
      element.style.removeProperty('transform');
      element.classList.remove('is-reorder-returning', 'is-reorder-shifted', 'is-reorder-source');
    });
    this.isAnimatingLayout = false;
  }

}

export { BoardReorderController };