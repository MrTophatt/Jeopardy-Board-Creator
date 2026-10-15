class MarkdownEditor {
  constructor(container, renderer, mediaAssets, options = {}) {
    this.container = container;
    this.renderer = renderer;
    this.mediaAssets = mediaAssets;
    this.textarea = container.querySelector('textarea');
    this.preview = container.querySelector('.markdown-preview');
    this.onInput = options.onInput || (() => {});
    this.onError = options.onError || (() => {});
    this.previewButton = container.querySelector('[data-action="preview"]');
    this.imageInput = container.querySelector('[data-media-input="image"]');
    this.videoInput = container.querySelector('[data-media-input="video"]');
    this.audioInput = container.querySelector('[data-media-input="audio"]');

    this.editor = new window.EasyMDE({
      element: this.textarea,
      autoDownloadFontAwesome: false,
      autofocus: false,
      spellChecker: false,
      status: false,
      toolbar: false,
      uploadImage: true,
      imageAccept: 'image/png, image/jpeg, image/gif, image/webp',
      imageMaxSize: Number.MAX_SAFE_INTEGER,
      imagePathAbsolute: true,
      lineWrapping: true,
      minHeight: '180px',
      placeholder: 'Type something',
      shortcuts: {
        toggleBold: 'Ctrl-B',
        toggleItalic: 'Ctrl-I',
        drawLink: 'Ctrl-K',
        togglePreview: null
      },
      imageUploadFunction: (file, onSuccess, onFailure) => {
        this.mediaAssets.saveFile(file)
          .then(onSuccess)
          .catch(error => {
            this.onError(error.message);
            onFailure(error.message);
          });
      }
    });
    this.editorContainer = this.editor.codemirror.getWrapperElement().parentElement;

    this.bindToolbar();
    this.bindFileInputs();
    this.bindYoutubePaste();
    this.resetView();
  }

  resetView() {
    this.previewRequestId = (this.previewRequestId || 0) + 1;
    this.editorContainer.classList.remove('d-none');
    this.preview.classList.add('d-none');
    this.preview.replaceChildren();
    this.previewButton?.setAttribute('aria-pressed', 'false');
    if (this.previewButton) {
      this.previewButton.title = 'Preview markdown';
    }
  }

  getValue() {
    return this.editor.value();
  }

  setValue(value) {
    this.editor.value(value || '');
    this.editor.codemirror.clearHistory();
  }

  refresh() {
    this.editor.codemirror.refresh();
  }

  bindToolbar() {
    this.container.querySelector('.markdown-toolbar').addEventListener('click', event => {
      const button = event.target.closest('[data-action]');
      if (!button) {
        return;
      }

      const action = button.dataset.action;
      if (action === 'preview') {
        this.togglePreview(button);
        return;
      }

      this.applyAction(action);
    });

    this.editor.codemirror.on('change', () => this.onInput());
  }

  bindFileInputs() {
    this.imageInput.addEventListener('change', event => {
      this.insertSelectedFile(event.currentTarget, 'image');
    });
    this.videoInput.addEventListener('change', event => {
      this.insertSelectedFile(event.currentTarget, 'video');
    });
    this.audioInput.addEventListener('change', event => {
      this.insertSelectedFile(event.currentTarget, 'audio');
    });
  }

  bindYoutubePaste() {
    this.editor.codemirror.on('inputRead', editor => {
      const cursor = editor.getCursor();
      const firstLine = Math.max(0, cursor.line - 20);
      const lastLine = Math.min(editor.lineCount() - 1, cursor.line + 20);
      const youtubeLine = /^\s*(https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/\S+)\s*$/i;

      for (let lineNumber = firstLine; lineNumber <= lastLine; lineNumber += 1) {
        const line = editor.getLine(lineNumber);
        const match = youtubeLine.exec(line);
        if (!match || this.isInsideCodeFence(editor, lineNumber)) {
          continue;
        }

        editor.replaceRange(
          `{{youtube:${match[1]}}}`,
          { line: lineNumber, ch: 0 },
          { line: lineNumber, ch: line.length },
          'youtube-link'
        );
      }
    });
  }

  isInsideCodeFence(editor, lineNumber) {
    let fenceCharacter = '';
    for (let index = 0; index < lineNumber; index += 1) {
      const fence = /^\s*(```+|~~~+)/.exec(editor.getLine(index));
      if (!fence) {
        continue;
      }

      const nextCharacter = fence[1][0];
      if (!fenceCharacter) {
        fenceCharacter = nextCharacter;
      } else if (fenceCharacter === nextCharacter) {
        fenceCharacter = '';
      }
    }

    return Boolean(fenceCharacter);
  }

  applyAction(action) {
    const commands = {
      bold: () => this.editor.toggleBold(),
      italic: () => this.editor.toggleItalic(),
      strike: () => this.editor.toggleStrikethrough(),
      heading: () => this.editor.toggleHeadingSmaller(),
      quote: () => this.editor.toggleBlockquote(),
      unordered: () => this.editor.toggleUnorderedList(),
      ordered: () => this.editor.toggleOrderedList(),
      code: () => this.editor.toggleCodeBlock(),
      link: () => this.editor.drawLink(),
      image: () => this.imageInput.click(),
      video: () => this.videoInput.click(),
      audio: () => this.audioInput.click()
    };

    commands[action]?.();
    this.editor.codemirror.focus();
  }

  async insertSelectedFile(input, type) {
    const file = input.files[0];
    input.value = '';
    if (!file) {
      return;
    }

    try {
      const mediaUrl = await this.mediaAssets.saveFile(file);
      if (type === 'image') {
        const altText = file.name.replace(/[\[\]]/g, '');
        this.insertText(`![${altText}](${mediaUrl})`);
      } else {
        this.insertBlockText(`{{${type}:${mediaUrl}}}`);
      }
    } catch (error) {
      this.onError(error.message);
    }
  }

  insertText(text) {
    this.editor.codemirror.replaceSelection(text, 'end', '+input');
    this.editor.codemirror.focus();
  }

  insertBlockText(text) {
    const editor = this.editor.codemirror;
    const cursor = editor.getCursor();
    const line = editor.getLine(cursor.line);
    const beforeCursor = line.slice(0, cursor.ch);
    const afterCursor = line.slice(cursor.ch);
    const prefix = beforeCursor ? '\n\n' : '';
    const suffix = afterCursor ? '\n\n' : '';

    this.insertText(`${prefix}${text}${suffix}`);
  }

  async togglePreview(button) {
    const showPreview = this.preview.classList.contains('d-none');
    const requestId = (this.previewRequestId || 0) + 1;
    this.previewRequestId = requestId;
    this.preview.classList.toggle('d-none', !showPreview);
    this.editorContainer.classList.toggle('d-none', showPreview);
    button.setAttribute('aria-pressed', String(showPreview));
    button.title = showPreview ? 'Return to writing' : 'Preview markdown';

    if (showPreview) {
      this.preview.innerHTML = '<span class="text-secondary">Loading preview...</span>';
      try {
        const html = await this.renderer.render(this.getValue());
        if (requestId === this.previewRequestId && !this.preview.classList.contains('d-none')) {
          this.preview.innerHTML = html;
        }
      } catch (error) {
        this.onError(error.message || 'Could not render this Markdown preview.');
      }
    } else {
      this.preview.replaceChildren();
      this.editor.codemirror.refresh();
      this.editor.codemirror.focus();
    }
  }
}

export { MarkdownEditor };