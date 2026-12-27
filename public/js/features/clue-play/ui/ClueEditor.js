import { MarkdownEditor } from './MarkdownEditor.js';
import { ClueToolbar } from './ClueToolbar.js';
import { askToChoose } from '../../../shared/ui/askToChoose.js';
import { accessibility } from '../../../shared/ui/Accessibility.js';

// The window for writing one clue.
//   onSave     (categoryId, rowIndex, clue)
//   findNext   (categoryId, rowIndex) => { category, rowIndex, points } of the clue after it, or null
class ClueEditor {
  constructor(element, renderer, mediaAssets, { onSave, findNext, onError }) {
    this.element = element;
    this.onSave = onSave;
    this.findNext = findNext;
    this.modal = new window.bootstrap.Modal(element);
    this.dailyDouble = element.querySelector('#clue-daily-double');
    this.context = element.querySelector('#clue-editor-context');
    this.nextButton = element.querySelector('#save-next-clue');
    this.isPreviewing = false;

    this.toolbar = new ClueToolbar(element, {
      activeEditor: () => this.active,
      onPreview: () => this.showPreview(!this.isPreviewing)
    });
    const createEditor = (selector, placeholder) => {
      const editor = new MarkdownEditor(element.querySelector(selector), renderer, mediaAssets, {
        placeholder,
        onError,
        onFocus: () => this.activate(editor),
        onState: () => { if (editor === this.active) this.showState(); }
      });
      return editor;
    };
    this.questionEditor = createEditor('#question-editor', 'The third planet from the Sun');
    this.answerEditor = createEditor('#answer-editor', 'What is Earth?');
    this.active = this.questionEditor;

    element.querySelector('#continue-clue').addEventListener('click', () => this.save());
    this.nextButton.addEventListener('click', () => this.saveAndNext());
    element.addEventListener('keydown', event => this.handleKey(event), true);
    element.addEventListener('hide.bs.modal', event => {
      if (this.hasUnsavedChanges()) {
        event.preventDefault();
        this.askToSave();
        return;
      }
      this.savedValues = null;
      this.toolbar.closePanel();
      // Stops sound and video.
      this.questionEditor.setValue('');
      this.answerEditor.setValue('');
    });
    element.addEventListener('shown.bs.modal', () => this.start());
  }

  handleKey(event) {
    if (!(event.ctrlKey || event.metaKey)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) this.saveAndNext();
      else this.save();
    } else if (event.key.toLowerCase() === 'k' && !this.isPreviewing) {
      event.preventDefault();
      event.stopPropagation();
      this.toolbar.togglePanel('link');
    }
  }

  activate(editor) {
    if (this.active !== editor) this.toolbar.closePanel();
    this.active = editor;
    for (const item of [this.questionEditor, this.answerEditor]) item.container.classList.toggle('is-active', item === editor);
    this.showState();
  }

  showState() {
    this.toolbar.showState({ ...this.active.state(), isPreviewing: this.isPreviewing });
  }

  open(category, rowIndex, pointValue) {
    this.load(category, rowIndex, pointValue);
    this.modal.show();
  }

  load(category, rowIndex, pointValue) {
    this.categoryId = category.id;
    this.rowIndex = rowIndex;
    const clue = category.clues[rowIndex] || {};

    this.context.textContent = `${category.name || 'Enter Category Name'} for ${pointValue}`;
    this.dailyDouble.checked = Boolean(clue.dailyDouble);
    this.toolbar.closePanel();
    this.showPreview(false);
    this.questionEditor.setValue(this.questionWithLegacyMedia(clue));
    this.answerEditor.setValue(clue.answer || '');
    this.nextButton.classList.toggle('d-none', !this.findNext(category.id, rowIndex));
    this.activate(this.questionEditor);
    this.savedValues = this.currentValues();
  }

  // A touch keyboard would cover half of the window, so there the first tap opens it.
  start() {
    this.questionEditor.refresh();
    this.answerEditor.refresh();
    if (window.matchMedia('(hover: hover)').matches) this.questionEditor.focus();
  }

  showPreview(isPreviewing) {
    this.isPreviewing = isPreviewing;
    this.toolbar.closePanel();
    this.questionEditor.showPreview(isPreviewing);
    this.answerEditor.showPreview(isPreviewing);
    this.showState();
  }

  currentValues() {
    return JSON.stringify([this.questionEditor.getValue(), this.answerEditor.getValue(), this.dailyDouble.checked]);
  }

  hasUnsavedChanges() {
    return Boolean(this.savedValues) && this.savedValues !== this.currentValues();
  }

  async askToSave() {
    if (this.isAsking) return;
    this.isAsking = true;
    const choice = await askToChoose({
      title: 'Save this clue?',
      text: 'You changed it and have not saved it yet.',
      choices: [
        { label: 'Save clue', value: 'save', className: 'btn-primary' },
        { label: 'Discard changes', value: 'discard', className: 'btn-danger' }
      ]
    });
    this.isAsking = false;
    if (choice === 'save') this.save();
    else if (choice === 'discard') {
      this.savedValues = null;
      this.modal.hide();
    } else this.active.focus();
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

  store() {
    this.onSave(this.categoryId, this.rowIndex, {
      clue: this.questionEditor.getValue().trimEnd(),
      answer: this.answerEditor.getValue().trimEnd(),
      dailyDouble: this.dailyDouble.checked
    });
    this.savedValues = null;
  }

  save() {
    this.store();
    this.modal.hide();
  }

  saveAndNext() {
    const next = this.findNext(this.categoryId, this.rowIndex);
    if (!next) {
      this.save();
      return;
    }
    this.store();
    this.load(next.category, next.rowIndex, next.points);
    this.start();
    accessibility.announce(`Saved. Now ${this.context.textContent}.`);
  }
}

export { ClueEditor };