import { marked } from '/vendor/marked/marked.esm.js';
import { findImages, imageMarkup } from './ImageLayout.js';

const button = (attribute, icon, title) => `<button type="button" ${attribute} title="${title}" aria-label="${title}"><i class="bi bi-${icon}" aria-hidden="true"></i></button>`;
const size = (width, name, title) => `<button type="button" data-width="${width}" aria-pressed="false" title="${title}">${name}</button>`;

// The bar and the corner handle for the selected picture.
class ImageLayoutController {
  constructor(markdown) {
    this.markdown = markdown;
    this.field = markdown.field;
    this.piece = null;
    this.drag = null;

    this.bar = document.createElement('div');
    this.bar.className = 'image-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Picture');
    this.bar.hidden = true;
    this.bar.innerHTML = `
      <div role="group" aria-label="Size">${size('', 'Auto', 'Fit by itself')}${size(25, 'S', 'Small')}${size(50, 'M', 'Medium')}${size(75, 'L', 'Large')}${size(100, 'Full', 'Full width')}</div>
      <div role="group" aria-label="Place">
        ${button('data-align="left" aria-pressed="false"', 'align-start', 'Left')}
        ${button('data-align="center" aria-pressed="false"', 'align-center', 'Center')}
        ${button('data-align="right" aria-pressed="false"', 'align-end', 'Right')}
        ${button('data-wrap aria-pressed="false"', 'text-wrap', 'Text beside the picture')}
      </div>
      <div role="group" aria-label="Order">
        ${button('data-move="-1"', 'arrow-up', 'Move up')}
        ${button('data-move="1"', 'arrow-down', 'Move down')}
      </div>
      <span class="visually-hidden" role="status"></span>`;
    this.handle = document.createElement('button');
    this.handle.type = 'button';
    this.handle.className = 'image-resize-handle';
    this.handle.hidden = true;
    this.handle.title = 'Drag to resize';
    this.handle.setAttribute('aria-label', 'Resize the picture. Arrow keys change the width.');
    this.handle.innerHTML = '<i class="bi bi-arrows-angle-expand" aria-hidden="true"></i>';
    this.field.append(this.bar, this.handle);

    this.bar.addEventListener('click', event => this.handleClick(event.target.closest('button')));
    this.field.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !this.piece) return;
      event.stopPropagation();
      this.close();
      markdown.focus();
    }, true);
    // Anything else in the editor ends the selection.
    document.addEventListener('pointerdown', event => {
      if (this.piece && !event.target.closest('.image-bar, .image-resize-handle, .media-piece-image')) this.close();
    });
    markdown.cm.on('scroll', () => this.placeHandle());
    this.field.addEventListener('load', () => this.placeHandle(), true);
    new ResizeObserver(() => this.placeHandle()).observe(this.field);

    this.handle.addEventListener('pointerdown', event => this.startDrag(event));
    this.handle.addEventListener('pointermove', event => this.moveDrag(event));
    this.handle.addEventListener('pointerup', () => {
      const width = this.drag?.width;
      this.drag = null;
      if (width) this.apply({ width });
    });
    this.handle.addEventListener('pointercancel', () => {
      this.drag = null;
      if (this.piece) markdown.live.updateImage(this.piece);
      this.placeHandle();
    });
    this.handle.addEventListener('keydown', event => {
      const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[event.key];
      if (!step) return;
      event.preventDefault();
      this.apply({ width: this.limit((this.source()?.width ?? this.shownWidth()) + step) });
    });
  }

  limit(width) {
    return Math.max(10, Math.min(100, Math.round(width)));
  }

  image() {
    return this.piece?.content.querySelector('img') || null;
  }

  // The selected picture as it is written in the text.
  source() {
    const range = this.piece?.mark.find();
    if (!range) return null;
    const start = this.markdown.cm.indexFromPos(range.from);
    return findImages(this.markdown.getValue()).find(image => image.start === start) || null;
  }

  select(piece, usesKeyboard = false) {
    this.close();
    this.piece = piece;
    piece.element.classList.add('is-selected');
    this.show();
    if (usesKeyboard) this.bar.querySelector('button').focus();
  }

  close() {
    this.piece?.element.classList.remove('is-selected');
    this.piece = null;
    this.drag = null;
    this.bar.hidden = true;
    this.handle.hidden = true;
  }

  onTextChange() {
    if (!this.piece) return;
    if (this.markdown.live.media.includes(this.piece)) this.show();
    else this.close();
  }

  show() {
    const source = this.source();
    if (!source) return;
    this.bar.hidden = false;
    this.bar.querySelectorAll('[data-width]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.width === String(source.width ?? ''))));
    this.bar.querySelectorAll('[data-align]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.align === source.align)));
    this.bar.querySelector('[data-wrap]').setAttribute('aria-pressed', String(source.wrap));
    this.bar.querySelectorAll('[data-move]').forEach(item => { item.disabled = this.moveTarget(source, Number(item.dataset.move)) === null; });
    this.placeHandle();
  }

  handleClick(item) {
    const source = this.source();
    if (!item || !source) return;
    const { width, align, move, wrap } = item.dataset;
    if (width !== undefined) this.apply({ width: width ? Number(width) : null });
    else if (align) this.apply({ align, wrap: align === 'center' ? false : source.wrap });
    else if (move) this.move(source, Number(move));
    else if (wrap !== undefined) {
      this.apply(source.wrap ? { wrap: false } : {
        wrap: true,
        align: source.align === 'center' ? 'left' : source.align,
        width: source.width === null || source.width === 100 ? 50 : source.width
      });
    }
  }

  apply(changes) {
    const image = this.source();
    if (!image) return;
    const { cm } = this.markdown;
    cm.replaceRange(imageMarkup({ ...image, ...changes }), cm.posFromIndex(image.start), cm.posFromIndex(image.end), 'image-layout');
    this.bar.querySelector('[role="status"]').textContent = 'Picture changed.';
  }

  blocks(source) {
    let cursor = 0;
    return marked.lexer(source).flatMap(token => {
      const start = source.indexOf(token.raw, cursor);
      if (start < 0) return [];
      cursor = start + token.raw.length;
      return ['space', 'def'].includes(token.type) ? [] : [{ start, end: cursor, type: token.type, raw: token.raw }];
    });
  }

  // Where the picture goes when it moves one paragraph up or down, or null when it cannot.
  moveTarget(image, direction) {
    const source = this.markdown.getValue();
    if (source[image.start - 1] === '[' && source[image.end] === ']') return null;
    const blocks = this.blocks(source);
    const index = blocks.findIndex(block => image.start >= block.start && image.end <= block.end);
    const block = blocks[index];
    if (!block || !['paragraph', 'html'].includes(block.type)) return null;
    const isAlone = block.raw.replace(image.raw, '').trim() === '';
    if (!isAlone) return direction < 0 ? block.start : block.end;
    const next = blocks[index + direction];
    return next ? (direction < 0 ? next.start : next.end) : null;
  }

  move(image, direction) {
    const target = this.moveTarget(image, direction);
    if (target === null) return;
    const { cm } = this.markdown;
    const source = this.markdown.getValue();
    const rest = source.slice(0, image.start) + source.slice(image.end);
    const offset = target > image.start ? target - (image.end - image.start) : target;
    const before = rest.slice(0, offset).trimEnd().replace(/^\n+/, '');
    const after = rest.slice(offset).replace(/^\n+/, '');
    const text = [before, image.raw, after].filter(Boolean).join('\n\n').replace(/\n{3,}/g, '\n\n');
    cm.replaceRange(text, { line: 0, ch: 0 }, { line: cm.lineCount(), ch: 0 }, 'image-layout');
    this.piece?.element.scrollIntoView({ block: 'nearest' });
    this.bar.querySelector('[role="status"]').textContent = direction < 0 ? 'Picture moved up.' : 'Picture moved down.';
  }

  shownWidth() {
    const image = this.image();
    return image ? this.limit(image.getBoundingClientRect().width / image.closest('.clue-rich-text').clientWidth * 100) : 100;
  }

  placeHandle() {
    const image = this.image();
    if (!image) {
      this.handle.hidden = true;
      return;
    }
    const box = image.getBoundingClientRect();
    const view = this.field.getBoundingClientRect();
    const bottom = this.bar.getBoundingClientRect().top;
    this.handle.hidden = !box.width || box.bottom < view.top + 8 || box.bottom > bottom;
    this.handle.style.left = `${Math.min(view.width - this.handle.offsetWidth - 2, box.right - view.left - this.handle.offsetWidth / 2)}px`;
    this.handle.style.top = `${box.bottom - view.top - this.handle.offsetHeight / 2}px`;
  }

  startDrag(event) {
    const image = this.image();
    if (event.button !== 0 || !image) return;
    event.preventDefault();
    this.handle.setPointerCapture(event.pointerId);
    this.drag = {
      x: event.clientX, y: event.clientY, width: null, from: image.getBoundingClientRect().width,
      available: image.closest('.clue-rich-text').clientWidth, aspect: image.naturalWidth / image.naturalHeight || 1
    };
  }

  moveDrag(event) {
    if (!this.drag) return;
    const across = event.clientX - this.drag.x;
    const down = (event.clientY - this.drag.y) * this.drag.aspect;
    this.drag.width = this.limit((this.drag.from + (Math.abs(across) >= Math.abs(down) ? across : down)) / this.drag.available * 100);
    const image = this.image();
    image.classList.add('clue-image-sized');
    image.style.setProperty('--image-width', `${this.drag.width}%`);
    this.placeHandle();
  }
}

export { ImageLayoutController };