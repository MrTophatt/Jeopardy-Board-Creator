class LocalStorageService {
  constructor(storageKey = 'boardroom-board') {
    this.storageKey = storageKey;
  }

  load() {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.warn('Could not read the saved board.', error);
      return null;
    }
  }

  save(board) {
    window.localStorage.setItem(this.storageKey, JSON.stringify(board));
  }
}

export { LocalStorageService };