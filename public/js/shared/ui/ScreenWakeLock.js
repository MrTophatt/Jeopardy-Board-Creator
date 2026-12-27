// Keep phones and tablets from going to sleep in the middle of a live game.
class ScreenWakeLock {
  constructor() {
    this.wanted = false;
    this.lock = null;
    document.addEventListener('visibilitychange', () => this.request());
  }

  enable() {
    if (this.wanted) return;
    this.wanted = true;
    this.request();
  }

  async request() {
    if (!this.wanted || this.lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    try {
      this.lock = await navigator.wakeLock.request('screen');
      this.lock.addEventListener('release', () => { this.lock = null; });
    } catch (error) {
      this.lock = null;
    }
  }
}

export { ScreenWakeLock };