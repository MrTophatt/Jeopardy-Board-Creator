import { ImageLayoutController } from './ImageLayoutController.js';
import { LiveMarkdown } from './LiveMarkdown.js';
import { YOUTUBE_ADDRESS } from './MarkdownRenderer.js';

// One text of a clue. It is stored as Markdown and shown formatted.
class MarkdownEditor {
  constructor(container, renderer, mediaAssets, { placeholder, onError, onFocus, onState }) {
    this.container = container;
    this.field = container.querySelector('.clue-field');
    this.renderer = renderer;
    this.mediaAssets = mediaAssets;
    this.preview = container.querySelector('.markdown-preview');
    this.onError = onError;

    this.editor = new window.EasyMDE({
      element: container.querySelector('textarea'),
      autoDownloadFontAwesome: false,
      autofocus: false,
      spellChecker: false,
      nativeSpellcheck: true,
      inputStyle: 'contenteditable',
      status: false,
      toolbar: false,
      lineWrapping: true,
      minHeight: '0',
      placeholder,
      shortcuts: { drawLink: null, drawImage: null, togglePreview: null, toggleSideBySide: null, toggleFullScreen: null }
    });
    this.cm = this.editor.codemirror;
    this.cm.getInputField().setAttribute('aria-label', container.querySelector('label').textContent);
    container.querySelector('label').addEventListener('click', event => {
      event.preventDefault();
      this.focus();
    });

    this.live = new LiveMarkdown(this.cm, renderer, {
      onChange: () => {
        this.imageLayout.onTextChange();
        onState();
      },
      onSelectImage: (piece, usesKeyboard) => this.imageLayout.select(piece, usesKeyboard)
    });
    this.imageLayout = new ImageLayoutController(this);

    this.cm.on('focus', () => onFocus());
    this.cm.on('cursorActivity', () => onState());
    this.bindFiles();
    this.bindUndo();
    this.bindTab();
    this.bindYoutube();
  }

  getValue() {
    return this.cm.getValue('\n');
  }

  setValue(value) {
    this.imageLayout.close();
    this.cm.setValue(value || '');
    this.cm.clearHistory();
    this.cm.setCursor(this.cm.lineCount(), 0);
    this.cm.setCursor(this.cm.lineCount() - 1);
  }

  refresh() {
    this.cm.refresh();
  }

  focus() {
    this.cm.focus();
  }

  state() {
    const current = this.editor.getState();
    const formats = new Set();
    if (current.bold) formats.add('bold');
    if (current.italic) formats.add('italic');
    if (current['unordered-list']) formats.add('unordered');
    if (Object.keys(current).some(name => name.startsWith('heading'))) formats.add('heading');
    const history = this.cm.historySize();
    return { formats, canUndo: history.undo > 0, canRedo: history.redo > 0 };
  }

  command(action) {
    const isHeading = this.state().formats.has('heading');
    const commands = {
      bold: () => this.editor.toggleBold(),
      italic: () => this.editor.toggleItalic(),
      strike: () => this.editor.toggleStrikethrough(),
      heading: () => this.toggleHeading(isHeading),
      quote: () => this.editor.toggleBlockquote(),
      unordered: () => this.editor.toggleUnorderedList(),
      ordered: () => this.editor.toggleOrderedList(),
      code: () => this.editor.toggleCodeBlock(),
      undo: () => this.cm.undo(),
      redo: () => this.cm.redo()
    };
    this.endUndoStep();
    commands[action]?.();
    this.endUndoStep();
    this.focus();
  }

  // Big text is on or off, instead of stepping through six sizes.
  toggleHeading(isHeading) {
    const from = this.cm.getCursor('from').line;
    const to = this.cm.getCursor('to').line;
    this.cm.operation(() => {
      for (let line = from; line <= to; line += 1) {
        const [sign] = /^#{1,6}\s*/.exec(this.cm.getLine(line)) || [''];
        if (from !== to && !this.cm.getLine(line).trim()) continue;
        this.cm.replaceRange(isHeading ? '' : '# ', { line, ch: 0 }, { line, ch: sign.length }, '+input');
      }
    });
  }

  // The link around the cursor, or the selected text as the start of a new one.
  linkAtCursor() {
    const cursor = this.cm.getCursor();
    if (!this.cm.somethingSelected()) {
      for (const match of this.cm.getLine(cursor.line).matchAll(/(?<!!)\[([^\]]*)\]\(([^)\s]*)\)/g)) {
        const end = match.index + match[0].length;
        if (cursor.ch < match.index || cursor.ch > end) continue;
        this.cm.setSelection({ line: cursor.line, ch: match.index }, { line: cursor.line, ch: end });
        return { text: match[1], address: match[2] };
      }
    }
    return { text: this.cm.getSelection().replace(/\s+/g, ' '), address: '' };
  }

  insertLink(text, address) {
    this.endUndoStep();
    const label = (text || address.replace(/^https?:\/\//, '').replace(/\/$/, '')).replace(/[[\]]/g, '');
    this.cm.replaceSelection(`[${label}](${address})`, 'end', '+input');
    this.endUndoStep();
  }

  insertMedia(kind, address, name = '') {
    const text = kind === 'image' ? `![${name.replace(/[[\]\\]/g, '')}](${address})` : `{{${kind}:${address}}}`;
    this.insertBlock(text);
  }

  // Media gets a paragraph of its own, and the cursor goes to the line after it.
  insertBlock(text) {
    const from = this.cm.getCursor('from');
    const to = this.cm.getCursor('to');
    const before = this.cm.getRange({ line: 0, ch: 0 }, from);
    const after = this.cm.getRange(to, { line: this.cm.lineCount(), ch: 0 });
    const prefix = !before.trim() || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    this.endUndoStep();
    this.cm.replaceSelection(`${prefix}${text}${suffix}`, 'end', '+input');
    this.endUndoStep();
  }

  // Resolves to true when every file could be added.
  async insertFiles(files) {
    this.container.classList.add('is-loading');
    try {
      for (const file of files) {
        const address = await this.mediaAssets.saveFile(file);
        this.insertMedia(file.type.split('/')[0], address, file.name.replace(/\.[^.]+$/, ''));
      }
      return true;
    } catch (error) {
      this.onError(error.message);
      return false;
    } finally {
      this.container.classList.remove('is-loading');
    }
  }

  bindFiles() {
    const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
    this.field.addEventListener('paste', event => {
      const text = event.clipboardData.getData('text/plain');
      const files = [...event.clipboardData.files];
      const isAddress = /^https?:\/\/\S+$/.test(text.trim());
      if (files.length && !text.trim()) this.insertFiles(files);
      else if (isAddress && this.cm.somethingSelected()) this.insertLink(this.cm.getSelection().replace(/\s+/g, ' '), text.trim().replace(/\(/g, '%28').replace(/\)/g, '%29'));
      else return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    for (const type of ['dragenter', 'dragover']) {
      this.field.addEventListener(type, event => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        this.container.classList.add('is-dropping');
      }, true);
    }
    this.field.addEventListener('dragleave', event => {
      if (!this.field.contains(event.relatedTarget)) this.container.classList.remove('is-dropping');
    });
    this.field.addEventListener('drop', event => {
      this.container.classList.remove('is-dropping');
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      this.focus();
      this.insertFiles([...event.dataTransfer.files]);
    }, true);
  }

  // What is typed or deleted next can be undone separately from what came before.
  endUndoStep() {
    this.cm.changeGeneration(true);
  }

  // Undo goes back one word at a time, or to the last short pause.
  bindUndo() {
    this.cm.setOption('historyEventDelay', 500);
    // A shortcut such as Ctrl+B is a step of its own.
    let wasShortcut = false;
    this.field.addEventListener('keydown', event => {
      const isShortcut = event.ctrlKey || event.metaKey;
      if (isShortcut || wasShortcut) this.endUndoStep();
      wasShortcut = isShortcut;
    }, true);
    this.cm.on('change', (editor, change) => {
      if (!['+input', '+delete', '*compose'].includes(change.origin)) return;
      const text = change.text.join('\n') || change.removed.join('\n');
      if (/\s$/.test(text)) this.endUndoStep();
    });
  }

  // Tab goes to the next field, except in a list, where it indents.
  bindTab() {
    this.field.addEventListener('keydown', event => {
      const isList = /^\s*([-*+]|\d+\.)\s/.test(this.cm.getLine(this.cm.getCursor().line));
      if (event.key === 'Tab' && !(isList && this.cm.hasFocus())) event.stopPropagation();
    }, true);
  }

  // A YouTube address on a line of its own becomes a video.
  bindYoutube() {
    this.cm.on('inputRead', (editor, change) => {
      const last = change.from.line + change.text.length - 1;
      for (let line = change.from.line; line <= last; line += 1) {
        const text = editor.getLine(line);
        if (!YOUTUBE_ADDRESS.test(text.trim()) || /formatting-code-block|^\s*comment/.test(editor.getTokenTypeAt({ line, ch: 1 }) || '')) continue;
        editor.replaceRange(`{{youtube:${text.trim()}}}`, { line, ch: 0 }, { line, ch: text.length }, 'youtube-link');
      }
    });
  }

  // Shows the text the way it looks in the game.
  async showPreview(isShown) {
    this.previewId = (this.previewId || 0) + 1;
    const id = this.previewId;
    this.imageLayout.close();
    this.cm.getWrapperElement().parentElement.classList.toggle('d-none', isShown);
    this.preview.classList.toggle('d-none', !isShown);
    this.preview.replaceChildren();
    if (!isShown) {
      this.refresh();
      return;
    }
    try {
      const html = await this.renderer.render(this.getValue());
      if (id === this.previewId) this.preview.innerHTML = html;
    } catch (error) {
      this.onError(error.message || 'Could not show the preview.');
    }
  }
}

export { MarkdownEditor };