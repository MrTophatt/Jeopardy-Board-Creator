const NAME_KEY = 'jeopardy.playerName';

// Shared conveniences for the join form on the start page and on game links.
class JoinFormBehavior {
  constructor(modal = document.querySelector('#join-modal')) {
    this.pin = modal.querySelector('#join-pin');
    this.name = modal.querySelector('#join-name');
    this.submit = modal.querySelector('#join-form [type="submit"]');
    this.error = modal.querySelector('#join-error');
    this.busy = false;
    this.opened = Promise.resolve();

    // On a slow connection the form can be open before this script arrives.
    if (modal.classList.contains('show') && !this.name.value) this.name.value = this.savedName();
    modal.addEventListener('show.bs.modal', () => {
      if (!this.name.value) this.name.value = this.savedName();
      // Bootstrap cannot close a dialog that is still fading in.
      this.opened = new Promise(resolve => {
        modal.addEventListener('shown.bs.modal', resolve, { once: true });
      });
    });
    modal.addEventListener('shown.bs.modal', () => {
      (this.pin.value ? this.name : this.pin).focus();
    });
  }

  // Run one join attempt at a time, so a double tap cannot join twice.
  async run(join) {
    if (this.busy) return;
    this.busy = true;
    this.submit.disabled = true;
    this.error.textContent = '';
    try {
      await this.opened;
      await join();
      this.saveName();
    } catch (error) {
      this.error.textContent = error.message;
    } finally {
      this.busy = false;
      this.submit.disabled = false;
    }
  }

  savedName() {
    try {
      return window.localStorage.getItem(NAME_KEY) || '';
    } catch (error) {
      return '';
    }
  }

  saveName() {
    try {
      window.localStorage.setItem(NAME_KEY, this.name.value.trim());
    } catch (error) {
      // Joining still works without remembering the name.
    }
  }
}

export { JoinFormBehavior };