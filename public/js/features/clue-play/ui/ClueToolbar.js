import { YOUTUBE_ADDRESS } from './MarkdownRenderer.js';

const MEDIA = {
  image: { button: 'Choose a picture', address: 'Paste a picture address', accept: 'image/png,image/jpeg,image/gif,image/webp' },
  video: { button: 'Choose a video', address: 'Paste a YouTube or video address', accept: 'video/*' },
  audio: { button: 'Choose a sound', address: 'Paste a sound address', accept: 'audio/*' }
};

// The one toolbar above the question and the answer, with the small form for adding media and links.
class ClueToolbar {
  constructor(element, { activeEditor, onPreview }) {
    this.toolbar = element.querySelector('#clue-toolbar');
    this.panel = element.querySelector('#insert-panel');
    this.file = element.querySelector('#insert-file');
    this.text = element.querySelector('#insert-text');
    this.address = element.querySelector('#insert-address');
    this.activeEditor = activeEditor;
    this.onPreview = onPreview;
    this.kind = null;

    // The cursor stays in the text when a button is pressed.
    this.toolbar.addEventListener('mousedown', event => event.preventDefault());
    this.toolbar.addEventListener('click', event => {
      const button = event.target.closest('[data-action]');
      if (button) this.run(button.dataset.action);
    });
    this.panel.addEventListener('submit', event => {
      event.preventDefault();
      this.addAddress();
    });
    this.panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      this.closePanel(true);
    });
    this.panel.querySelector('[data-close-insert]').addEventListener('click', () => this.closePanel(true));
    this.panel.querySelector('[data-choose-file]').addEventListener('click', () => this.file.click());
    this.file.addEventListener('change', async () => {
      const files = [...this.file.files];
      this.file.value = '';
      if (files.length && await this.activeEditor().insertFiles(files)) this.closePanel(true);
    });
  }

  run(action) {
    if (action === 'preview') this.onPreview();
    else if (action === 'link' || MEDIA[action]) this.togglePanel(action);
    else this.activeEditor().command(action);
  }

  togglePanel(kind) {
    if (this.kind === kind) {
      this.closePanel(true);
      return;
    }

    this.kind = kind;
    const isLink = kind === 'link';
    const media = MEDIA[kind];
    this.panel.hidden = false;
    this.panel.querySelectorAll('[data-choose-file], .insert-or').forEach(element => { element.hidden = isLink; });
    this.text.hidden = !isLink;
    if (media) {
      this.panel.querySelector('[data-choose-file] span').textContent = media.button;
      this.file.accept = media.accept;
      this.file.multiple = kind === 'image';
    }
    const link = isLink ? this.activeEditor().linkAtCursor() : { text: '', address: '' };
    this.text.value = link.text;
    this.address.value = link.address;
    this.address.placeholder = isLink ? 'Paste the address' : media.address;
    this.address.setAttribute('aria-label', this.address.placeholder);
    this.address.setCustomValidity('');
    this.showExpanded();
    (isLink ? this.address : this.panel.querySelector('[data-choose-file]')).focus();
  }

  closePanel(returnsToText = false) {
    if (!this.kind) return;
    this.kind = null;
    this.panel.hidden = true;
    this.showExpanded();
    if (returnsToText) this.activeEditor().focus();
  }

  showExpanded() {
    this.toolbar.querySelectorAll('[aria-controls="insert-panel"]').forEach(button => {
      button.setAttribute('aria-expanded', String(button.dataset.action === this.kind));
    });
  }

  addAddress() {
    const address = this.cleanAddress(this.address.value);
    this.address.setCustomValidity(address ? '' : 'Enter a full web address.');
    if (!address) {
      this.address.reportValidity();
      this.address.addEventListener('input', () => this.address.setCustomValidity(''), { once: true });
      return;
    }

    const editor = this.activeEditor();
    if (this.kind === 'link') editor.insertLink(this.text.value.trim(), address);
    else editor.insertMedia(this.kind === 'video' && YOUTUBE_ADDRESS.test(address) ? 'youtube' : this.kind, address);
    this.closePanel(true);
  }

  cleanAddress(value) {
    const text = value.trim();
    if (!text) return '';
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
      const isLinkOnly = ['mailto:', 'tel:'].includes(url.protocol) && this.kind === 'link';
      const isWeb = ['http:', 'https:'].includes(url.protocol) && (url.hostname.includes('.') || url.hostname === 'localhost');
      return isWeb || isLinkOnly ? url.href.replace(/\(/g, '%28').replace(/\)/g, '%29') : '';
    } catch {
      return '';
    }
  }

  // Shows what applies at the cursor, and what can be undone.
  showState({ formats, canUndo, canRedo, isPreviewing }) {
    for (const button of this.toolbar.querySelectorAll('button')) {
      const { action } = button.dataset;
      if (action === 'preview') button.setAttribute('aria-pressed', String(isPreviewing));
      else {
        button.disabled = isPreviewing || (action === 'undo' && !canUndo) || (action === 'redo' && !canRedo);
        if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(!isPreviewing && formats.has(action)));
      }
    }
  }
}

export { ClueToolbar };