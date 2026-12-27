import { findImages, applyImageLayout } from './ImageLayout.js';
import { youtubeId } from './MarkdownRenderer.js';

const PLAYERS = /\{\{(youtube|video|audio):([\s\S]*?)\}\}/g;
const INLINE = /\b(strong|em|strikethrough|link|url|comment)\b/;
const INLINE_MARKER = /\bformatting-(strong|em|strikethrough|link|link-string|code)\b(?!-)/;

// Shows Markdown the way it will look while it is being written. The text itself never changes:
// signs such as ** are hidden until the cursor is beside them, and media is shown in place of its code.
class LiveMarkdown {
  constructor(codemirror, renderer, { onChange, onSelectImage }) {
    this.cm = codemirror;
    this.renderer = renderer;
    this.onChange = onChange;
    this.onSelectImage = onSelectImage;
    this.media = [];
    this.signs = [];
    this.lineClasses = [];

    codemirror.on('changes', () => {
      this.showMedia();
      this.media.forEach(piece => this.placeRemove(piece));
      this.showSigns();
      this.onChange();
    });
    codemirror.on('cursorActivity', () => {
      if (!this.isSelecting) this.showSigns();
    });
    codemirror.on('focus', () => this.showSigns());
    codemirror.on('blur', () => this.showSigns());
    // Text must not shift under the pointer while it is being selected.
    codemirror.on('mousedown', () => {
      this.isSelecting = true;
      window.addEventListener('mouseup', () => {
        this.isSelecting = false;
        this.showSigns();
      }, { once: true });
    });
  }

  findMedia() {
    const source = this.cm.getValue();
    const images = findImages(source).map(image => ({ start: image.start, end: image.end, raw: image.raw, src: image.src, kind: 'image' }));
    const players = [...source.matchAll(PLAYERS)].map(match => ({
      start: match.index, end: match.index + match[0].length, raw: match[0], src: match[2].trim(), kind: match[1]
    }));
    return [...images, ...players].sort((left, right) => left.start - right.start);
  }

  // Media that did not change keeps its element, so sound and video keep playing while the text is edited.
  showMedia() {
    this.cm.operation(() => {
      const found = this.findMedia();
      const kept = new Map();
      const spare = [];
      for (const piece of this.media) {
        const range = piece.mark.find();
        const start = range && this.cm.indexFromPos(range.from);
        const match = range && found.find(item => item.start === start && item.raw === piece.raw);
        if (match) kept.set(match, piece);
        else {
          piece.mark.clear();
          spare.push(piece);
        }
      }
      this.media = found.map(item => {
        if (kept.has(item)) return kept.get(item);
        const reused = spare.findIndex(piece => piece.kind === item.kind && piece.src === item.src);
        const piece = reused < 0 ? this.createPiece(item) : spare.splice(reused, 1)[0];
        piece.raw = item.raw;
        if (reused >= 0 && item.kind === 'image') this.updateImage(piece);
        piece.mark = this.cm.markText(this.cm.posFromIndex(item.start), this.cm.posFromIndex(item.end), {
          replacedWith: piece.element, atomic: true, handleMouseEvents: false
        });
        return piece;
      });
    });
  }

  createPiece({ kind, src, raw }) {
    const element = document.createElement('span');
    element.className = `media-piece media-piece-${kind}`;
    const content = document.createElement('span');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'media-remove';
    remove.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';
    remove.title = 'Remove';
    remove.setAttribute('aria-label', `Remove ${{ image: 'picture', audio: 'sound' }[kind] || 'video'}`);
    element.append(content, remove);
    const piece = { kind, src, raw, element, content, remove };
    remove.addEventListener('click', () => this.remove(piece));
    content.addEventListener('load', () => piece.mark?.changed(), true);
    content.addEventListener('loadedmetadata', () => piece.mark?.changed(), true);
    if (kind === 'youtube') this.fillYoutube(piece);
    else this.fill(piece);
    return piece;
  }

  async fill(piece) {
    const html = await this.renderer.render(piece.raw).catch(() => '');
    piece.content.innerHTML = html;
    const media = piece.content.querySelector('img, video, audio');
    if (!media?.getAttribute('src')) {
      piece.content.textContent = 'This file is not in this browser';
      piece.element.classList.add('is-missing');
    } else if (piece.kind === 'image') {
      this.updateImage(piece);
      const observer = new ResizeObserver(() => this.placeRemove(piece));
      observer.observe(media);
      observer.observe(piece.element);
      media.tabIndex = 0;
      media.setAttribute('role', 'button');
      media.setAttribute('aria-label', `Change picture${media.alt ? `: ${media.alt}` : ''}`);
      media.addEventListener('click', event => {
        event.preventDefault();
        this.onSelectImage(piece);
      });
      media.addEventListener('keydown', event => {
        if (!['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        this.onSelectImage(piece, true);
      });
    }
    piece.mark?.changed();
  }

  fillYoutube(piece) {
    const id = youtubeId(piece.src);
    piece.content.innerHTML = '<i class="bi bi-youtube" aria-hidden="true"></i><span>YouTube video</span>';
    if (!id) {
      piece.content.lastChild.textContent = 'This YouTube address does not work';
      return;
    }
    const picture = document.createElement('img');
    picture.alt = '';
    picture.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    picture.addEventListener('error', () => picture.remove());
    piece.content.prepend(picture);
  }

  updateImage(piece) {
    const image = piece.content.querySelector('img');
    const source = findImages(piece.raw)[0];
    if (!image || !source) return;
    image.dataset.imageAlign = source.align;
    image.dataset.imageWrap = String(source.wrap);
    if (source.width === null) image.removeAttribute('data-image-width');
    else image.dataset.imageWidth = String(source.width);
    applyImageLayout(image);
    this.placeRemove(piece);
  }

  // The remove button sits in the corner of the picture, wherever the picture is in its line.
  placeRemove({ kind, element, content, remove }) {
    const image = kind === 'image' && content.querySelector('img')?.getBoundingClientRect();
    const line = element.getBoundingClientRect();
    if (!image?.width || !line.width) return;
    remove.style.right = `${Math.max(0, line.right - image.right) + 4}px`;
    remove.style.top = `${image.top - line.top + 4}px`;
  }

  remove(piece) {
    const range = piece.mark.find();
    if (!range) return;
    this.cm.replaceRange('', range.from, range.to, '+delete');
    this.cm.setCursor(range.from);
    this.cm.focus();
  }

  // The signs to hide on each line, and the look of each line.
  findSigns() {
    const { cm } = this;
    const cursor = cm.hasFocus() && !cm.somethingSelected() ? cm.getCursor() : null;
    const media = this.media.map(piece => piece.mark.find()).filter(Boolean);
    const isMedia = (line, token) => media.some(({ from, to }) => (
      (from.line < line || (from.line === line && from.ch <= token.start)) && (to.line > line || (to.line === line && to.ch >= token.end))
    ));
    const signs = [];
    const looks = [];

    for (let line = 0; line < cm.lineCount(); line += 1) {
      const tokens = cm.getLineTokens(line).filter(token => token.type && !isMedia(line, token));
      const isHere = (from, to) => cursor?.line === line && cursor.ch >= from && cursor.ch <= to;
      const length = cm.getLine(line).length;
      let run = [];
      const finish = () => {
        if (run.length && !isHere(run[0].start, run.at(-1).end)) {
          const isNamedLink = run.some(token => token.type.includes('formatting-link-string'));
          run.filter(token => INLINE_MARKER.test(token.type) || (isNamedLink && /\burl\b/.test(token.type)))
            .forEach(token => signs.push([line, token.start, token.end, '']));
        }
        run = [];
      };
      for (const token of tokens) {
        const isBlockSign = /formatting-(header|quote|list|code-block)/.test(token.type);
        if (!isBlockSign && INLINE.test(token.type)) {
          if (run.length && run.at(-1).end !== token.start) finish();
          run.push(token);
          continue;
        }
        finish();
        const end = Math.min(length, token.end + (/^\s*/.exec(cm.getLine(line).slice(token.end))[0].length));
        if (token.type.includes('formatting-header') && !isHere(0, length)) signs.push([line, token.start, end, '']);
        if (token.type.includes('formatting-quote')) {
          looks.push([line, 'is-quote']);
          if (!isHere(0, end)) signs.push([line, token.start, end, '']);
        }
        if (token.type.includes('formatting-list-ul') && /^[-*+]/.test(token.string) && !isHere(0, end - 1)) signs.push([line, token.start, token.start + 1, '•']);
      }
      finish();
      if (this.isCodeBlock(tokens)) looks.push([line, 'is-code']);
    }
    return { signs, looks };
  }

  isCodeBlock(tokens) {
    return tokens.some(token => /formatting-code-block/.test(token.type)) || (tokens.length === 1 && tokens[0].start === 0 && tokens[0].type.trim() === 'comment');
  }

  // Only what differs is redrawn. Redrawing a line while a phone keyboard is composing a word garbles the word.
  showSigns() {
    const { signs, looks } = this.findSigns();
    this.cm.operation(() => {
      const wanted = new Map(signs.map(sign => [sign.join(), sign]));
      this.signs = this.signs.filter(({ mark, shown }) => {
        const range = mark.find();
        const key = range && [range.from.line, range.from.ch, range.to.ch, shown].join();
        if (range && range.from.line === range.to.line && wanted.delete(key)) return true;
        mark.clear();
        return false;
      });
      for (const [line, from, to, shown] of wanted.values()) {
        const options = { collapsed: true };
        if (shown) {
          options.replacedWith = document.createElement('span');
          options.replacedWith.textContent = shown;
        }
        this.signs.push({ shown, mark: this.cm.markText({ line, ch: from }, { line, ch: to }, options) });
      }

      const missing = new Set(looks.map(([line, name]) => `${line} ${name}`));
      this.lineClasses = this.lineClasses.filter(({ handle, name }) => {
        if (missing.delete(`${this.cm.getLineNumber(handle)} ${name}`)) return true;
        this.cm.removeLineClass(handle, 'wrap', name);
        return false;
      });
      for (const look of missing) {
        const [line, name] = look.split(' ');
        this.lineClasses.push({ handle: this.cm.addLineClass(Number(line), 'wrap', name), name });
      }
    });
  }
}

export { LiveMarkdown };