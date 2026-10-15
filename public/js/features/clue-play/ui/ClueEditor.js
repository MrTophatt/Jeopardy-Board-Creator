import { MarkdownEditor } from './MarkdownEditor.js';

class ClueEditor {
  constructor(element, renderer, mediaAssets, onSave, onError = () => {}) {
    this.element = element;
    this.renderer = renderer;
    this.mediaAssets = mediaAssets;
    this.onSave = onSave;
    this.onError = onError;
    this.modal = new window.bootstrap.Modal(element, {
      backdrop: true,
      keyboard: true
    });
    this.context = element.querySelector('#clue-editor-context');
    this.questionEditor = null;
    this.answerEditor = null;
    this.categoryId = null;
    this.rowIndex = null;

    this.questionEditor = new MarkdownEditor(
      this.element.querySelector('#question-editor'),
      this.renderer,
      this.mediaAssets,
      { onError: message => this.onError(message) }
    );
    this.answerEditor = new MarkdownEditor(
      this.element.querySelector('#answer-editor'),
      this.renderer,
      this.mediaAssets,
      { onError: message => this.onError(message) }
    );

    this.element.addEventListener('shown.bs.modal', () => {
      window.requestAnimationFrame(() => {
        this.questionEditor.refresh();
        this.answerEditor.refresh();
      });
    });
  }

  open(category, rowIndex, pointValue) {
    this.categoryId = category.id;
    this.rowIndex = rowIndex;
    const clue = category.clues[rowIndex] || {};

    this.context.textContent = `${category.name || 'Enter Category Name'} for ${pointValue}`;
    this.questionEditor.setValue(this.questionWithLegacyMedia(clue));
    this.answerEditor.setValue(clue.answer || '');
    this.questionEditor.resetView();
    this.answerEditor.resetView();

    this.element.querySelector('#continue-clue').onclick = () => this.save();
    this.modal.show();
  }

  questionWithLegacyMedia(clue) {
    const question = clue.clue || '';
    const mediaUrl = String(clue.mediaUrl || '').trim();
    const mediaType = clue.mediaType;

    if (!mediaUrl || !mediaType || mediaType === 'none') {
      return question;
    }

    let mediaMarkdown = '';
    if (mediaType === 'image') {
      mediaMarkdown = `![Clue image](${mediaUrl})`;
    } else if (['audio', 'video', 'youtube'].includes(mediaType)) {
      mediaMarkdown = `{{${mediaType}:${mediaUrl}}}`;
    }

    if (!mediaMarkdown) {
      return question;
    }

    return question ? `${question}\n\n${mediaMarkdown}` : mediaMarkdown;
  }

  save() {
    this.onSave(this.categoryId, this.rowIndex, {
      clue: this.questionEditor.getValue(),
      answer: this.answerEditor.getValue()
    });

    this.modal.hide();
  }

  close() {
    this.modal.hide();
  }
}

export { ClueEditor };