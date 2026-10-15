class BoardLibraryService {
  constructor(options = {}) {
    this.boardsKey = options.boardsKey || 'jeopardy-board-library';
    this.activeBoardKey = options.activeBoardKey || 'jeopardy-active-board';
  }

  migrateLegacyBoard(legacyBoard) {
    try {
      if (window.localStorage.getItem(this.boardsKey) !== null || !legacyBoard) {
        return;
      }

      const record = this.createRecord(legacyBoard);
      this.writeBoards([record]);
      this.setActiveBoardId(record.id);
    } catch (error) {
      console.warn('Could not migrate the saved board into the board library.', error);
    }
  }

  list() {
    return this.readBoards().sort((left, right) => right.updatedAt - left.updatedAt);
  }

  get(boardId) {
    return this.readBoards().find(record => record.id === boardId) || null;
  }

  create(board) {
    const record = this.createRecord(board);
    this.writeBoards([...this.readBoards(), record]);
    this.setActiveBoardId(record.id);
    return record.id;
  }

  save(boardId, board) {
    const records = this.readBoards();
    const existing = records.find(record => record.id === boardId);
    const record = {
      id: boardId || this.createId(),
      board,
      updatedAt: Date.now()
    };

    if (existing) {
      Object.assign(existing, record);
    } else {
      records.push(record);
    }

    this.writeBoards(records);
    this.setActiveBoardId(record.id);
    return record.id;
  }

  delete(boardId) {
    this.writeBoards(this.readBoards().filter(record => record.id !== boardId));

    if (this.getActiveBoardId() === boardId) {
      this.setActiveBoardId(null);
    }
  }

  getActiveBoardId() {
    try {
      return window.localStorage.getItem(this.activeBoardKey);
    } catch (error) {
      return null;
    }
  }

  setActiveBoardId(boardId) {
    try {
      if (boardId) {
        window.localStorage.setItem(this.activeBoardKey, boardId);
      } else {
        window.localStorage.removeItem(this.activeBoardKey);
      }
    } catch (error) {
      console.warn('Could not remember the active board.', error);
    }
  }

  readBoards() {
    try {
      const raw = window.localStorage.getItem(this.boardsKey);
      const records = raw ? JSON.parse(raw) : [];
      return Array.isArray(records)
        ? records.filter(record => record && record.id && record.board)
        : [];
    } catch (error) {
      console.warn('Could not read the board library.', error);
      return [];
    }
  }

  writeBoards(records) {
    window.localStorage.setItem(this.boardsKey, JSON.stringify(records));
  }

  createRecord(board) {
    return {
      id: this.createId(),
      board,
      updatedAt: Date.now()
    };
  }

  createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }

    return `board-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}

export { BoardLibraryService };