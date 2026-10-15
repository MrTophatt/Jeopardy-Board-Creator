class HistoryManager {
  constructor(initialState, limit = 100) {
    this.limit = limit;
    this.past = [];
    this.future = [];
    this.current = this.clone(initialState);
  }

  record(nextState) {
    const snapshot = this.clone(nextState);
    if (JSON.stringify(snapshot) === JSON.stringify(this.current)) {
      return;
    }

    this.past.push(this.current);
    if (this.past.length > this.limit) {
      this.past.shift();
    }

    this.current = snapshot;
    this.future = [];
  }

  undo() {
    if (!this.canUndo()) {
      return null;
    }

    this.future.push(this.current);
    this.current = this.past.pop();
    return this.clone(this.current);
  }

  redo() {
    if (!this.canRedo()) {
      return null;
    }

    this.past.push(this.current);
    this.current = this.future.pop();
    return this.clone(this.current);
  }

  canUndo() {
    return this.past.length > 0;
  }

  canRedo() {
    return this.future.length > 0;
  }

  clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
}

export { HistoryManager };