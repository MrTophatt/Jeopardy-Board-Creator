// The menu of a row or category. It is placed on the page itself, so the board cannot cut it off.
class BoardMenu {
  constructor() {
    this.element = null;
    this.button = null;
    document.addEventListener('pointerdown', event => {
      if (!event.target.closest('.board-menu') && !this.button?.contains(event.target)) this.close();
    });
    window.addEventListener('resize', () => this.close());
  }

  // At the given point of the window, or else at the button.
  open(button, items, point) {
    this.close();

    this.button = button;
    this.element = document.createElement('div');
    // Not Bootstrap's dropdown-menu class: its script would take the arrow keys away.
    this.element.className = 'board-menu';
    this.element.setAttribute('role', 'menu');
    this.element.setAttribute('aria-label', button.getAttribute('aria-label'));
    this.element.append(...items.map(item => this.createItem(item)));
    this.element.addEventListener('keydown', event => this.handleKey(event));
    this.element.addEventListener('focusout', event => {
      if (event.relatedTarget && !this.element?.contains(event.relatedTarget)) this.close();
    });
    document.body.append(this.element);
    button.setAttribute('aria-expanded', 'true');
    button.closest('.category-header, .point-header').classList.add('has-menu');
    this.place(point);
    this.element.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }

  createItem(item) {
    if (!item) {
      const line = document.createElement('div');
      line.className = 'dropdown-divider';
      return line;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `dropdown-item${item.danger ? ' text-danger' : ''}`;
    button.setAttribute('role', 'menuitem');
    button.disabled = Boolean(item.disabled);
    button.innerHTML = `<i class="bi ${item.icon} me-2" aria-hidden="true"></i>`;
    button.append(item.label);
    button.addEventListener('click', () => {
      this.close();
      item.run();
    });
    return button;
  }

  // Below the button when it fits, otherwise above, and always inside the window.
  place(point) {
    const button = point
      ? { left: point.x, top: point.y, bottom: point.y }
      : this.button.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = this.element;
    const below = button.bottom + 4;
    const top = below + height <= window.innerHeight - 8 ? below : button.top - height - 4;
    const keep = (value, size, space) => Math.max(8, Math.min(value, space - size - 8));
    this.element.style.left = `${keep(button.left, width, window.innerWidth)}px`;
    this.element.style.top = `${keep(top, height, window.innerHeight)}px`;
  }

  handleKey(event) {
    const items = [...this.element.querySelectorAll('button:not(:disabled)')];
    const index = items.indexOf(document.activeElement);
    const next = {
      ArrowDown: items[(index + 1) % items.length],
      ArrowUp: items[(index - 1 + items.length) % items.length],
      Home: items[0],
      End: items[items.length - 1]
    }[event.key];
    if (next) {
      event.preventDefault();
      next.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      const { button } = this;
      this.close();
      button.focus({ preventScroll: true });
    }
  }

  close() {
    if (!this.element) return;
    const { element, button } = this;
    this.element = null;
    this.button = null;
    element.remove();
    button.removeAttribute('aria-expanded');
    button.closest('.has-menu')?.classList.remove('has-menu');
  }
}

export { BoardMenu };