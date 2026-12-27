// Drag items with a mouse, pen or finger. A finger holds the item briefly first, so swiping still scrolls.
// A small copy follows the pointer, and a faded copy (the landing) shows where the item will go.
//   item        selector for what can be dragged
//   ignore      selector for controls inside an item that keep working as usual
//   scale       size of the copy at the pointer, small enough to see what is under it
//   scroller    element that scrolls sideways, or nothing to scroll the page
//   animates    returns false when movement should be avoided
//   findTarget  (x, y, item, landing) => where the item would go:
//                 { list, before }  in this list, in front of an element or last without one
//                 { onto }          on top of this element
//                 null              no change from the last answer
//   onDrop      (item, target, ghostRect)
class PointerDrag {
  constructor(root, options) {
    this.root = root;
    this.options = options;
    this.press = null;
    this.drag = null;
    root.addEventListener('pointerdown', event => this.start(event));
    root.addEventListener('dragstart', event => event.preventDefault());
    root.addEventListener('contextmenu', event => { if (this.press?.isTouch || this.drag) event.preventDefault(); });
    root.addEventListener('touchmove', event => { if (this.drag) event.preventDefault(); }, { passive: false });
    window.addEventListener('pointermove', event => this.move(event));
    window.addEventListener('pointerup', event => this.finish(event));
    window.addEventListener('pointercancel', event => { if (this.isMine(event)) this.stop(); });
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.drag) {
        event.preventDefault();
        this.stop();
        // The button is still held down. Letting go must not open the item.
        window.addEventListener('pointerup', () => this.swallowClick(), { once: true });
      }
    });
    // Letting go is not a click on whatever was dragged.
    window.addEventListener('click', event => {
      if (!this.justDropped) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  isMine(event) {
    return event.pointerId === this.press?.pointerId;
  }

  start(event) {
    const item = event.target.closest(this.options.item);
    if (this.press || event.button !== 0 || event.ctrlKey || !item) return;
    if (this.options.ignore && event.target.closest(this.options.ignore)) return;
    const isTouch = event.pointerType === 'touch';
    this.press = { item, isTouch, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    if (isTouch) this.holdTimer = window.setTimeout(() => this.lift(), 320);
  }

  move(event) {
    if (!this.isMine(event)) return;
    const distance = Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y);
    if (!this.drag) {
      if (this.press.isTouch) {
        if (distance > 10) this.stop();
        return;
      }
      if (distance < 6) return;
      this.lift();
    }
    this.drag.x = event.clientX;
    this.drag.y = event.clientY;
    this.follow();
  }

  copy(item, className) {
    const copy = item.cloneNode(true);
    copy.removeAttribute('id');
    copy.classList.add(className);
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    return copy;
  }

  lift() {
    const { item, x, y } = this.press;
    const rect = item.getBoundingClientRect();
    const ghost = this.copy(item, 'drag-ghost');
    const landing = this.copy(item, 'drag-landing');
    Object.assign(ghost.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, transformOrigin: `${x - rect.left}px ${y - rect.top}px`
    });
    // The list keeps its height until the drop, so nothing below jumps away from the pointer.
    const home = item.parentElement;
    Object.assign(home.style, { minHeight: `${home.offsetHeight}px`, alignContent: 'start' });
    // The item itself stays in the page, hidden, because a touch belongs to the element it began on.
    item.after(landing);
    item.classList.add('is-drag-source');
    // Beside its siblings the copy is styled the same way.
    item.parentElement.append(ghost);
    document.documentElement.classList.add('is-dragging-item');
    navigator.vibrate?.(15);
    this.drag = { item, home, ghost, landing, x, y, startX: x, startY: y, target: null, settledAt: 0 };
    this.follow();
    this.frame = window.requestAnimationFrame(() => this.tick());
  }

  follow() {
    const { ghost, x, y, startX, startY } = this.drag;
    ghost.style.transform = `translate(${x - startX}px, ${y - startY}px) scale(${this.options.scale || 1})`;
  }

  tick() {
    if (!this.drag) return;
    this.scrollAtEdges();
    this.aim();
    this.frame = window.requestAnimationFrame(() => this.tick());
  }

  // Items that are still making room would give a wrong answer, so wait until they are in place.
  aim() {
    const { x, y, item, landing, target: old, settledAt } = this.drag;
    if (performance.now() < settledAt) return;
    const target = this.options.findTarget(x, y, item, landing);
    if (!target) return;
    if (target.onto !== old?.onto) {
      old?.onto?.classList.remove('is-drop-onto');
      target.onto?.classList.add('is-drop-onto');
    }
    this.drag.target = target;
    if (target.list) this.land(target);
  }

  land({ list, before }) {
    const { item, landing } = this.drag;
    const next = element => {
      let sibling = element.nextElementSibling;
      while (sibling && (sibling === item || sibling.matches('.drag-ghost'))) sibling = sibling.nextElementSibling;
      return sibling;
    };
    if (landing.parentElement === list && next(landing) === (before || null)) return;
    const siblings = [...this.root.querySelectorAll(this.options.item)].filter(element => element !== item && !element.matches('.drag-ghost, .drag-landing'));
    const old = new Map(siblings.map(element => [element, element.getBoundingClientRect()]));
    list.insertBefore(landing, before || null);
    if (this.options.animates && !this.options.animates()) return;
    this.drag.settledAt = performance.now() + 150;
    siblings.forEach(element => {
      // Boards travel along with a folder that moves.
      if (siblings.some(other => other !== element && other.contains(element))) return;
      const from = old.get(element);
      const to = element.getBoundingClientRect();
      if (Math.abs(from.left - to.left) + Math.abs(from.top - to.top) < 1) return;
      element.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }], { duration: 140, easing: 'ease-out' });
    });
  }

  // Holding an item near an edge scrolls, so everything can be reached in one go.
  scrollAtEdges() {
    const { scroller } = this.options;
    const [position, start, end] = scroller
      ? [this.drag.x, scroller.getBoundingClientRect().left, scroller.getBoundingClientRect().right]
      : [this.drag.y, 0, window.innerHeight];
    const edge = Math.min(70, (end - start) / 5);
    const speed = position < start + edge ? position - start - edge : position > end - edge ? position - end + edge : 0;
    if (!speed) return;
    const step = Math.max(-1, Math.min(1, speed / edge)) * 14;
    if (scroller) scroller.scrollLeft += step;
    else window.scrollBy({ top: step, behavior: 'instant' });
  }

  swallowClick() {
    this.justDropped = true;
    window.setTimeout(() => { this.justDropped = false; }, 50);
  }

  finish(event) {
    if (!this.isMine(event)) return;
    const { drag } = this;
    if (drag) {
      this.swallowClick();
      this.root.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      drag.settledAt = 0;
      this.aim();
      if (drag.target) this.options.onDrop(drag.item, drag.target, drag.ghost.getBoundingClientRect());
    }
    this.stop();
  }

  stop() {
    window.clearTimeout(this.holdTimer);
    window.cancelAnimationFrame(this.frame);
    this.press = null;
    if (!this.drag) return;
    const { item, home, ghost, landing, target } = this.drag;
    Object.assign(home.style, { minHeight: '', alignContent: '' });
    target?.onto?.classList.remove('is-drop-onto');
    item.classList.remove('is-drag-source');
    ghost.remove();
    landing.remove();
    this.drag = null;
    document.documentElement.classList.remove('is-dragging-item');
  }
}

export { PointerDrag };