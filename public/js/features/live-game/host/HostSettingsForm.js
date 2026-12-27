const KEY = 'jeopardy.hostSettings';

// The host's game options. They are remembered for the next game.
class HostSettingsForm {
  constructor(onChange) {
    this.form = document.querySelector('#host-settings');
    this.note = document.querySelector('#daily-double-note');
    this.fields = this.form.elements;
    this.form.addEventListener('submit', event => event.preventDefault());
    this.form.addEventListener('change', () => {
      if (!this.form.reportValidity()) return;
      const settings = this.read();
      this.save(settings);
      onChange(settings);
    });
  }

  read() {
    const { fields } = this;
    const settings = {
      dailyDoubles: fields.dailyDoubles.value,
      allowSpectators: fields.allowSpectators.checked,
      lateJoin: fields.lateJoin.checked ? 'watch' : 'play',
      showIntro: fields.showIntro.checked
    };
    if (fields.playerLimit.value !== '') settings.playerLimit = Number(fields.playerLimit.value);
    if (fields.dailyDoubleCount.value !== '') settings.dailyDoubleCount = Number(fields.dailyDoubleCount.value);
    return settings;
  }

  show({ settings, phase, board }) {
    const { fields } = this;
    const set = (input, value) => { if (input !== document.activeElement) input.value = value ?? ''; };
    set(fields.dailyDoubles, settings.dailyDoubles);
    set(fields.dailyDoubleCount, settings.dailyDoubleCount);
    set(fields.playerLimit, settings.playerLimit);
    fields.dailyDoubleCount.classList.toggle('d-none', settings.dailyDoubles !== 'random');
    fields.allowSpectators.checked = settings.allowSpectators;
    fields.lateJoin.checked = settings.lateJoin === 'watch';
    fields.lateJoin.disabled = !settings.allowSpectators;
    fields.showIntro.checked = settings.showIntro;

    const placed = (board?.categories || []).flatMap(category => category.clues).filter(clue => clue.dailyDouble).length;
    const usual = settings.dailyDoubles === 'random' ? 'How many on each board' : settings.dailyDoubles === 'board' ? `${placed} placed on this board` : '';
    this.note.textContent = phase === 'lobby' ? usual : 'Changes apply from the next board';
  }

  saved() {
    try {
      return JSON.parse(window.localStorage.getItem(KEY) || '{}');
    } catch (error) {
      return {};
    }
  }

  save(settings) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(settings));
    } catch (error) {
      // The settings still apply to this game.
    }
  }
}

export { HostSettingsForm };