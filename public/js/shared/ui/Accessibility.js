const KEY = 'jeopardy.accessibility';
const DEFAULTS = { text: '100', contrast: 'off', font: 'off', motion: 'off', speech: 'off', sound: 'off' };

// Personal display and sound options, saved on this device and shared by every page.
class Accessibility {
  constructor() {
    this.options = { ...DEFAULTS, ...this.read() };
    this.audio = null;
    this.dialog = document.querySelector('#accessibility-dialog');
    this.apply();
    this.bind();
  }

  read() {
    try {
      return JSON.parse(window.localStorage.getItem(KEY) || '{}');
    } catch (error) {
      return {};
    }
  }

  bind() {
    this.dialog.querySelectorAll('[data-a11y]').forEach(input => {
      const name = input.dataset.a11y;
      if (input.type === 'checkbox') input.checked = this.options[name] === 'on';
      else input.value = this.options[name];
      input.addEventListener('change', () => {
        this.options[name] = input.type === 'checkbox' ? (input.checked ? 'on' : 'off') : input.value;
        this.apply();
        this.save();
        if (name === 'sound' && input.checked) this.signalBuzzers();
        if (name === 'speech' && !input.checked) this.stopSpeaking();
      });
    });
    document.addEventListener('click', event => {
      if (event.target.closest('[data-open-accessibility]')) this.dialog.showModal();
      if (event.target === this.dialog) this.dialog.close();
    });
    // Browsers only allow sound after the first tap or key press.
    window.addEventListener('pointerdown', () => this.prepareAudio());
    window.addEventListener('keydown', () => this.prepareAudio());
  }

  apply() {
    Object.assign(document.documentElement.dataset, this.options);
    // Bootstrap's own windows, menus and fields follow its theme.
    document.documentElement.dataset.bsTheme = this.options.contrast === 'on' ? 'dark' : 'light';
    window.dispatchEvent(new CustomEvent('accessibilitychange'));
  }

  save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(this.options));
    } catch (error) {
      // The options still apply until the page closes.
    }
  }

  prepareAudio() {
    if (this.options.sound !== 'on' || !window.AudioContext) return;
    this.audio ||= new AudioContext();
    if (this.audio.state === 'suspended') this.audio.resume().catch(() => {});
  }

  signalBuzzers() {
    if (this.options.sound !== 'on') return;
    navigator.vibrate?.(120);
    this.prepareAudio();
    if (!this.audio) return;
    const tone = this.audio.createOscillator();
    const volume = this.audio.createGain();
    const now = this.audio.currentTime;
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.25, now);
    volume.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    tone.connect(volume).connect(this.audio.destination);
    tone.start(now);
    tone.stop(now + 0.25);
  }

  get reducesMotion() {
    return this.options.motion === 'on' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  get canSpeak() {
    return Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance);
  }

  get readsAloud() {
    return this.canSpeak && this.options.speech === 'on';
  }

  speak(text) {
    if (!this.canSpeak || !text.trim()) return;
    this.stopSpeaking();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text.trim()));
  }

  stopSpeaking() {
    if (this.canSpeak) window.speechSynthesis.cancel();
  }

  // Tell screen readers about changes that are otherwise only visible.
  announce(message) {
    document.querySelectorAll('.sr-announcer').forEach(region => {
      region.textContent = '';
      window.setTimeout(() => { region.textContent = message; }, 50);
    });
  }
}

const accessibility = new Accessibility();

export { accessibility };